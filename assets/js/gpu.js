/* =====================================================================
   LoupyOS GPU renderer
   ---------------------------------------------------------------------
   The page stays real HTML (clickable, selectable by screen readers),
   but what you see is a canvas laid on top of it:

   1. raster(): the page is drawn into a 2D canvas, element by element
      (backgrounds, borders, text on the character grid, images). It only
      runs when something on the page changed.
   2. a small blurred copy of that canvas feeds the bloom.
   3. one fragment shader draws every CRT effect in a single GPU pass:
      curve, bloom, horizontal bloom, chroma, static, scanlines, flare,
      vignette, flicker and the slice glitch.

   WebGPU when the browser has it, WebGL2 otherwise. os.js decides when
   to switch it on (LoupyGPU.configure) and falls back to the CSS/SVG
   effects when neither is available.
   ===================================================================== */
(function () {
  "use strict";

  const CURVE = 0.022; // same strength as the SVG curve, so the cursor maths match
  const GLOW_DIV = 4;  // the bloom source is a quarter-size copy

  let canvas = null, root = null, skip = new Set();
  let backend = null;                 // { kind, upload(page, glow), draw(u), resize(w, h) }
  let page = null, pg = null, glow = null, gg = null;
  let W = 0, H = 0, dpr = 1;
  let active = false, dirty = true, lastRaster = 0, raf = 0;
  let fx = {};
  const glitch = { amt: 0, seed: 0, until: 0, rect: [0, 0, 0, 0] };
  const flare = { x: 0, y: 0 };
  const stats = { rasterMs: 0, rasters: 0 };
  const t0 = performance.now();

  /* ------------------------------------------------------------------
     1. Page raster
     ------------------------------------------------------------------ */
  const range = document.createRange();
  const fontCache = new Map();

  function metrics(font) {
    let m = fontCache.get(font);
    if (!m) {
      pg.font = font;
      const t = pg.measureText("Mg");
      const a = t.fontBoundingBoxAscent !== undefined ? t.fontBoundingBoxAscent : t.actualBoundingBoxAscent;
      const d = t.fontBoundingBoxDescent !== undefined ? t.fontBoundingBoxDescent : t.actualBoundingBoxDescent;
      m = { a, d };
      fontCache.set(font, m);
    }
    return m;
  }
  const asc = (font) => metrics(font).a;
  // baseline of a single line of text centred in a box (line-height leading)
  const baselineIn = (r) => { const m = metrics(pg.font); return r.top + (r.height - (m.a + m.d)) / 2 + m.a; };

  const transparent = (c) => !c || c === "transparent" || /rgba\([^)]*,\s*0\)$/.test(c);

  function withClip(clip, fn) {
    if (!clip) return fn();
    pg.save();
    pg.beginPath();
    pg.rect(clip[0], clip[1], clip[2] - clip[0], clip[3] - clip[1]);
    pg.clip();
    fn();
    pg.restore();
  }

  function fontOf(cs) { return `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; }

  function setText(cs, alpha) {
    pg.font = fontOf(cs);
    pg.fillStyle = cs.color;
    pg.globalAlpha = alpha;
    pg.letterSpacing = cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing;
  }

  function transformText(t, cs) {
    if (cs.textTransform === "uppercase") return t.toUpperCase();
    if (cs.textTransform === "lowercase") return t.toLowerCase();
    return t;
  }

  function drawTextNode(node, cs, clip, alpha) {
    const data = node.data;
    if (!data || !/\S/.test(data)) return;
    range.selectNodeContents(node);
    const rects = range.getClientRects();
    if (!rects.length) return;
    setText(cs, alpha);
    const font = pg.font, a = asc(font);
    const pre = cs.whiteSpace.startsWith("pre") || cs.whiteSpace === "break-spaces";
    withClip(clip, () => {
      if (rects.length === 1) {
        const r = rects[0];
        let t = pre ? data.replace(/\n/g, "") : data.replace(/\s+/g, " ");
        // monospace: trim spaces the browser collapsed away at line edges
        const cw = pg.measureText("M").width || 1, n = Math.round(r.width / cw);
        if (t.length > n) t = t.replace(/^ +/, "");
        if (t.length > n) t = t.replace(/ +$/, "");
        pg.fillText(transformText(t, cs), r.left, r.top + a);
        return;
      }
      // wrapped or multi-line text: draw it in runs of characters that share a line
      let run = "", rx = 0, ry = 0, last = null;
      const flush = () => { if (run.trim()) pg.fillText(transformText(run, cs), rx, ry + a); run = ""; };
      for (let i = 0; i < data.length; i++) {
        const ch = data[i];
        if (ch === "\n") { flush(); last = null; continue; }
        range.setStart(node, i); range.setEnd(node, i + 1);
        const cr = range.getClientRects()[0];
        if (!cr || cr.width === 0) continue; // collapsed whitespace
        if (!last || Math.abs(cr.top - last.top) > 1 || cr.left < last.left) { flush(); rx = cr.left; ry = cr.top; }
        run += pre || ch !== "\n" ? ch : " ";
        last = cr;
      }
      flush();
    });
  }

  function intersect(a, b) {
    if (!a) return b;
    const r = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
    if (r[2] < r[0]) r[2] = r[0];
    if (r[3] < r[1]) r[3] = r[1];
    return r;
  }

  function borders(r, cs, alpha) {
    const bt = parseFloat(cs.borderTopWidth), br = parseFloat(cs.borderRightWidth), bb = parseFloat(cs.borderBottomWidth), bl = parseFloat(cs.borderLeftWidth);
    if (!(bt || br || bb || bl)) return;
    pg.globalAlpha = alpha;
    const rad = parseFloat(cs.borderTopLeftRadius);
    if (rad && bt && bt === br && bt === bb && bt === bl && cs.borderTopStyle !== "none") {
      pg.strokeStyle = cs.borderTopColor; pg.lineWidth = bt;
      const ry = parseFloat(cs.borderTopLeftRadius.split(" ")[1] || rad);
      pg.beginPath();
      pg.ellipse && roundRectE(r.left + bt / 2, r.top + bt / 2, r.width - bt, r.height - bt, rad, ry);
      pg.stroke();
      return;
    }
    if (bt && cs.borderTopStyle !== "none") { pg.fillStyle = cs.borderTopColor; pg.fillRect(r.left, r.top, r.width, bt); }
    if (bb && cs.borderBottomStyle !== "none") {
      pg.fillStyle = cs.borderBottomColor;
      if (cs.borderBottomStyle === "dashed" || cs.borderBottomStyle === "dotted") {
        const d = cs.borderBottomStyle === "dashed" ? 3 * bb : bb;
        for (let x = r.left; x < r.right; x += 2 * d) pg.fillRect(x, r.bottom - bb, Math.min(d, r.right - x), bb);
      } else pg.fillRect(r.left, r.bottom - bb, r.width, bb);
    }
    if (bl && cs.borderLeftStyle !== "none") { pg.fillStyle = cs.borderLeftColor; pg.fillRect(r.left, r.top, bl, r.height); }
    if (br && cs.borderRightStyle !== "none") { pg.fillStyle = cs.borderRightColor; pg.fillRect(r.right - br, r.top, br, r.height); }
  }
  // rounded rectangle with elliptical corners (the CRT frame)
  function roundRectE(x, y, w, h, rx, ry) {
    pg.moveTo(x + rx, y);
    pg.lineTo(x + w - rx, y); pg.ellipse(x + w - rx, y + ry, rx, ry, 0, -Math.PI / 2, 0);
    pg.lineTo(x + w, y + h - ry); pg.ellipse(x + w - rx, y + h - ry, rx, ry, 0, 0, Math.PI / 2);
    pg.lineTo(x + rx, y + h); pg.ellipse(x + rx, y + h - ry, rx, ry, 0, Math.PI / 2, Math.PI);
    pg.lineTo(x, y + ry); pg.ellipse(x + rx, y + ry, rx, ry, 0, Math.PI, Math.PI * 1.5);
    pg.closePath();
  }

  const blinkOn = (period) => ((performance.now() / (period * 1000)) % 1) < 0.5;

  function pseudo(el, r, cs, clip, alpha) {
    const cl = el.classList;
    // dotted leaders between a label and its type
    if (cl.contains("leader")) {
      setText(cs, alpha);
      const cw = pg.measureText(".").width || 1, n = Math.floor(r.width / cw + 0.01);
      withClip(intersect(clip, [r.left, r.top, r.right, r.bottom]), () => pg.fillText(".".repeat(n), r.left, baselineIn(r)));
      return;
    }
    // "- " bullets in documents
    if (el.tagName === "LI" && el.parentElement && el.parentElement.closest(".doc") && el.parentElement.tagName === "UL") {
      const b = getComputedStyle(el, "::before").content;
      if (b && b !== "none" && b !== '""' && b !== "normal") {
        setText(cs, alpha);
        const cw = pg.measureText("M").width;
        withClip(clip, () => pg.fillText(b.replace(/^"|"$/g, ""), r.left + parseFloat(cs.paddingLeft) - 2 * cw, r.top + (lineH(cs) - (metrics(pg.font).a + metrics(pg.font).d)) / 2 + asc(pg.font)));
      }
    }
    // numbers of ordered lists ("1. ") just left of each item
    if (el.tagName === "LI" && el.parentElement && el.parentElement.tagName === "OL" && cs.listStyleType !== "none") {
      const n = [...el.parentElement.children].indexOf(el) + (el.parentElement.start || 1);
      range.selectNodeContents(el);
      const fr = range.getClientRects()[0];
      if (fr) { setText(cs, alpha); pg.textAlign = "right"; withClip(clip, () => pg.fillText(n + ". ", r.left, fr.top + asc(pg.font))); pg.textAlign = "left"; }
    }
    // [ ] brackets around the intro text
    if (cl.contains("bracket")) {
      const ps = getComputedStyle(el, "::before"), w = parseFloat(ps.width) || 8, bw = parseFloat(ps.borderTopWidth) || 2;
      pg.globalAlpha = alpha; pg.fillStyle = ps.borderTopColor;
      withClip(clip, () => {
        pg.fillRect(r.left, r.top, bw, r.height); pg.fillRect(r.left, r.top, w, bw); pg.fillRect(r.left, r.bottom - bw, w, bw);
        pg.fillRect(r.right - bw, r.top, bw, r.height); pg.fillRect(r.right - w, r.top, w, bw); pg.fillRect(r.right - w, r.bottom - bw, w, bw);
      });
    }
    // block caret while a page types itself out
    if (cl.contains("typing") && blinkOn(1)) {
      range.selectNodeContents(el);
      const rs = range.getClientRects(), lr = rs[rs.length - 1];
      if (lr) { setText(cs, alpha); withClip(clip, () => pg.fillText("█", lr.right, lr.top + asc(pg.font))); }
    }
  }

  function lineH(cs) { const l = parseFloat(cs.lineHeight); return isNaN(l) ? parseFloat(cs.fontSize) * 1.2 : l; }

  function drawInput(el, r, cs, clip, alpha) {
    const pl = parseFloat(cs.paddingLeft) || 0;
    setText(cs, alpha);
    const y = baselineIn(r);
    withClip(intersect(clip, [r.left, r.top, r.right, r.bottom]), () => {
      const focused = document.activeElement === el;
      if (el.value) {
        const t = transformText(el.value, cs);
        pg.fillText(t, r.left + pl, y);
        if (focused && blinkOn(1.06)) { const x = r.left + pl + pg.measureText(t.slice(0, el.selectionEnd || t.length)).width; pg.fillRect(x, r.top + 2, 1.5, r.height - 4); }
      } else if (!focused) {
        if (el.placeholder && blinkOn(1.06)) pg.fillText(el.placeholder, r.left + pl, y);
      } else if (blinkOn(1.06)) {
        pg.fillRect(r.left + pl, r.top + 2, 1.5, r.height - 4);
      }
    });
  }

  function scrollbar(el, r, cs, clip, alpha) {
    if (el.scrollHeight <= el.clientHeight + 1) return;
    const sw = r.width - el.clientWidth - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth);
    if (sw < 2) return;
    const x = r.right - parseFloat(cs.borderRightWidth) - sw, top = r.top + parseFloat(cs.borderTopWidth), h = el.clientHeight;
    const th = Math.max(20, (h * el.clientHeight) / el.scrollHeight), ty = top + ((h - th) * el.scrollTop) / (el.scrollHeight - el.clientHeight);
    const rs = getComputedStyle(document.documentElement);
    pg.globalAlpha = alpha;
    pg.fillStyle = rs.getPropertyValue("--bg").trim() || "#08070b"; pg.fillRect(x, top, sw, h);
    pg.fillStyle = rs.getPropertyValue("--line").trim() || "#eee"; pg.fillRect(x + 3, ty + 3, sw - 6, th - 6);
  }

  function walk(el, clip, alpha) {
    if (el === canvas || skip.has(el) || el.classList.contains("sr-only")) return;
    if (region) { const q = el.getBoundingClientRect(); if ((q.width || q.height) && (q.right < region[0] || q.left > region[2] || q.bottom < region[1] || q.top > region[3])) return; }
    const cs = getComputedStyle(el);
    if (cs.display === "none") return;
    const op = parseFloat(cs.opacity);
    alpha *= isNaN(op) ? 1 : op;
    if (alpha <= 0.01) return;
    const visible = cs.visibility !== "hidden";
    const r = el.getBoundingClientRect();
    if (clip && (r.right < clip[0] || r.left > clip[2] || r.bottom < clip[1] || r.top > clip[3]) && cs.position !== "fixed") return;

    if (visible) {
      // inline boxes can wrap: paint each line fragment on its own
      const boxes = cs.display === "inline" ? el.getClientRects() : [r];
      for (const b of boxes) {
        if (!transparent(cs.backgroundColor) && b.width && b.height) {
          pg.globalAlpha = alpha; pg.fillStyle = cs.backgroundColor;
          withClip(clip, () => pg.fillRect(b.left, b.top, b.width, b.height));
        }
        withClip(clip, () => borders(b, cs, alpha));
      }
      if (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) {
        const ow = parseFloat(cs.outlineWidth), oo = parseFloat(cs.outlineOffset) || 0;
        pg.globalAlpha = alpha; pg.strokeStyle = cs.outlineColor; pg.lineWidth = ow;
        withClip(clip, () => pg.strokeRect(r.left - oo - ow / 2, r.top - oo - ow / 2, r.width + 2 * (oo + ow / 2), r.height + 2 * (oo + ow / 2)));
      }
      const tag = el.tagName;
      if ((tag === "IMG" && el.complete && el.naturalWidth) || tag === "CANVAS") {
        if (r.width && r.height && (tag === "IMG" || el.width)) {
          pg.globalAlpha = alpha;
          pg.imageSmoothingEnabled = cs.imageRendering !== "pixelated" && cs.imageRendering !== "crisp-edges";
          const cp = cs.clipPath && cs.clipPath !== "none" ? insetClip(cs.clipPath, r) : null;
          withClip(cp ? intersect(clip, cp) : clip, () => { try { pg.drawImage(el, r.left, r.top, r.width, r.height); } catch (e) {} });
          pg.imageSmoothingEnabled = true;
        }
        return;
      }
      if (tag === "INPUT") { drawInput(el, r, cs, clip, alpha); return; }
      pseudo(el, r, cs, clip, alpha);
    }

    let inner = clip;
    if (cs.overflowX !== "visible" || cs.overflowY !== "visible") {
      inner = intersect(clip, [r.left + parseFloat(cs.borderLeftWidth), r.top + parseFloat(cs.borderTopWidth), r.right - parseFloat(cs.borderRightWidth), r.bottom - parseFloat(cs.borderBottomWidth)]);
    }
    for (let n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 1) walk(n, inner, alpha);
      else if (n.nodeType === 3 && visible) drawTextNode(n, cs, inner, alpha);
    }
    if (visible && (cs.overflowY === "auto" || cs.overflowY === "scroll")) withClip(clip, () => scrollbar(el, r, cs, clip, alpha));
  }

  // PowerGlitch slices use clip-path: inset(top right bottom left)
  function insetClip(v, r) {
    const m = /inset\(([^)]*)\)/.exec(v);
    if (!m) return null;
    const p = m[1].trim().split(/\s+/).map((s, i) => (s.endsWith("%") ? (parseFloat(s) / 100) * (i % 2 ? r.width : r.height) : parseFloat(s) || 0));
    const [t, ri = t, b = t, l = ri] = p;
    return [r.left + l, r.top + t, r.right - ri, r.bottom - b];
  }

  // region: only redraw what overlaps this box (a canvas like the scope that changed)
  let region = null;
  function rasterNow(box) {
    const t = performance.now();
    pg.setTransform(dpr, 0, 0, dpr, 0, 0);
    pg.globalAlpha = 1;
    region = box || null;
    if (region) { pg.save(); pg.beginPath(); pg.rect(region[0], region[1], region[2] - region[0], region[3] - region[1]); pg.clip(); }
    // the CRT's own background (a radial gradient that 2D canvas draws itself)
    const g = pg.createRadialGradient(W * 0.5, H * 0.45, 0, W * 0.5, H * 0.45, Math.hypot(W, H) * 0.5);
    g.addColorStop(0, "#110f16"); g.addColorStop(0.55, "#060509"); g.addColorStop(1, "#010102");
    pg.fillStyle = g; pg.fillRect(0, 0, W, H);
    walk(root, null, 1);
    if (region) pg.restore();
    region = null;
    pg.globalAlpha = 1;
    // bright parts only, small and blurred: the bloom source
    gg.setTransform(1, 0, 0, 1, 0, 0);
    gg.filter = "none";
    gg.fillStyle = "#000"; gg.fillRect(0, 0, glow.width, glow.height);
    gg.filter = "contrast(220%) blur(1px)";
    gg.drawImage(page, 0, 0, glow.width, glow.height);
    try { backend.upload(page, glow); }
    catch (e) { console.warn("LoupyGPU: WebGPU upload failed, switching to WebGL2", e); fallbackToGL(); }
    stats.rasterMs = stats.rasterMs * 0.9 + (performance.now() - t) * 0.1;
    stats.rasters++;
  }

  /* ------------------------------------------------------------------
     2. Shaders (same maths in GLSL and WGSL)
     ------------------------------------------------------------------ */
  // uniform layout (32 floats):
  //  0 res.xy (css px)  2 dpr  3 time
  //  4 frame.xywh
  //  8 curve  9 bloom 10 hbloom 11 chroma
  // 12 static 13 scan 14 flare 15 flicker
  // 16 vignette 17 glitchAmt 18 glitchSeed 19 -
  // 20 glitch.xywh
  // 24 flare.xy
  const GLSL_FS = `#version 300 es
precision highp float;
uniform sampler2D uPage, uGlow;
uniform float u[28];
out vec4 o;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 pageAt(vec2 p) { return texture(uPage, p / vec2(u[0], u[1])).rgb; }
vec3 glowAt(vec2 p) { return texture(uGlow, p / vec2(u[0], u[1])).rgb; }
vec3 screenB(vec3 a, vec3 b) { return 1.0 - (1.0 - a) * (1.0 - clamp(b, 0.0, 1.0)); }
void main() {
  vec2 res = vec2(u[0], u[1]);
  float t = u[3];
  vec2 p = vec2(gl_FragCoord.x, res.y * u[2] - gl_FragCoord.y) / u[2];
  vec2 s = p;
  if (u[8] > 0.5) {
    vec2 h = vec2(u[6], u[7]) * 0.5, c = vec2(u[4], u[5]) + h, n = (p - c) / h;
    s = p + n * ${CURVE.toFixed(4)} * dot(n, n) * h;
  }
  if (u[17] > 0.0 && s.x > u[20] && s.x < u[20] + u[22] && s.y > u[21] && s.y < u[21] + u[23]) {
    float band = floor((s.y - u[21]) / (4.0 + 10.0 * hash(vec2(u[18], 1.0))));
    if (hash(vec2(band, u[18])) > 0.55) s.x += (hash(vec2(band, u[18] + 3.0)) - 0.5) * u[17];
  }
  vec3 col = pageAt(s);
  if (u[11] > 0.5) {
    float l = dot(pageAt(s + vec2(1.0, 0.0)), vec3(0.333)), r = dot(pageAt(s - vec2(1.0, 0.0)), vec3(0.333));
    col = max(col, max(vec3(1.0, 0.16, 0.27) * l * 0.16, vec3(0.16, 0.59, 1.0) * r * 0.16));
  }
  if (u[9] > 0.5) col = screenB(col, glowAt(s) * 0.55);
  if (u[10] > 0.5) {
    vec3 hb = vec3(0.0); float wsum = 0.0;
    for (int i = -7; i <= 7; i++) { float w = exp(-float(i * i) / 18.0); hb += glowAt(s + vec2(float(i) * 9.0, 0.0)) * w; wsum += w; }
    col = screenB(col, hb / wsum * 0.35);
  }
  if (u[12] > 0.5) {
    float n = hash(floor(p / 2.0) + floor(t * 7.0) * vec2(7.13, 3.71));
    col = mix(col, vec3(n), 0.05);
  }
  if (u[13] > 0.5) {
    float m = mod(p.y - mod(t / 9.0 * 300.0, 300.0), 3.0);
    col *= 1.0 - 0.28 * clamp(m - 2.0, 0.0, 1.0);
    float bh = res.y * 0.18, by = (-1.1 + 7.2 * fract(t / 7.5)) * bh, k = (p.y - by) / bh;
    if (k > 0.0 && k < 1.0) col += 0.035 * (1.0 - abs(k * 2.0 - 1.0));
  }
  if (u[14] > 0.5) {
    vec2 d = p - vec2(u[24], u[25]);
    float L = length(res), r = length(d) / L;
    float a = r < 0.09 ? mix(0.035, 0.01, r / 0.09) : (r < 0.2 ? mix(0.01, 0.0, (r - 0.09) / 0.11) : 0.0);
    float e1 = length(d / vec2(0.7 * res.x, 0.03 * res.y)), e2 = length(d / vec2(0.35 * res.x, 0.01 * res.y));
    float ph = fract(t / 5.0), pulse = ph < 0.5 ? 1.0 - 0.5 * ph : (ph < 0.52 ? 0.75 + (ph - 0.5) * 10.0 : 0.95 + (ph - 0.52) * 0.104);
    vec3 f = vec3(a + 0.04 * max(0.0, 1.0 - e1 / 0.7)) + vec3(1.0, 0.94, 0.94) * 0.06 * max(0.0, 1.0 - e2 / 0.7);
    col = screenB(col, f * pulse);
  }
  if (u[16] > 0.5) {
    float g = 0.03 * max(0.0, 1.0 - length((p - res * vec2(0.58, 0.52)) / (res * vec2(0.45, 0.4))) / 0.7);
    col = mix(col, vec3(1.0), g);
    float e = length((p - res * 0.5) / (res * 0.70711));
    col *= 1.0 - 0.3 * clamp((e - 0.7) / 0.3, 0.0, 1.0);
  }
  if (u[15] > 0.5) {
    float ph = fract(t / 4.0) * 100.0;
    float k = max(0.07 * max(0.0, 1.0 - abs(ph - 42.0)), 0.03 * max(0.0, 1.0 - abs(ph - 77.5) * 2.0));
    col *= 1.0 - k;
  }
  o = vec4(col, 1.0);
}`;

  const GLSL_VS = `#version 300 es
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

  const WGSL = `
struct U { v: array<vec4f, 7> };
@group(0) @binding(0) var<uniform> uu: U;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var tPage: texture_2d<f32>;
@group(0) @binding(3) var tGlow: texture_2d<f32>;
fn u(i: u32) -> f32 { return uu.v[i / 4u][i % 4u]; }
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(12.9898, 78.233))) * 43758.5453); }
fn pageAt(p: vec2f) -> vec3f { return textureSampleLevel(tPage, samp, p / vec2f(u(0u), u(1u)), 0.0).rgb; }
fn glowAt(p: vec2f) -> vec3f { return textureSampleLevel(tGlow, samp, p / vec2f(u(0u), u(1u)), 0.0).rgb; }
fn screenB(a: vec3f, b: vec3f) -> vec3f { return 1.0 - (1.0 - a) * (1.0 - clamp(b, vec3f(0.0), vec3f(1.0))); }
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let res = vec2f(u(0u), u(1u));
  let t = u(3u);
  let p = fc.xy / u(2u);
  var s = p;
  if (u(8u) > 0.5) {
    let h = vec2f(u(6u), u(7u)) * 0.5; let c = vec2f(u(4u), u(5u)) + h; let n = (p - c) / h;
    s = p + n * ${CURVE.toFixed(4)} * dot(n, n) * h;
  }
  if (u(17u) > 0.0 && s.x > u(20u) && s.x < u(20u) + u(22u) && s.y > u(21u) && s.y < u(21u) + u(23u)) {
    let band = floor((s.y - u(21u)) / (4.0 + 10.0 * hash(vec2f(u(18u), 1.0))));
    if (hash(vec2f(band, u(18u))) > 0.55) { s.x += (hash(vec2f(band, u(18u) + 3.0)) - 0.5) * u(17u); }
  }
  var col = pageAt(s);
  if (u(11u) > 0.5) {
    let l = dot(pageAt(s + vec2f(1.0, 0.0)), vec3f(0.333)); let r = dot(pageAt(s - vec2f(1.0, 0.0)), vec3f(0.333));
    col = max(col, max(vec3f(1.0, 0.16, 0.27) * l * 0.16, vec3f(0.16, 0.59, 1.0) * r * 0.16));
  }
  if (u(9u) > 0.5) { col = screenB(col, glowAt(s) * 0.55); }
  if (u(10u) > 0.5) {
    var hb = vec3f(0.0); var wsum = 0.0;
    for (var i = -7; i <= 7; i++) { let w = exp(-f32(i * i) / 18.0); hb += glowAt(s + vec2f(f32(i) * 9.0, 0.0)) * w; wsum += w; }
    col = screenB(col, hb / wsum * 0.35);
  }
  if (u(12u) > 0.5) {
    let n = hash(floor(p / 2.0) + floor(t * 7.0) * vec2f(7.13, 3.71));
    col = mix(col, vec3f(n), 0.05);
  }
  if (u(13u) > 0.5) {
    let m = (p.y - (t / 9.0 * 300.0) % 300.0 + 3000.0) % 3.0;
    col *= 1.0 - 0.28 * clamp(m - 2.0, 0.0, 1.0);
    let bh = res.y * 0.18; let by = (-1.1 + 7.2 * fract(t / 7.5)) * bh; let k = (p.y - by) / bh;
    if (k > 0.0 && k < 1.0) { col += vec3f(0.035 * (1.0 - abs(k * 2.0 - 1.0))); }
  }
  if (u(14u) > 0.5) {
    let d = p - vec2f(u(24u), u(25u));
    let L = length(res); let r = length(d) / L;
    var a = 0.0;
    if (r < 0.09) { a = mix(0.035, 0.01, r / 0.09); } else if (r < 0.2) { a = mix(0.01, 0.0, (r - 0.09) / 0.11); }
    let e1 = length(d / vec2f(0.7 * res.x, 0.03 * res.y)); let e2 = length(d / vec2f(0.35 * res.x, 0.01 * res.y));
    let ph = fract(t / 5.0);
    var pulse = 0.95 + (ph - 0.52) * 0.104;
    if (ph < 0.5) { pulse = 1.0 - 0.5 * ph; } else if (ph < 0.52) { pulse = 0.75 + (ph - 0.5) * 10.0; }
    let f = vec3f(a + 0.04 * max(0.0, 1.0 - e1 / 0.7)) + vec3f(1.0, 0.94, 0.94) * 0.06 * max(0.0, 1.0 - e2 / 0.7);
    col = screenB(col, f * pulse);
  }
  if (u(16u) > 0.5) {
    let g = 0.03 * max(0.0, 1.0 - length((p - res * vec2f(0.58, 0.52)) / (res * vec2f(0.45, 0.4))) / 0.7);
    col = mix(col, vec3f(1.0), g);
    let e = length((p - res * 0.5) / (res * 0.70711));
    col *= 1.0 - 0.3 * clamp((e - 0.7) / 0.3, 0.0, 1.0);
  }
  if (u(15u) > 0.5) {
    let ph = fract(t / 4.0) * 100.0;
    let k = max(0.07 * max(0.0, 1.0 - abs(ph - 42.0)), 0.03 * max(0.0, 1.0 - abs(ph - 77.5) * 2.0));
    col *= 1.0 - k;
  }
  return vec4f(col, 1.0);
}`;

  /* ------------------------------------------------------------------
     3. Backends
     ------------------------------------------------------------------ */
  async function webgpu(cv) {
    if (!navigator.gpu) return null;
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return null;
    const device = await adapter.requestDevice();
    let lost = false;
    device.lost.then((i) => { if (i.reason !== "destroyed") { console.warn("LoupyGPU: WebGPU device lost, switching to WebGL2", i.message); lost = true; } });
    const ctx = cv.getContext("webgpu");
    if (!ctx) return null;
    const format = navigator.gpu.getPreferredCanvasFormat();
    ctx.configure({ device, format, alphaMode: "opaque" });
    const mod = device.createShaderModule({ code: WGSL });
    const pipe = device.createRenderPipeline({ layout: "auto", vertex: { module: mod, entryPoint: "vs" }, fragment: { module: mod, entryPoint: "fs", targets: [{ format }] }, primitive: { topology: "triangle-list" } });
    const ubuf = device.createBuffer({ size: 28 * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const samp = device.createSampler({ magFilter: "linear", minFilter: "linear", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" });
    let tp = null, tg = null, bind = null;
    const tex = (w, h) => device.createTexture({ size: [w, h], format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    const data = new Float32Array(28);
    return {
      kind: "WebGPU",
      adapter, device, // keep references so the GPU instance is never collected
      get lost() { return lost; },
      resize(pw, ph, gw, gh) {
        tp && tp.destroy(); tg && tg.destroy();
        tp = tex(pw, ph); tg = tex(gw, gh);
        bind = device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: ubuf } }, { binding: 1, resource: samp }, { binding: 2, resource: tp.createView() }, { binding: 3, resource: tg.createView() }] });
      },
      upload(a, b) {
        device.queue.copyExternalImageToTexture({ source: a }, { texture: tp }, [a.width, a.height]);
        device.queue.copyExternalImageToTexture({ source: b }, { texture: tg }, [b.width, b.height]);
      },
      draw(u) {
        if (!bind) return;
        data.set(u);
        device.queue.writeBuffer(ubuf, 0, data);
        const enc = device.createCommandEncoder();
        const pass = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
        pass.setPipeline(pipe); pass.setBindGroup(0, bind); pass.draw(3); pass.end();
        device.queue.submit([enc.finish()]);
      }
    };
  }

  function webgl2(cv) {
    const gl = cv.getContext("webgl2", { alpha: false, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
    if (!gl) return null;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, GLSL_VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, GLSL_FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const mk = (unit) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
    const tp = mk(0), tg = mk(1);
    gl.uniform1i(gl.getUniformLocation(prog, "uPage"), 0);
    gl.uniform1i(gl.getUniformLocation(prog, "uGlow"), 1);
    const loc = gl.getUniformLocation(prog, "u");
    gl.bindVertexArray(gl.createVertexArray());
    return {
      kind: "WebGL2",
      resize() { gl.viewport(0, 0, cv.width, cv.height); },
      upload(a, b) {
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tp); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, a);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tg); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, b);
      },
      draw(u) { gl.uniform1fv(loc, u); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    };
  }

  /* ------------------------------------------------------------------
     4. Loop
     ------------------------------------------------------------------ */
  const U = new Float32Array(28);
  let frameEl = null;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    const pw = Math.round(W * dpr), ph = Math.round(H * dpr);
    canvas.width = pw; canvas.height = ph;
    page.width = pw; page.height = ph;
    glow.width = Math.max(1, Math.round(W / GLOW_DIV)); glow.height = Math.max(1, Math.round(H / GLOW_DIV));
    fontCache.clear();
    backend.resize(pw, ph, glow.width, glow.height);
    dirty = true;
  }

  function frame(now) {
    raf = 0;
    if (!active) return;
    if (backend.lost) fallbackToGL();
    if (!active) return;
    if (canvas.width !== Math.round(innerWidth * Math.min(window.devicePixelRatio || 1, 2)) || canvas.height !== Math.round(innerHeight * Math.min(window.devicePixelRatio || 1, 2))) resize();
    // page changes are drawn at most ~30 times a second; a slow tick catches CSS blinks
    // blinking carets and placeholders: repaint just their boxes a few times a second
    if (now - lastBlink > 250) { lastBlink = now; root.querySelectorAll("input, .typing").forEach((n) => regions.add(n.closest(".cell") || n)); }
    if (dirty && now - lastRaster > 32) { dirty = false; regions.clear(); lastRaster = now; rasterNow(); }
    else if (regions.size && now - lastRegion > 32) {
      lastRegion = now;
      let box = null;
      regions.forEach((n) => { if (!n.isConnected) return; const r = n.getBoundingClientRect(); box = box ? [Math.min(box[0], r.left), Math.min(box[1], r.top), Math.max(box[2], r.right), Math.max(box[3], r.bottom)] : [r.left, r.top, r.right, r.bottom]; });
      regions.clear();
      if (box) rasterNow(box);
    }
    const fr = frameEl.getBoundingClientRect();
    if (glitch.amt && now > glitch.until) glitch.amt = 0;
    U[0] = W; U[1] = H; U[2] = dpr; U[3] = (now - t0) / 1000;
    U[4] = fr.left; U[5] = fr.top; U[6] = fr.width; U[7] = fr.height;
    U[8] = fx.curve ? 1 : 0; U[9] = fx.bloom ? 1 : 0; U[10] = fx.hbloom ? 1 : 0; U[11] = fx.chroma ? 1 : 0;
    U[12] = fx.static ? 1 : 0; U[13] = fx.scan ? 1 : 0; U[14] = fx.flare ? 1 : 0; U[15] = fx.flicker ? 1 : 0;
    U[16] = fx.vignette ? 1 : 0; U[17] = glitch.amt; U[18] = glitch.seed;
    U[20] = glitch.rect[0]; U[21] = glitch.rect[1]; U[22] = glitch.rect[2]; U[23] = glitch.rect[3];
    U[24] = flare.x; U[25] = flare.y;
    backend.draw(U);
    raf = requestAnimationFrame(frame);
  }

  const markDirty = () => { dirty = true; };
  const regions = new Set();
  let lastRegion = 0, lastBlink = 0;
  // most changes stay inside one grid cell (the marquee, a hovered row, the
  // content pane): repaint only that cell; anything else repaints everything
  function markNode(n) {
    const e = n && (n.nodeType === 1 ? n : n.parentElement);
    const c = e && e.closest && e.closest(".cell");
    if (c) regions.add(c); else dirty = true;
  }
  const onMutations = (list) => list.forEach((m) => markNode(m.target));
  const onEvent = (e) => markNode(e.target);
  function fallbackToGL() {
    const c = canvas.cloneNode(); canvas.replaceWith(c); canvas = c;
    try { backend = webgl2(canvas); } catch (e) { backend = null; }
    if (!backend) { active = false; window.LoupyGPU.ok = false; canvas.style.display = "none"; document.body.classList.remove("gpu"); return; }
    window.LoupyGPU.kind = backend.kind;
    if (active) { canvas.style.display = "block"; resize(); }
  }

  window.LoupyGPU = {
    ok: false,
    kind: "",
    stats,
    // set up the canvas and pick WebGPU or WebGL2; resolves to true when ready
    async init(opts) {
      canvas = opts.canvas; root = opts.root; frameEl = opts.frame;
      skip = new Set(opts.skip || []);
      page = document.createElement("canvas"); pg = page.getContext("2d", { alpha: false });
      glow = document.createElement("canvas"); gg = glow.getContext("2d", { alpha: false });
      const want = new URLSearchParams(location.search).get("gpu"); // ?gpu=webgl to force the fallback
      try { if (want !== "webgl") backend = await webgpu(canvas); } catch (e) { backend = null; }
      if (!backend) {
        // a canvas that tried WebGPU cannot switch to WebGL: use a fresh one
        if (canvas.getContext && want !== "webgl") { const c = canvas.cloneNode(); canvas.replaceWith(c); canvas = c; }
        try { backend = webgl2(canvas); } catch (e) { console.warn("LoupyGPU:", e); backend = null; }
      }
      if (!backend) return false;
      this.ok = true; this.kind = backend.kind;
      new MutationObserver(onMutations).observe(root, { subtree: true, childList: true, characterData: true, attributes: true });
      ["scroll", "pointerover", "pointerout", "focusin", "focusout", "input", "animationstart", "animationend", "transitionend", "load"].forEach((e) => root.addEventListener(e, onEvent, { capture: true, passive: true }));
      new MutationObserver(markDirty).observe(document.body, { attributes: true, attributeFilter: ["class"] });
      addEventListener("resize", markDirty);
      document.addEventListener("selectionchange", markDirty);
      document.fonts && document.fonts.addEventListener && document.fonts.addEventListener("loadingdone", () => { fontCache.clear(); markDirty(); });
      return true;
    },
    configure(on, flags) {
      fx = flags || fx;
      if (!this.ok) return;
      if (on && !active) { active = true; resize(); canvas.style.display = "block"; raf = requestAnimationFrame(frame); }
      if (!on && active) { active = false; cancelAnimationFrame(raf); raf = 0; canvas.style.display = "none"; }
      dirty = true;
    },
    get active() { return active; },
    dirty: markDirty,
    // a canvas on the page redrew itself: repaint just its box
    dirtyCanvas(node) { if (node) regions.add(node); else dirty = true; },
    flare(x, y) { flare.x = x; flare.y = y; },
    glitch(rect, strong) {
      if (!rect) return;
      glitch.rect = [rect.left - 4, rect.top - 4, rect.width + 8, rect.height + 8];
      glitch.amt = strong ? 26 : 16; glitch.seed = Math.random() * 100;
      glitch.until = performance.now() + (strong ? 380 : 260);
      // re-roll the slices a few times while it lasts
      let n = strong ? 5 : 3;
      const roll = () => { if (n-- > 0 && glitch.amt) { glitch.seed = Math.random() * 100; setTimeout(roll, 60); } };
      setTimeout(roll, 60);
    },
    canvas: () => canvas,
    shaders: { WGSL, GLSL_FS, GLSL_VS } // for tests
  };
})();
