/* =====================================================================
   LoupyOS — wireframe skull shown while a page loads
   An original low-poly skull built from a few rings of points (no
   external model, no library), spun and drawn as red lines on a canvas.
   API: LoupySkull.flash(ms), LoupySkull.attach(canvas)
   ===================================================================== */
(function () {
  "use strict";
  const V = [], E = [];
  const add = (x, y, z) => (V.push([x, y, z]), V.length - 1);
  const edge = (a, b) => E.push([a, b]);
  const loop = (ids) => ids.forEach((id, i) => edge(id, ids[(i + 1) % ids.length]));
  const line = (ids) => ids.slice(1).forEach((id, i) => edge(ids[i], id));

  // cranium: rings from the crown down to the brow / ear line
  const LON = 14, rings = [];
  const lats = [80, 60, 38, 16, -4];
  lats.forEach((lat) => {
    const r = Math.cos((lat * Math.PI) / 180), y = Math.sin((lat * Math.PI) / 180) * 1.05 + 0.15;
    const ring = [];
    for (let i = 0; i < LON; i++) {
      const a = (i / LON) * Math.PI * 2;
      let x = Math.sin(a) * r * 0.86, z = Math.cos(a) * r * 1.08;
      if (z < 0) z *= 1.08;              // fuller back of the head
      if (lat < 20 && z > 0.5) z *= 0.94; // flatter forehead
      ring.push(add(x, y, z));
    }
    loop(ring);
    rings.push(ring);
  });
  // lower back and sides of the skull (the front is left open for the face)
  let prev = rings[rings.length - 1];
  [-24, -42].forEach((lat, k) => {
    const r = Math.cos((lat * Math.PI) / 180) * (k ? 0.82 : 0.95), y = Math.sin((lat * Math.PI) / 180) * 1.05 + 0.15;
    const ring = [];
    for (let i = 0; i < LON; i++) {
      const a = (i / LON) * Math.PI * 2;
      if (Math.cos(a) > 0.3) { ring.push(null); continue; }
      ring.push(add(Math.sin(a) * r * 0.86, y, Math.cos(a) * r * 1.12));
    }
    for (let i = 0; i < LON; i++) {
      const a = ring[i], b = ring[(i + 1) % LON];
      if (a != null && b != null) edge(a, b);
      if (a != null && prev[i] != null) edge(a, prev[i]);
    }
    prev = ring;
  });
  const top = add(0, 1.2, 0);
  rings[0].forEach((id) => edge(top, id));
  for (let k = 1; k < rings.length; k++) rings[k].forEach((id, i) => edge(id, rings[k - 1][i]));

  // eye sockets
  const socket = (cx) => {
    const ids = [];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      ids.push(add(cx + Math.cos(a) * 0.27, 0.02 + Math.sin(a) * 0.24, 0.9 - Math.abs(Math.cos(a)) * 0.1));
    }
    loop(ids);
    const deep = add(cx, 0.01, 0.55);
    ids.forEach((id, i) => i % 2 === 0 && edge(id, deep));
    return ids;
  };
  const L = socket(-0.32), R = socket(0.32);
  edge(L[0], R[3]); // bridge between the eyes
  edge(L[3], rings[4][Math.round(LON * 0.93) % LON]);
  edge(R[0], rings[4][Math.round(LON * 0.07)]);

  // nose cavity
  const n1 = add(0, -0.18, 0.96), n2 = add(-0.12, -0.42, 0.95), n3 = add(0.12, -0.42, 0.95), n0 = add(0, -0.48, 0.93);
  loop([n1, n2, n0, n3]);

  // cheekbones + upper jaw with teeth
  const cheekL = add(-0.66, -0.26, 0.55), cheekR = add(0.66, -0.26, 0.55);
  edge(L[4], cheekL); edge(R[6], cheekR);
  edge(cheekL, rings[4][Math.round(LON * 0.78)]); edge(cheekR, rings[4][Math.round(LON * 0.22)]);
  const upper = [], lower = [], T = 9;
  for (let i = 0; i < T; i++) {
    const a = ((i / (T - 1)) - 0.5) * 2.1;
    upper.push(add(Math.sin(a) * 0.44, -0.58, 0.6 + Math.cos(a) * 0.3));
    lower.push(add(Math.sin(a) * 0.42, -0.74, 0.58 + Math.cos(a) * 0.29));
  }
  line(upper); line(lower);
  upper.forEach((id, i) => edge(id, lower[i]));               // teeth
  edge(cheekL, upper[0]); edge(cheekR, upper[T - 1]);
  edge(n2, upper[3]); edge(n3, upper[5]);

  // mandible
  const jaw = [];
  [[-0.6, -0.42, 0.15], [-0.55, -0.82, 0.32], [-0.32, -1.0, 0.62], [0, -1.06, 0.74], [0.32, -1.0, 0.62], [0.55, -0.82, 0.32], [0.6, -0.42, 0.15]]
    .forEach((p) => jaw.push(add(...p)));
  line(jaw);
  edge(jaw[1], lower[0]); edge(jaw[5], lower[T - 1]); edge(jaw[3], lower[4]);
  edge(jaw[0], rings[4][Math.round(LON * 0.72)]); edge(jaw[6], rings[4][Math.round(LON * 0.28)]);

  /* ---------------- rendering ---------------- */
  let cv = null, raf = 0, until = 0, t0 = 0;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  function draw(now) {
    if (!cv || !cv.isConnected) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const g = cv.getContext("2d");
    g.clearRect(0, 0, W, H);
    if (now > until) { cv.style.opacity = 0; raf = 0; return; }
    // hard on/off flashing with a little jitter
    const phase = Math.floor((now - t0) / 45);
    const on = reduce ? true : phase % 3 !== 2;
    cv.style.opacity = on ? 1 : 0.15;
    const t = (now - t0) / 1000;
    // starts facing the viewer, then turns
    const ry = t * 3, rx = -0.08 + Math.sin(t * 3) * 0.06;
    const cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx);
    const S = Math.min(W, H) * 0.36, ox = W / 2 + (Math.random() - 0.5) * 6 * dpr, oy = H / 2 + S * 0.05;
    const P = V.map(([x, y, z]) => {
      let X = x * cy + z * sy, Z = -x * sy + z * cy;
      let Y = y * cx - Z * sx; Z = y * sx + Z * cx;
      const f = 3.2 / (3.2 - Z);
      return [ox + X * S * f, oy - Y * S * f, Z];
    });
    g.lineWidth = 1.6 * dpr;
    g.shadowColor = "rgba(255,40,40,.9)";
    g.shadowBlur = 8 * dpr;
    E.forEach(([a, b]) => {
      const z = (P[a][2] + P[b][2]) / 2;           // depth cue: front lines brighter
      g.strokeStyle = `rgba(255,${40 + (z + 1) * 20 | 0},${40 + (z + 1) * 10 | 0},${(0.35 + (z + 1.2) * 0.3).toFixed(2)})`;
      g.beginPath(); g.moveTo(P[a][0], P[a][1]); g.lineTo(P[b][0], P[b][1]); g.stroke();
    });
    raf = requestAnimationFrame(draw);
  }

  window.LoupySkull = {
    attach(canvas) { cv = canvas; },
    flash(ms) {
      if (!cv) return;
      const now = performance.now();
      if (!raf) t0 = now;
      until = Math.max(until, now + ms);
      if (!raf) raf = requestAnimationFrame(draw);
    },
    stop() { until = 0; }
  };
})();
