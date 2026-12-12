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

  let canvas = null, root = null, skip = new Set();
  let backend = null;                 // { kind, upload(page, box), draw(u), resize(w, h) }
  let page = null, pg = null;
  let W = 0, H = 0, dpr = 1;
  let active = false, dirty = true, lastRaster = 0, raf = 0;
  let fx = {};
  const glitch = { amt: 0, seed: 0, until: 0, rect: [0, 0, 0, 0] };
  const flare = { x: 0, y: 0 };
  const stats = { rasterMs: 0, rasters: 0, fast: 0, frames: 0, fps: 30 };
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
          if (tag === "CANVAS") {
            // a region redraw only refreshes the underlay when it covers the whole canvas
            const whole = !region || (r.left >= region[0] && r.top >= region[1] && r.right <= region[2] && r.bottom <= region[3]);
            if (whole && !cp) keepUnderlay(el, r, clip, alpha); else live.delete(el);
          }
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

  // live canvases (the scope, the portrait reveal) redraw many times a second:
  // keep what is under each one, so a redraw is two drawImage calls instead of
  // walking the page again
  const live = new Map();
  function keepUnderlay(el, r, clip, alpha) {
    let e = live.get(el);
    if (!e) { e = { ul: document.createElement("canvas") }; e.g = e.ul.getContext("2d"); live.set(el, e); }
    const x = Math.floor(r.left * dpr), y = Math.floor(r.top * dpr);
    const w = Math.ceil(r.right * dpr) - x, h = Math.ceil(r.bottom * dpr) - y;
    if (w <= 0 || h <= 0) { live.delete(el); return; }
    if (e.ul.width !== w || e.ul.height !== h) { e.ul.width = w; e.ul.height = h; }
    e.g.drawImage(page, x, y, w, h, 0, 0, w, h);
    Object.assign(e, { x, y, w, h, l: r.left, t: r.top, rw: r.width, rh: r.height, clip, alpha });
  }
  // true when the canvas could be repainted from its saved underlay
  function fastCanvas(el) {
    const e = live.get(el);
    if (!e || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (Math.abs(r.left - e.l) > 0.01 || Math.abs(r.top - e.t) > 0.01 || Math.abs(r.width - e.rw) > 0.01 || Math.abs(r.height - e.rh) > 0.01) return false;
    pg.setTransform(1, 0, 0, 1, 0, 0); pg.globalAlpha = 1;
    pg.drawImage(e.ul, e.x, e.y);
    pg.setTransform(dpr, 0, 0, dpr, 0, 0); pg.globalAlpha = e.alpha;
    withClip(e.clip, () => { try { pg.drawImage(el, e.l, e.t, e.rw, e.rh); } catch (err) {} });
    pg.globalAlpha = 1;
    return true;
  }

  // PowerGlitch slices use clip-path: inset(top right bottom left)
  function insetClip(v, r) {
    const m = /inset\(([^)]*)\)/.exec(v);
    if (!m) return null;
    const p = m[1].trim().split(/\s+/).map((s, i) => (s.endsWith("%") ? (parseFloat(s) / 100) * (i % 2 ? r.width : r.height) : parseFloat(s) || 0));
    const [t, ri = t, b = t, l = ri] = p;
    return [r.left + l, r.top + t, r.right - ri, r.bottom - b];
  }

  // bright parts only (x2.2 - 1.1, the same threshold as the SVG bloom), then
  // a 1px blur at quarter size = the SVG bloom's 4px blur
  // region: only redraw what overlaps this box (a canvas like the scope that changed)
  let region = null;
  function rasterNow(box) {
    const t = performance.now();
    pg.setTransform(dpr, 0, 0, dpr, 0, 0);
    pg.globalAlpha = 1;
    region = box || null;
    if (!region) live.forEach((e, el) => { if (!el.isConnected) live.delete(el); });
    if (region) { pg.save(); pg.beginPath(); pg.rect(region[0], region[1], region[2] - region[0], region[3] - region[1]); pg.clip(); }
    // the CRT's own background (a radial gradient that 2D canvas draws itself)
    const g = pg.createRadialGradient(W * 0.5, H * 0.45, 0, W * 0.5, H * 0.45, Math.hypot(W, H) * 0.5);
    g.addColorStop(0, "#110f16"); g.addColorStop(0.55, "#060509"); g.addColorStop(1, "#010102");
    pg.fillStyle = g; pg.fillRect(0, 0, W, H);
    walk(root, null, 1);
    if (region) pg.restore();
    region = null;
    pg.globalAlpha = 1;
    finishRaster(box, t);
  }
  function finishRaster(box, t) {
    // the bloom is worked out on the GPU from the page texture; upload only what changed
    const bx = box ? [Math.max(0, Math.floor(box[0] * dpr)), Math.max(0, Math.floor(box[1] * dpr))] : null;
    if (bx) { bx.push(Math.min(page.width, Math.ceil(box[2] * dpr)) - bx[0], Math.min(page.height, Math.ceil(box[3] * dpr)) - bx[1]); }
    try { if (!bx || (bx[2] > 0 && bx[3] > 0)) backend.upload(page, bx); }
    catch (e) { console.warn("LoupyGPU: WebGPU upload failed, switching to WebGL2", e); fallbackToGL(); }
    stats.rasterMs = stats.rasterMs * 0.9 + (performance.now() - t) * 0.1;
    stats.rasters++;
  }

  /* ------------------------------------------------------------------
     2. Shaders (same maths in GLSL and WGSL)
     ------------------------------------------------------------------ */
  // uniform layout (44 floats; 37-41 = bloom strength, chroma bleed, halation, grille, classic):
  //  0 res.xy (css px)  2 dpr  3 time
  //  4 frame.xywh
  //  8 curve  9 bloom 10 hbloom 11 chroma
  // 12 static 13 scan 14 flare 15 flicker
  // 16 vignette 17 glitchAmt 18 glitchSeed 19 tear on
  // 20 glitch.xywh
  // 24 flare.xy  26 tear envelope  27 cursor on (blink already applied)
  // 28 cursor.xywh (flat page px)
  // 32 skull.xywh (flat page px)
  // 36 skull alpha
  // Matches the CSS/SVG version: bloom = threshold (x2.2 - 1.1), blur 4px,
  // screen x0.8; horizontal bloom = same threshold, blur 60px wide, screen x0.9.
  // Screen tearing follows the user's "WebGPU UI signal glitch" kit.
  const GLSL_FS = `#version 300 es
precision highp float;
uniform sampler2D uPage, uGlow, uSkull, uSt1, uSt2, uBloom;
uniform float u[44];
out vec4 o;
const vec3 ACCENT = vec3(0.886, 0.282, 0.239);
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// nearest texel, like the SVG displacement: keeps the text as crisp as the CSS version
vec3 pageAt(vec2 p) { vec2 px = vec2(u[0], u[1]) * u[2]; return texture(uPage, (floor(p * u[2]) + 0.5) / px).rgb; }
vec3 bloomAt(vec2 p) { return texture(uBloom, p / vec2(u[0], u[1])).rgb; }
vec3 hglowAt(vec2 p) { return texture(uGlow, p / vec2(u[0], u[1])).rgb; } // pre-blurred 60px wide on the GPU
vec3 screenB(vec3 a, vec3 b) { return 1.0 - (1.0 - a) * (1.0 - clamp(b, 0.0, 1.0)); }
void main() {
  vec2 res = vec2(u[0], u[1]);
  float t = u[3];
  vec2 p = vec2(gl_FragCoord.x, res.y * u[2] - gl_FragCoord.y) / u[2];
  // --- screen tearing (bands shift sideways during short bursts) ---
  float env = u[26], tearX = 0.0, split = 0.0, drop = 1.0;
  if (u[19] > 0.5 && env > 0.002) {
    float fr = floor(t * 18.0), band = floor(p.y / 12.0);
    if (hash21(vec2(band, fr)) > 0.84) tearX = (hash21(vec2(band + 19.3, fr)) * 2.0 - 1.0) * 28.0 * env;
    float fine = hash21(vec2(floor(p.y / 2.0), fr + 71.0));
    if (fine > 0.965) tearX += (fine - 0.965) * 90.0 * env;
    float blk = hash21(vec2(floor(p.x / 48.0) + fr, floor(p.y / 12.0)));
    if (blk > 0.985) tearX += (blk * 2.0 - 1.0) * 28.0 * 0.65 * env;
    split = 1.8 * 0.9 * env;
    if (hash21(vec2(band + 311.0, fr)) < 0.018 * env && env > 0.15) drop = 0.22;
  }
  vec2 q = p + vec2(tearX, 0.0);
  vec2 s = q;
  if (u[8] > 0.5) {
    vec2 h = vec2(u[6], u[7]) * 0.5, c = vec2(u[4], u[5]) + h, n = (q - c) / h;
    s = q + n * ${CURVE.toFixed(4)} * dot(n, n) * h;
  }
  if (u[17] > 0.0 && s.x > u[20] && s.x < u[20] + u[22] && s.y > u[21] && s.y < u[21] + u[23]) {
    float band = floor((s.y - u[21]) / (4.0 + 10.0 * hash(vec2(u[18], 1.0))));
    if (hash(vec2(band, u[18])) > 0.55) s.x += (hash(vec2(band, u[18] + 3.0)) - 0.5) * u[17];
  }
  vec3 base = pageAt(s);
  if (split > 0.0) base = vec3(pageAt(s + vec2(split, 0.0)).r, base.g, pageAt(s - vec2(split, 0.0)).b);
  vec3 col = base;
  if (u[11] > 0.5) {
    // the CSS text-shadow fringe: red 1px left, blue 1px right, under the text
    float l = smoothstep(0.05, 0.6, dot(pageAt(s + vec2(1.0, 0.0)), vec3(0.333))), r = smoothstep(0.05, 0.6, dot(pageAt(s - vec2(1.0, 0.0)), vec3(0.333)));
    vec3 f = mix(col, vec3(1.0, 0.157, 0.275), 0.28 * l);
    f = mix(f, vec3(0.157, 0.588, 1.0), 0.28 * r);
    col = mix(f, base, clamp(dot(base, vec3(0.333)) * 1.5, 0.0, 1.0));
  }
  if (u[36] > 0.0 && s.x > u[32] && s.x < u[32] + u[34] && s.y > u[33] && s.y < u[33] + u[35]) {
    vec4 k = texture(uSkull, (s - vec2(u[32], u[33])) / vec2(u[34], u[35]));
    col = screenB(col, k.rgb * k.a * u[36]); // the 2D canvas is not premultiplied
  }
  if (u[27] > 0.0) {
    vec2 d = max(max(vec2(u[28], u[29]) - s, s - vec2(u[28] + u[30], u[29] + u[31])), 0.0);
    float dist = length(d);
    if (dist <= 0.0) col = screenB(col, ACCENT);
    else if (dist < 8.0) { float k = 1.0 - dist / 8.0; col = screenB(col, ACCENT * 0.7 * k * k); }
  }
  if (u[9] > 0.5) {
    // AnalogBloom composite (VCR + LED): glow through an RGB subpixel grille,
    // warm halation and a horizontal chroma bleed
    vec3 glow = bloomAt(s);
    if (u[41] > 0.5) col = screenB(col, glow * u[37]); else {
    vec3 grille = vec3(0.72); grille[int(mod(floor(p.x * u[2]), 3.0))] = 1.0;
    vec3 chroma = (vec3(pageAt(s - vec2(u[38], 0.0)).r, base.g, pageAt(s + vec2(u[38], 0.0)).b) - base) * 0.35;
    col = col + glow * mix(vec3(1.0), grille, u[40]) * u[37] + glow * vec3(1.0, 0.72, 0.48) * u[39] + chroma;
    }
  }
  if (u[10] > 0.5) {
    col = screenB(col, hglowAt(s) * 0.85);
  }
  col *= drop;
  if (u[12] > 0.5) {
    vec4 a = texture(uSt1, (p + vec2(0.0, 8.0 - floor(mod(t, 2.0) * 2.0))) / 128.0);
    vec4 b = texture(uSt2, (p + vec2(0.0, 8.0 - floor(mod(t, 0.8) * 5.0))) / 256.0);
    col = mix(col, a.rgb, a.a * 0.22);
    col = mix(col, b.rgb, b.a * 0.22);
  }
  if (u[13] > 0.5) {
    float m = mod(p.y - mod(t / 9.0 * 300.0, 300.0), 3.0);
    col *= 1.0 - 0.28 * clamp(m - 2.0, 0.0, 1.0);
    float bh = res.y * 0.18, by = (-1.1 + 7.2 * fract(t / 7.5)) * bh, k = (p.y - by) / bh;
    if (k > 0.0 && k < 1.0) col = mix(col, vec3(1.0), 0.035 * (1.0 - abs(k * 2.0 - 1.0)));
  }
  if (u[16] > 0.5) {
    float g = 0.03 * max(0.0, 1.0 - length((p - res * vec2(0.58, 0.52)) / (res * vec2(0.45, 0.4))) / 0.7);
    col = mix(col, vec3(1.0), g);
    float e = length((p - res * 0.5) / (res * 0.70711));
    col *= 1.0 - 0.3 * clamp((e - 0.7) / 0.3, 0.0, 1.0);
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
  if (u[15] > 0.5) {
    float ph = fract(t / 4.0) * 100.0;
    float k = max(0.07 * max(0.0, 1.0 - abs(ph - 42.0)), 0.03 * max(0.0, 1.0 - abs(ph - 77.5) * 2.0));
    col *= 1.0 - k;
  }
  o = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

  // AnalogBloom passes (the user's design): soft-knee bright pass, then a
  // 9-tap Gaussian across and down, at half size. They only run when the
  // page texture changes, not every frame.
  const BLOOM_GLSL = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec4 uP; // size.xy of the target, threshold, knee
uniform int uMode;
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy / uP.xy;
  vec2 tx = 1.0 / vec2(textureSize(uSrc, 0));
  if (uMode == 0 && uP.w < 0.0) { o = vec4(clamp(texture(uSrc, uv).rgb * 2.2 - 1.1, 0.0, 1.0), 1.0); return; } // classic: same threshold as the SVG bloom
  if (uMode == 4) { // shrink 8x sideways (exact 8-texel average with 4 linear taps)
    vec3 r = vec3(0.0);
    for (int i = 0; i < 4; i++) r += texture(uSrc, uv + vec2((float(i) * 2.0 - 3.0) * tx.x, 0.0)).rgb;
    o = vec4(r * 0.25, 1.0); return;
  }
  if (uMode == 0) {
    vec3 c = texture(uSrc, uv).rgb;
    float b = max(c.r, max(c.g, c.b)), k = max(uP.w, 0.0001);
    float soft = clamp(b - uP.z + k, 0.0, 2.0 * k);
    float contrib = max(b - uP.z, 0.0) + soft * soft / (4.0 * k);
    o = vec4(c * contrib / max(b, 0.0001), 1.0);
    return;
  }
  float sp = uP.w < 0.0 ? 1.6 : 1.0; // classic: as wide as the SVG bloom's 4px blur
  vec2 d = uMode == 1 ? vec2(tx.x * sp, 0.0) : uMode == 3 ? vec2(tx.x * 2.65, 0.0) : vec2(0.0, tx.y * sp); // 3: the 60px-wide horizontal bloom
  vec3 r = texture(uSrc, uv).rgb * 0.227027;
  r += (texture(uSrc, uv + d * 1.384615).rgb + texture(uSrc, uv - d * 1.384615).rgb) * 0.316216;
  r += (texture(uSrc, uv + d * 3.230769).rgb + texture(uSrc, uv - d * 3.230769).rgb) * 0.070270;
  o = vec4(r, 1.0);
}`;

  const BLOOM_WGSL = `
struct P { v: vec4f };
@group(0) @binding(0) var<uniform> params: P;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var src: texture_2d<f32>;
struct VO { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> VO {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  var o: VO; o.pos = vec4f(p, 0.0, 1.0); o.uv = vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); return o;
}
fn S(uv: vec2f) -> vec3f { return textureSample(src, samp, uv).rgb; }
@fragment fn extract_fs(i: VO) -> @location(0) vec4f {
  let c = S(i.uv);
  if (params.v.w < 0.0) { return vec4f(clamp(c * 2.2 - 1.1, vec3f(0.0), vec3f(1.0)), 1.0); } // classic: same threshold as the SVG bloom
  let b = max(c.r, max(c.g, c.b)); let k = max(params.v.w, 0.0001);
  let soft = clamp(b - params.v.z + k, 0.0, 2.0 * k);
  let contrib = max(b - params.v.z, 0.0) + soft * soft / (4.0 * k);
  return vec4f(c * contrib / max(b, 0.0001), 1.0);
}
fn blur(uv: vec2f, d: vec2f) -> vec4f {
  _ = params.v; // keeps binding 0 in the auto layout, so every pass shares one bind group shape
  var r = S(uv) * 0.227027;
  r += (S(uv + d * 1.384615) + S(uv - d * 1.384615)) * 0.316216;
  r += (S(uv + d * 3.230769) + S(uv - d * 3.230769)) * 0.070270;
  return vec4f(r, 1.0);
}
fn spread() -> f32 { return select(1.0, 1.6, params.v.w < 0.0); } // classic: as wide as the SVG bloom's 4px blur
@fragment fn blur_h_fs(i: VO) -> @location(0) vec4f { return blur(i.uv, vec2f(spread() / f32(textureDimensions(src).x), 0.0)); }
@fragment fn blur_v_fs(i: VO) -> @location(0) vec4f { return blur(i.uv, vec2f(0.0, spread() / f32(textureDimensions(src).y))); }
@fragment fn hblur_fs(i: VO) -> @location(0) vec4f { return blur(i.uv, vec2f(2.65 / f32(textureDimensions(src).x), 0.0)); }
@fragment fn hdown_fs(i: VO) -> @location(0) vec4f {
  _ = params.v;
  let tx = 1.0 / f32(textureDimensions(src).x);
  var r = vec3f(0.0);
  for (var k = 0; k < 4; k++) { r += S(i.uv + vec2f((f32(k) * 2.0 - 3.0) * tx, 0.0)); }
  return vec4f(r * 0.25, 1.0);
}`;

  const GLSL_VS = `#version 300 es
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

  const WGSL = `
struct U { v: array<vec4f, 11> };
@group(0) @binding(0) var<uniform> uu: U;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var tPage: texture_2d<f32>;
@group(0) @binding(3) var tGlow: texture_2d<f32>;
@group(0) @binding(4) var tSkull: texture_2d<f32>;
@group(0) @binding(5) var sampRep: sampler;
@group(0) @binding(6) var tSt1: texture_2d<f32>;
@group(0) @binding(7) var tSt2: texture_2d<f32>;
@group(0) @binding(8) var tBloom: texture_2d<f32>;
const ACCENT = vec3f(0.886, 0.282, 0.239);
fn u(i: u32) -> f32 { return uu.v[i / 4u][i % 4u]; }
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(12.9898, 78.233))) * 43758.5453); }
fn hash21(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn pageAt(p: vec2f) -> vec3f { let px = vec2f(u(0u), u(1u)) * u(2u); return textureSampleLevel(tPage, samp, (floor(p * u(2u)) + 0.5) / px, 0.0).rgb; }
fn bloomAt(p: vec2f) -> vec3f { return textureSampleLevel(tBloom, samp, p / vec2f(u(0u), u(1u)), 0.0).rgb; }
fn hglowAt(p: vec2f) -> vec3f { return textureSampleLevel(tGlow, samp, p / vec2f(u(0u), u(1u)), 0.0).rgb; }
fn screenB(a: vec3f, b: vec3f) -> vec3f { return 1.0 - (1.0 - a) * (1.0 - clamp(b, vec3f(0.0), vec3f(1.0))); }
fn fmod(a: f32, b: f32) -> f32 { return a - b * floor(a / b); }
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let res = vec2f(u(0u), u(1u));
  let t = u(3u);
  let p = fc.xy / u(2u);
  let env = u(26u);
  var tearX = 0.0; var split = 0.0; var drop = 1.0;
  if (u(19u) > 0.5 && env > 0.002) {
    let fr = floor(t * 18.0); let band = floor(p.y / 12.0);
    if (hash21(vec2f(band, fr)) > 0.84) { tearX = (hash21(vec2f(band + 19.3, fr)) * 2.0 - 1.0) * 28.0 * env; }
    let fine = hash21(vec2f(floor(p.y / 2.0), fr + 71.0));
    if (fine > 0.965) { tearX += (fine - 0.965) * 90.0 * env; }
    let blk = hash21(vec2f(floor(p.x / 48.0) + fr, floor(p.y / 12.0)));
    if (blk > 0.985) { tearX += (blk * 2.0 - 1.0) * 28.0 * 0.65 * env; }
    split = 1.8 * 0.9 * env;
    if (hash21(vec2f(band + 311.0, fr)) < 0.018 * env && env > 0.15) { drop = 0.22; }
  }
  let q = p + vec2f(tearX, 0.0);
  var s = q;
  if (u(8u) > 0.5) {
    let h = vec2f(u(6u), u(7u)) * 0.5; let c = vec2f(u(4u), u(5u)) + h; let n = (q - c) / h;
    s = q + n * ${CURVE.toFixed(4)} * dot(n, n) * h;
  }
  if (u(17u) > 0.0 && s.x > u(20u) && s.x < u(20u) + u(22u) && s.y > u(21u) && s.y < u(21u) + u(23u)) {
    let band = floor((s.y - u(21u)) / (4.0 + 10.0 * hash(vec2f(u(18u), 1.0))));
    if (hash(vec2f(band, u(18u))) > 0.55) { s.x += (hash(vec2f(band, u(18u) + 3.0)) - 0.5) * u(17u); }
  }
  var base = pageAt(s);
  if (split > 0.0) { base = vec3f(pageAt(s + vec2f(split, 0.0)).r, base.g, pageAt(s - vec2f(split, 0.0)).b); }
  var col = base;
  if (u(11u) > 0.5) {
    let l = smoothstep(0.05, 0.6, dot(pageAt(s + vec2f(1.0, 0.0)), vec3f(0.333))); let r = smoothstep(0.05, 0.6, dot(pageAt(s - vec2f(1.0, 0.0)), vec3f(0.333)));
    var f = mix(col, vec3f(1.0, 0.157, 0.275), 0.28 * l);
    f = mix(f, vec3f(0.157, 0.588, 1.0), 0.28 * r);
    col = mix(f, base, clamp(dot(base, vec3f(0.333)) * 1.5, 0.0, 1.0));
  }
  let sk4 = textureSampleLevel(tSkull, samp, (s - vec2f(u(32u), u(33u))) / max(vec2f(u(34u), u(35u)), vec2f(1.0)), 0.0);
  let sk = sk4.rgb * sk4.a; // the 2D canvas is not premultiplied
  if (u(36u) > 0.0 && s.x > u(32u) && s.x < u(32u) + u(34u) && s.y > u(33u) && s.y < u(33u) + u(35u)) {
    col = screenB(col, sk * u(36u));
  }
  if (u(27u) > 0.0) {
    let d = max(max(vec2f(u(28u), u(29u)) - s, s - vec2f(u(28u) + u(30u), u(29u) + u(31u))), vec2f(0.0));
    let dist = length(d);
    if (dist <= 0.0) { col = screenB(col, ACCENT); }
    else if (dist < 8.0) { let k = 1.0 - dist / 8.0; col = screenB(col, ACCENT * 0.7 * k * k); }
  }
  if (u(9u) > 0.5) {
    let glow = bloomAt(s);
    if (u(41u) > 0.5) { col = screenB(col, glow * u(37u)); } else {
    let ch = u32(fmod(floor(p.x * u(2u)), 3.0));
    var grille = vec3f(0.72, 0.72, 1.0);
    if (ch == 0u) { grille = vec3f(1.0, 0.72, 0.72); } else if (ch == 1u) { grille = vec3f(0.72, 1.0, 0.72); }
    let chroma = (vec3f(pageAt(s - vec2f(u(38u), 0.0)).r, base.g, pageAt(s + vec2f(u(38u), 0.0)).b) - base) * 0.35;
    col = col + glow * mix(vec3f(1.0), grille, u(40u)) * u(37u) + glow * vec3f(1.0, 0.72, 0.48) * u(39u) + chroma;
    }
  }
  if (u(10u) > 0.5) {
    col = screenB(col, hglowAt(s) * 0.85);
  }
  col *= drop;
  let a = textureSampleLevel(tSt1, sampRep, (p + vec2f(0.0, 8.0 - floor(fmod(t, 2.0) * 2.0))) / 128.0, 0.0);
  let b = textureSampleLevel(tSt2, sampRep, (p + vec2f(0.0, 8.0 - floor(fmod(t, 0.8) * 5.0))) / 256.0, 0.0);
  if (u(12u) > 0.5) {
    col = mix(col, a.rgb, a.a * 0.22);
    col = mix(col, b.rgb, b.a * 0.22);
  }
  if (u(13u) > 0.5) {
    let m = fmod(p.y - fmod(t / 9.0 * 300.0, 300.0), 3.0);
    col *= 1.0 - 0.28 * clamp(m - 2.0, 0.0, 1.0);
    let bh = res.y * 0.18; let by = (-1.1 + 7.2 * fract(t / 7.5)) * bh; let k = (p.y - by) / bh;
    if (k > 0.0 && k < 1.0) { col = mix(col, vec3f(1.0), 0.035 * (1.0 - abs(k * 2.0 - 1.0))); }
  }
  if (u(16u) > 0.5) {
    let g = 0.03 * max(0.0, 1.0 - length((p - res * vec2f(0.58, 0.52)) / (res * vec2f(0.45, 0.4))) / 0.7);
    col = mix(col, vec3f(1.0), g);
    let e = length((p - res * 0.5) / (res * 0.70711));
    col *= 1.0 - 0.3 * clamp((e - 0.7) / 0.3, 0.0, 1.0);
  }
  if (u(14u) > 0.5) {
    let d = p - vec2f(u(24u), u(25u));
    let L = length(res); let r = length(d) / L;
    var a2 = 0.0;
    if (r < 0.09) { a2 = mix(0.035, 0.01, r / 0.09); } else if (r < 0.2) { a2 = mix(0.01, 0.0, (r - 0.09) / 0.11); }
    let e1 = length(d / vec2f(0.7 * res.x, 0.03 * res.y)); let e2 = length(d / vec2f(0.35 * res.x, 0.01 * res.y));
    let ph = fract(t / 5.0);
    var pulse = 0.95 + (ph - 0.52) * 0.104;
    if (ph < 0.5) { pulse = 1.0 - 0.5 * ph; } else if (ph < 0.52) { pulse = 0.75 + (ph - 0.5) * 10.0; }
    let f = vec3f(a2 + 0.04 * max(0.0, 1.0 - e1 / 0.7)) + vec3f(1.0, 0.94, 0.94) * 0.06 * max(0.0, 1.0 - e2 / 0.7);
    col = screenB(col, f * pulse);
  }
  if (u(15u) > 0.5) {
    let ph = fract(t / 4.0) * 100.0;
    let k = max(0.07 * max(0.0, 1.0 - abs(ph - 42.0)), 0.03 * max(0.0, 1.0 - abs(ph - 77.5) * 2.0));
    col *= 1.0 - k;
  }
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), 1.0);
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
    const ubuf = device.createBuffer({ size: 44 * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    // AnalogBloom passes
    const bmod = device.createShaderModule({ code: BLOOM_WGSL });
    const bpipe = {};
    for (const e of ["extract_fs", "blur_h_fs", "blur_v_fs", "hdown_fs", "hblur_fs"]) bpipe[e] = device.createRenderPipeline({ layout: "auto", vertex: { module: bmod, entryPoint: "vs" }, fragment: { module: bmod, entryPoint: e, targets: [{ format: "rgba8unorm" }] }, primitive: { topology: "triangle-list" } });
    const bbuf = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    let bA = null, bB = null, bC = null, bD = null;
    const samp = device.createSampler({ magFilter: "linear", minFilter: "linear", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" });
    const sampRep = device.createSampler({ magFilter: "nearest", minFilter: "nearest", addressModeU: "repeat", addressModeV: "repeat" });
    const tex = (w, h) => device.createTexture({ size: [Math.max(1, w), Math.max(1, h)], format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    let tp = tex(1, 1), tsk = tex(1, 1), ts1 = tex(1, 1), ts2 = tex(1, 1), bind = null;
    bA = tex(1, 1); bB = tex(1, 1); bC = tex(1, 1); bD = tex(1, 1);
    let needBloom = true;
    const bloomPasses = () => {
      device.queue.writeBuffer(bbuf, 0, new Float32Array([bA.width, bA.height, BLOOM.threshold, BLOOM.classic ? -1 : BLOOM.knee]));
      const enc = device.createCommandEncoder();
      const pass = (entry, src, dst) => {
        const bg = device.createBindGroup({ layout: bpipe[entry].getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: bbuf } }, { binding: 1, resource: samp }, { binding: 2, resource: src.createView() }] });
        const p = enc.beginRenderPass({ colorAttachments: [{ view: dst.createView(), loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
        p.setPipeline(bpipe[entry]); p.setBindGroup(0, bg); p.draw(3); p.end();
      };
      // bright parts -> A; A shrunk 8x sideways -> C, blurred wide -> D (horizontal bloom);
      // A blurred across and down (bloom)
      pass("extract_fs", tp, bA); pass("hdown_fs", bA, bC); pass("hblur_fs", bC, bD);
      pass("blur_h_fs", bA, bB); pass("blur_v_fs", bB, bA);
      device.queue.submit([enc.finish()]);
    };
    const rebind = () => {
      bind = device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: ubuf } }, { binding: 1, resource: samp },
        { binding: 2, resource: tp.createView() }, { binding: 3, resource: bD.createView() }, { binding: 4, resource: tsk.createView() },
        { binding: 5, resource: sampRep }, { binding: 6, resource: ts1.createView() }, { binding: 7, resource: ts2.createView() }, { binding: 8, resource: bA.createView() }] });
    };
    const copy = (src, t) => device.queue.copyExternalImageToTexture({ source: src }, { texture: t }, [src.width || src.naturalWidth, src.height || src.naturalHeight]);
    const data = new Float32Array(44);
    return {
      kind: "WebGPU",
      adapter, device, // keep references so the GPU instance is never collected
      get lost() { return lost; },
      resize(pw, ph) {
        [tp, bA, bB, bC, bD].forEach((t) => t.destroy());
        tp = tex(pw, ph); bA = tex(pw >> 1, ph >> 1); bB = tex(pw >> 1, ph >> 1);
        bC = tex(Math.max(1, pw >> 4), ph >> 1); bD = tex(Math.max(1, pw >> 4), ph >> 1);
        rebind();
      },
      // box (device px): copy only the part of the page that changed
      upload(a, box) {
        if (box) device.queue.copyExternalImageToTexture({ source: a, origin: [box[0], box[1]] }, { texture: tp, origin: [box[0], box[1]] }, [box[2], box[3]]);
        else copy(a, tp);
        needBloom = true;
      },
      skull(c) {
        if (tsk.width !== c.width || tsk.height !== c.height) { tsk.destroy(); tsk = tex(c.width, c.height); rebind(); }
        copy(c, tsk);
      },
      statics(a, b) { ts1.destroy(); ts2.destroy(); ts1 = tex(a.naturalWidth, a.naturalHeight); ts2 = tex(b.naturalWidth, b.naturalHeight); copy(a, ts1); copy(b, ts2); rebind(); },
      draw(u) {
        if (!bind) rebind();
        if (needBloom) { needBloom = false; bloomPasses(); }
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
    const mk = (unit, name, repeat) => {
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
      const f = repeat ? gl.NEAREST : gl.LINEAR, w = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, w);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      gl.uniform1i(gl.getUniformLocation(prog, name), unit);
      return t;
    };
    const T = [mk(0, "uPage"), mk(1, "uGlow"), mk(2, "uSkull"), mk(3, "uSt1", true), mk(4, "uSt2", true), mk(5, "uBloom"), mk(6, "uBloom"), mk(7, "uBloom"), mk(8, "uGlow")];
    // AnalogBloom passes render into two half-size textures (T[5] ends up with the result)
    const bprog = gl.createProgram();
    gl.attachShader(bprog, sh(gl.VERTEX_SHADER, GLSL_VS));
    gl.attachShader(bprog, sh(gl.FRAGMENT_SHADER, BLOOM_GLSL));
    gl.linkProgram(bprog);
    if (!gl.getProgramParameter(bprog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(bprog));
    const bl = { src: gl.getUniformLocation(bprog, "uSrc"), p: gl.getUniformLocation(bprog, "uP"), mode: gl.getUniformLocation(bprog, "uMode") };
    const fbA = gl.createFramebuffer(), fbB = gl.createFramebuffer(), fbC = gl.createFramebuffer(), fbD = gl.createFramebuffer();
    let bw = 1, bh = 1, cw = 1;
    const sizeBloom = (w, h) => {
      bw = Math.max(1, w >> 1); bh = Math.max(1, h >> 1); cw = Math.max(1, w >> 4);
      [[5, fbA, bw], [6, fbB, bw], [7, fbC, cw], [8, fbD, cw]].forEach(([u, fb, ww]) => {
        gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, T[u]);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ww, bh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T[u], 0);
      });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    };
    let needBloom = true;
    const bloomPasses = () => {
      gl.useProgram(bprog);
      // bright parts -> A; A shrunk 8x sideways -> C, blurred wide -> D; A blurred across and down
      [[0, 0, fbA, bw], [4, 5, fbC, cw], [3, 7, fbD, cw], [1, 5, fbB, bw], [2, 6, fbA, bw]].forEach(([mode, srcUnit, fb, ww]) => {
        gl.viewport(0, 0, ww, bh);
        gl.uniform4f(bl.p, ww, bh, BLOOM.threshold, BLOOM.classic ? -1 : BLOOM.knee);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.uniform1i(bl.src, srcUnit); gl.uniform1i(bl.mode, mode);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.useProgram(prog);
    };
    const put = (unit, src) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, T[unit]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); };
    gl.useProgram(prog);
    gl.uniform1i(gl.getUniformLocation(prog, "uBloom"), 5);
    gl.uniform1i(gl.getUniformLocation(prog, "uGlow"), 8);
    const loc = gl.getUniformLocation(prog, "u");
    gl.bindVertexArray(gl.createVertexArray());
    return {
      kind: "WebGL2",
      resize(pw, ph) { gl.viewport(0, 0, cv.width, cv.height); sizeBloom(pw, ph); },
      upload(a, box) {
        if (box) {
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T[0]);
          gl.pixelStorei(gl.UNPACK_ROW_LENGTH, a.width); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, box[0]); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, box[1]);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, box[0], box[1], box[2], box[3], gl.RGBA, gl.UNSIGNED_BYTE, a);
          gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
        } else put(0, a);
        needBloom = true;
      },
      skull(c) { put(2, c); },
      statics(a, b) { put(3, a); put(4, b); },
      draw(u) { if (needBloom) { needBloom = false; bloomPasses(); } gl.viewport(0, 0, cv.width, cv.height); gl.uniform1fv(loc, u); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    };
  }

  /* ------------------------------------------------------------------
     4. Loop
     ------------------------------------------------------------------ */
  const U = new Float32Array(44);
  // AnalogBloom settings (the user's suggested defaults)
  // classic = the earlier look the user preferred (SVG threshold, 4px blur, screen x0.75);
  // set classic: false for the AnalogBloom VCR/LED composite with its own defaults
  const BLOOM = { classic: true, threshold: 0.65, knee: 0.25, strength: 0.8, chromaBleed: 1.5, halation: 0.2, grille: 0.08 };
  let frameEl = null, skullEl = null, lastDraw = 0;
  const FRAME_MS = 1000 / 30; // the GPU view is capped at 30 fps
  let lastPresent = 0;
  // big screens: cap the pixels the shader fills each frame (about 1440p);
  // 1080p and 1440p screens at 100% keep full sharpness
  const MAX_PIXELS = 2560 * 1440;
  const viewDpr = () => Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / Math.max(1, innerWidth * innerHeight)));
  const cursor = { x: 0, y: 0, w: 0, h: 0, on: false, blink: false };
  const statics = [new Image(), new Image()];

  // screen tearing bursts (from the "WebGPU UI signal glitch" kit): mostly
  // short and moderate, sometimes stronger, every few seconds
  const tear = { env: 0, target: 0, left: 0, wait: 2 + Math.random() * 5 };
  function tearStep(dt) {
    if (tear.target > 0) {
      tear.left -= dt;
      if (tear.left <= 0) { tear.target = 0; tear.wait = 2.5 + Math.random() * 8; }
    } else if ((tear.wait -= dt) <= 0) {
      tear.target = Math.random() < 0.12 ? 0.95 : 0.42 + Math.random() * 0.18;
      tear.left = 0.1 + Math.random() * 0.32;
    }
    const k = tear.target > tear.env ? 15 : 6;
    tear.env += (tear.target - tear.env) * (1 - Math.exp(-k * dt));
    return tear.env;
  }

  function resize() {
    dpr = viewDpr();
    W = innerWidth; H = innerHeight;
    const pw = Math.round(W * dpr), ph = Math.round(H * dpr);
    canvas.width = pw; canvas.height = ph;
    page.width = pw; page.height = ph;
    fontCache.clear();
    backend.resize(pw, ph);
    dirty = true;
  }

  function frame(now) {
    raf = 0;
    if (!active) return;
    raf = requestAnimationFrame(frame);
    // keep a steady 30 fps cadence: a frame that comes a little late must not
    // push every next frame back (on a 60 Hz screen that drops to 20 fps)
    const since = now - lastDraw;
    if (since < FRAME_MS - 4) return;
    const dt = Math.min(since / 1000, 0.1);
    if (lastDraw) stats.fps = stats.fps * 0.9 + (1000 / Math.max(1, now - lastPresent)) * 0.1;
    lastPresent = now;
    lastDraw = since < FRAME_MS * 2 ? lastDraw + FRAME_MS * Math.floor(since / FRAME_MS + 0.15) : now;
    stats.frames++;
    if (backend.lost) fallbackToGL();
    if (!active) return;
    if (canvas.width !== Math.round(innerWidth * viewDpr()) || canvas.height !== Math.round(innerHeight * viewDpr())) resize();
    // page changes are drawn at most ~30 times a second; a slow tick catches CSS blinks
    // blinking carets and placeholders: repaint just their boxes a few times a second
    if (now - lastBlink > 250) { lastBlink = now; root.querySelectorAll("input, .typing").forEach((n) => regions.add(n.closest(".cell") || n)); }
    if (dirty && now - lastRaster > 32) { dirty = false; regions.clear(); lastRaster = now; rasterNow(); }
    else if (regions.size && now - lastRegion > 32) {
      lastRegion = now;
      // live canvases first, each on its own (cheap); everything else in one box
      let box = null;
      const nodes = [];
      regions.forEach((n) => {
        if (!n.isConnected) return;
        const r = n.getBoundingClientRect();
        const tc = performance.now();
        if (n.tagName === "CANVAS" && live.has(n) && fastCanvas(n)) { stats.fast++; finishRaster([r.left, r.top, r.right, r.bottom], tc); return; }
        nodes.push(n);
        box = box ? [Math.min(box[0], r.left), Math.min(box[1], r.top), Math.max(box[2], r.right), Math.max(box[3], r.bottom)] : [r.left, r.top, r.right, r.bottom];
      });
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
    U[19] = fx.tear ? 1 : 0; U[26] = fx.tear ? tearStep(dt) : 0;
    U[27] = cursor.on && !(cursor.blink && (now % 600) >= 300) ? 1 : 0;
    U[28] = cursor.x; U[29] = cursor.y; U[30] = cursor.w; U[31] = cursor.h;
    // the loading skull: its little 2D canvas becomes a texture while it flashes
    const sa = skullEl && fx.skull ? parseFloat(skullEl.style.opacity) || 0 : 0;
    U[36] = 0;
    U[37] = BLOOM.classic ? BLOOM.strength : 0.8; U[38] = BLOOM.chromaBleed; U[39] = BLOOM.halation; U[40] = BLOOM.grille; U[41] = BLOOM.classic ? 1 : 0;
    if (sa > 0 && skullEl.width > 1) {
      const sr = skullEl.getBoundingClientRect();
      try { backend.skull(skullEl); U[32] = sr.left; U[33] = sr.top; U[34] = sr.width; U[35] = sr.height; U[36] = sa; } catch (e) {}
    }
    backend.draw(U);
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
    if (statics[0].naturalWidth && statics[1].naturalWidth) backend.statics(statics[0], statics[1]);
    if (active) { canvas.style.display = "block"; resize(); }
  }

  window.LoupyGPU = {
    ok: false,
    kind: "",
    stats,
    // set up the canvas and pick WebGPU or WebGL2; resolves to true when ready
    async init(opts) {
      canvas = opts.canvas; root = opts.root; frameEl = opts.frame; skullEl = opts.skull || null;
      skip = new Set(opts.skip || []);
      page = document.createElement("canvas"); pg = page.getContext("2d", { alpha: false });
      const want = new URLSearchParams(location.search).get("gpu"); // ?gpu=webgl to force the fallback
      try { if (want !== "webgl") backend = await webgpu(canvas); } catch (e) { backend = null; }
      if (!backend) {
        // a canvas that tried WebGPU cannot switch to WebGL: use a fresh one
        if (canvas.getContext && want !== "webgl") { const c = canvas.cloneNode(); canvas.replaceWith(c); canvas = c; }
        try { backend = webgl2(canvas); } catch (e) { console.warn("LoupyGPU:", e); backend = null; }
      }
      if (!backend) return false;
      this.ok = true; this.kind = backend.kind;
      // the same static textures the CSS overlay uses
      await Promise.all(statics.map((im, i) => { im.src = (opts.statics || [])[i] || ""; return im.decode().catch(() => {}); }));
      if (statics[0].naturalWidth && statics[1].naturalWidth) backend.statics(statics[0], statics[1]);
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
    // the red grid cursor, in flat page coordinates (the shader bends it with the page)
    // force a tearing burst now (boot, page changes)
    burst(strong) { tear.target = strong ? 0.95 : 0.5; tear.left = 0.15 + Math.random() * 0.2; },
    cursor(x, y, w, h, on, blink) { Object.assign(cursor, { x, y, w, h, on, blink }); },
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
    shaders: { WGSL, GLSL_FS, GLSL_VS, BLOOM_WGSL, BLOOM_GLSL } // for tests
  };
})();
