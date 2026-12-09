// Fortivs-VBT as a wand: the laser (body +Z) points at the screen.
// Shared by spells.html and airmouse.html. Nothing touches the DOM at import,
// so tools/wand_selftest.mjs can load this file in Node.

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const wrap180 = a => ((a % 360) + 540) % 360 - 180;
const DEG = 180 / Math.PI;
const LS = typeof localStorage !== 'undefined' ? localStorage : null;

const SVC = '76627400-1fb5-459e-8fcc-c5c9c331914b';
const SAMPLE = '76627401-1fb5-459e-8fcc-c5c9c331914b';
const SENSORS = '76627409-1fb5-459e-8fcc-c5c9c331914b';   // v2.0: taps live here
const IMU = '76627403-1fb5-459e-8fcc-c5c9c331914b';       // v1.4: the gyro at 100 Hz while subscribed
const now = () => performance.now();
export const EMBED = typeof window !== 'undefined' && window.parent !== window;

// ---------- the 20-byte sample (firmware header: seq, ms, dist, linAccZ, qx qy qz, signal, status, flags, roi) ----------
export function decodeSample(dv) {
  const qx = dv.getInt16(10, true) / 32767, qy = dv.getInt16(12, true) / 32767, qz = dv.getInt16(14, true) / 32767;
  const flags = dv.getUint8(18), d = dv.getUint16(6, true);
  return {
    ms: dv.getUint32(2, true),
    q: [Math.sqrt(Math.max(0, 1 - qx * qx - qy * qy - qz * qz)), qx, qy, qz],
    dist: (flags & 0x04) && d !== 0xFFFF ? d : null
  };
}

// Where the laser points: body +Z in the world frame. Z is up (Mahony 6-DOF, no magnetometer, so yaw drifts slowly).
const qmul = (a, b) => [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
// q turned by the body rate w (deg/s) for dt seconds
function spun(q, [gx, gy, gz], dt) {
  const h = dt / DEG / 2, r = qmul(q, [1, gx * h, gy * h, gz * h]), n = Math.hypot(...r);
  return r.map(v => v / n);
}
export function laserAngles([w, x, y, z]) {
  const lx = 2 * (x * z + w * y), ly = 2 * (y * z - w * x), lz = 1 - 2 * (x * x + y * y);
  return { yaw: Math.atan2(ly, lx) * DEG, pitch: Math.asin(clamp(lz, -1, 1)) * DEG };
}

// Twist about the laser: the body-frame rate around Z from two quaternions, deg/s (+ = clockwise seen from behind)
export function rollRate([pw, px, py, pz], [qw, qx, qy, qz], dt) {
  const w = pw * qw + px * qx + py * qy + pz * qz;          // conj(p) * q
  const z = pw * qz - pz * qw - px * qy + py * qx;
  return 2 * (w < 0 ? -z : z) / dt * DEG;
}

// 1-euro filter: steady at rest, quick when moving (Casiez 2012)
class OneEuro {
  constructor(minCut = 1.2, beta = 0.03) { this.minCut = minCut; this.beta = beta; this.x = null; }
  f(x, dt) {
    if (this.x == null) { this.x = x; this.dx = 0; return x; }
    const a = c => 1 / (1 + 1 / (2 * Math.PI * c * dt));
    this.dx += a(1) * ((x - this.x) / dt - this.dx);
    return (this.x += a(this.minCut + this.beta * Math.abs(this.dx)) * (x - this.x));
  }
}

// ---------- the pointer: degrees from the centre, x right, y down ----------
// Absolute pointing like a laser pointer. Past a screen edge the centre is dragged along,
// so drift and a lost centre heal themselves; never while drawing or moving fast.
export class Wand {
  constructor(spanKey, spanDefault) {
    this.spanKey = spanKey;
    this.span = +(LS?.getItem(spanKey)) || spanDefault;   // degrees across the stage width
    this.flipX = LS?.getItem('vbt.wand.flipX') === '1';
    this.flipY = LS?.getItem('vbt.wand.flipY') === '1';
    this.aspect = 9 / 16;
    this.hold = false;            // drawing: keep the centre still
    this.listeners = [];
    this.recenter();
    this.dist = null; this.hz = 0; this.stamps = [];
    this.gyro = []; this.hist = []; this.imuAt = -1e9; this.qCur = null; this.tCur = 0; this.ref = null;   // 100 Hz gyro between quaternions
  }
  save() {
    LS?.setItem(this.spanKey, this.span);
    LS?.setItem('vbt.wand.flipX', this.flipX ? '1' : '0');
    LS?.setItem('vbt.wand.flipY', this.flipY ? '1' : '0');
  }
  recenter() {                    // the next sample becomes the centre
    this.yaw0 = null; this.t = null; this.q = null;
    this.x = this.y = this.fx = this.fy = 0; this.vx = this.vy = this.speed = this.roll = 0;
    this.fX = new OneEuro(); this.fY = new OneEuro();
  }
  feedSample(dv) {
    if (dv.byteLength < 20) return;
    const s = decodeSample(dv), t = s.ms / 1000;
    this.dist = s.dist;
    if (now() - this.imuAt < 300) {   // the gyro drives the pointer; the fused quaternion only takes out its drift
      if (this.qCur && t <= this.tCur) this.correct(this.attAt(t), s.q, t);
      else this.ref = [t, s.q];                   // the gyro is not there yet
      return;
    }
    const dt = this.t == null ? 0.02 : clamp(t - this.t, 0.002, 0.2);
    const roll = this.q ? rollRate(this.q, s.q, dt) : 0;
    this.q = s.q;
    this.pose(t, s.q, roll);
  }
  // [seq u16, t_ms u32, n u8, dt_ms u8, n x (accel x y z mg, gyro x y z 0.1 dps)], body = laser frame, same clock as samples
  feedImu(dv) {
    if (dv.byteLength < 20) return;
    this.imuAt = now();
    const t0 = dv.getUint32(2, true) / 1000, dt = dv.getUint8(7) / 1000;
    for (let i = 0; i < dv.getUint8(6) && 20 + 12 * i <= dv.byteLength; i++) {
      const o = 8 + 12 * i, t = t0 + (i ? dt : 0);
      const w = [dv.getInt16(o + 6, true) / 10, dv.getInt16(o + 8, true) / 10, dv.getInt16(o + 10, true) / 10];
      this.gyro.push([t, w]);
      if (this.ref && t >= this.ref[0]) {
        const [tr, qF] = this.ref; this.ref = null;
        if (!this.qCur) this.snap(tr, qF);
        else if (tr > this.tCur) this.correct(spun(this.qCur, w, tr - this.tCur), qF, tr);
      }
      if (this.qCur && t > this.tCur) { this.spin(t, w); this.pose(t, this.qCur, w[2]); }   // body Z = the laser: gz is the twist
    }
    while (this.gyro.length > 30) this.gyro.shift();
  }
  spin(t, w) {                     // trapezoid: the mean of this rate and the last one over the step
    const m = this.wLast ? w.map((v, i) => (v + this.wLast[i]) / 2) : w;
    this.qCur = spun(this.qCur, m, Math.min(t - this.tCur, 0.05)); this.tCur = t; this.wLast = w;
    this.hist.push([t, this.qCur]); if (this.hist.length > 30) this.hist.shift();
  }
  attAt(t) {                       // our attitude at t: the last state before it, turned on by the next gyro rate
    let i = this.hist.length - 1;
    while (i > 0 && this.hist[i][0] > t) i--;
    const [ti, q] = this.hist[i] || [this.tCur, this.qCur], next = this.gyro.find(([tg]) => tg > ti);
    return next && t > ti ? spun(q, next[1], t - ti) : q;
  }
  // Mahony's accelerometer pulls the fused tilt around mid-gesture (kp 2.2, ~1 deg per packet in a flick):
  // take 8% of the difference per packet, enough to cancel the gyro's leftover bias, too little to show the pull
  correct(qInt, qF, t) {
    let e = qmul([qInt[0], -qInt[1], -qInt[2], -qInt[3]], qF);
    if (e[0] < 0) e = e.map(v => -v);
    if (e[0] < Math.cos(5 / DEG)) return this.snap(t, qF);   // over 10 deg apart: a gap or a recenter, start over
    const k = 0.08, q = qmul(this.qCur, [1, k * e[1], k * e[2], k * e[3]]), n = Math.hypot(...q);
    this.qCur = q.map(v => v / n);
  }
  snap(t, qF) {
    this.qCur = qF; this.tCur = t; this.hist = [[t, qF]];
    for (const [tg, w] of this.gyro) if (tg > t) this.spin(tg, w);
  }
  pose(t, q, roll) {
    const n = now();
    this.stamps.push(n);
    while (this.stamps.length && n - this.stamps[0] > 1000) this.stamps.shift();
    this.hz = this.stamps.length;
    const { yaw, pitch } = laserAngles(q);
    if (this.yaw0 == null) { this.yaw0 = yaw; this.pitch0 = pitch; }
    let ax = wrap180(yaw - this.yaw0), ay = pitch - this.pitch0, sx = 0, sy = 0;
    const hx = this.span / 2, hy = hx * this.aspect;
    if (!this.hold && this.speed < 60) {
      if (Math.abs(ax) > hx) { sx = Math.sign(ax) * (Math.abs(ax) - hx); this.yaw0 = wrap180(this.yaw0 + sx); ax -= sx; }
      if (Math.abs(ay) > hy) { sy = Math.sign(ay) * (Math.abs(ay) - hy); this.pitch0 += sy; ay -= sy; }
    }
    // turning left raises yaw and moves the cursor left; pointing up raises pitch and moves it up
    const kx = this.flipX ? 1 : -1, ky = this.flipY ? 1 : -1;
    this.move(t, kx * ax, ky * ay, roll, -kx * sx, -ky * sy);
  }
  feedMouse(px, py, w, h, t) {    // stage pixels, seconds: no wand, the mouse stands in
    const k = this.span / w;
    this.move(t, (px - w / 2) * k, (py - h / 2) * k, 0);
  }
  move(t, x, y, roll, sx = 0, sy = 0) {   // s: the centre was dragged by this much, which is no motion
    if (this.t == null) { this.x = x; this.y = y; this.vx = this.vy = this.speed = 0; }
    this.x += sx; this.y += sy;
    if (this.fX.x != null) { this.fX.x += sx; this.fY.x += sy; }
    const dt = this.t == null ? 0.02 : clamp(t - this.t, 0.002, 0.2);
    this.vx = (x - this.x) / dt; this.vy = (y - this.y) / dt;
    this.speed = Math.hypot(this.vx, this.vy);
    this.x = x; this.y = y; this.roll = roll; this.t = t;
    this.fx = this.fX.f(x, dt); this.fy = this.fY.f(y, dt);
    for (const f of this.listeners) f(this);
  }
  // degrees -> stage pixels (same scale on both axes)
  toScreen(x, y, w, h) {
    const k = w / this.span;
    return [clamp(w / 2 + x * k, 0, w), clamp(h / 2 + y * k, 0, h)];
  }
}

// ---------- where samples come from: the host page (index.html) or our own Bluetooth link ----------
export function listen(wand, { onLink = () => {}, onTap = () => {}, onVis = () => {} } = {}) {
  let tapSeq = null;
  const sensors = dv => {        // byte 6 = taps in the burst, byte 7 = burst counter
    if (dv.byteLength < 20) return;
    const seq = dv.getUint8(7);
    if (tapSeq !== null && seq !== tapSeq) onTap(dv.getUint8(6));
    tapSeq = seq;
  };
  if (EMBED) {
    addEventListener('message', e => {
      if (e.source !== window.parent || !e.data) return;
      const m = e.data;
      if (m.vbt === 'sample') wand.feedSample(new DataView(m.buf));
      else if (m.vbt === 'imu') wand.feedImu(new DataView(m.buf));
      else if (m.vbt === 'sensors') sensors(new DataView(m.buf));
      else if (m.vbt === 'link') onLink(m.on, m.name);
      else if (m.vbt === 'vis') onVis(m.on);
    });
  }
  return {
    async connect() {            // standalone tab only; inside index.html the page owns the link
      const dev = await navigator.bluetooth.requestDevice({ filters: [{ services: [SVC] }] });
      dev.addEventListener('gattserverdisconnected', () => onLink(false, ''));
      const svc = await (await dev.gatt.connect()).getPrimaryService(SVC);
      const ch = await svc.getCharacteristic(SAMPLE);
      ch.addEventListener('characteristicvaluechanged', e => wand.feedSample(e.target.value));
      await ch.startNotifications();
      try {
        const sc = await svc.getCharacteristic(SENSORS);
        sc.addEventListener('characteristicvaluechanged', e => sensors(e.target.value));
        await sc.startNotifications();
      } catch (_) {}             // ponytail: firmware before v2.0 has no taps; pointing still works
      try {
        const ic = await svc.getCharacteristic(IMU);
        ic.addEventListener('characteristicvaluechanged', e => wand.feedImu(e.target.value));
        await ic.startNotifications();
      } catch (_) {}             // before v1.4: the quaternion alone, 28-50 Hz
      wand.recenter();
      onLink(true, 'BLE: ' + (dev.name || 'Fortivs-VBT'));
      return dev;
    }
  };
}

// The host sizes our iframe to the content
export function reportHeight(el) {
  if (!EMBED) return;
  new ResizeObserver(() => window.parent.postMessage({ vbt: 'h', h: el.offsetHeight }, '*')).observe(el);
}

// =====================================================================
// Glyphs: one stroke each, in a unit box, y down
// =====================================================================
const curve = (f, n = 72) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
const TAU = Math.PI * 2;
export const GLYPHS = {
  check:    [[0, .5], [.3, 1], [1, 0]],
  peaks:    [[0, 1], [.22, 0], [.5, .72], [.78, 0], [1, 1]],
  triangle: [[.5, 0], [1, .87], [0, .87], [.5, 0]],
  bolt:     [[0, 0], [1, 0], [0, 1], [1, 1]],
  circle:   curve(t => [.5 + .5 * Math.cos(TAU * t - TAU / 4), .5 + .5 * Math.sin(TAU * t - TAU / 4)]),
  wave:     curve(t => [t, .3 - .3 * Math.sin(TAU * t)]),
  heart:    curve(t => { const a = TAU * t; return [(16 * Math.sin(a) ** 3 + 17) / 34, (12 - (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))) / 30]; }),
  infinity: curve(t => { const a = TAU * t + Math.PI / 2, d = 1 + Math.sin(a) ** 2; return [.5 + .5 * Math.cos(a) / d, .25 + .5 * Math.sin(a) * Math.cos(a) / d]; }, 96),
  star:     [0, 2, 4, 1, 3, 0].map(k => { const a = -Math.PI / 2 + k * TAU / 5; return [.5 + .5 * Math.cos(a), .5 + .5 * Math.sin(a)]; }),
  spiral:   curve(t => { const r = .05 + .45 * t, a = -Math.PI / 2 + t * 2 * TAU; return [.5 + r * Math.cos(a), .5 + r * Math.sin(a)]; }, 96)
};

// ---------- recogniser: $1-style, but uniform scale (lines and waves keep their shape) and no free rotation ----------
const N = 64;
function pathLen(p) { let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L; }
function resample(pts, n = N) {
  const I = pathLen(pts) / (n - 1), out = [pts[0].slice()];
  let D = 0;
  const p = pts.map(q => q.slice());
  for (let i = 1; i < p.length; i++) {
    const d = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    if (D + d >= I && d > 0) {
      const k = (I - D) / d, q = [p[i - 1][0] + k * (p[i][0] - p[i - 1][0]), p[i - 1][1] + k * (p[i][1] - p[i - 1][1])];
      out.push(q); p.splice(i, 0, q); D = 0;
    } else D += d;
  }
  while (out.length < n) out.push(p[p.length - 1].slice());
  return out.slice(0, n);
}
function normalize(pts) {
  let cx = 0, cy = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { cx += x; cy += y; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  cx /= pts.length; cy /= pts.length;
  const s = Math.max(x1 - x0, y1 - y0) || 1;
  return pts.map(([x, y]) => [(x - cx) / s, (y - cy) / s]);
}
const rotate = (pts, a) => { const c = Math.cos(a), s = Math.sin(a); return pts.map(([x, y]) => [x * c - y * s, x * s + y * c]); };
const meanDist = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += Math.hypot(a[i][0] - b[i][0], a[i][1] - b[i][1]); return d / a.length; };
// how far the travel directions disagree, 0 (same) .. 2 (opposite): tells a circle from a heart, a wave from a tick
const dirs = p => p.map((_, i) => {
  const a = p[Math.max(0, i - 2)], b = p[Math.min(p.length - 1, i + 2)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
});
const ends = p => Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]);   // open or closed: a spiral is no circle
const dirGap = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i][0] * b[i][0] + a[i][1] * b[i][1]; return 1 - s / a.length; };

// Every way a glyph may be drawn: either direction; a closed one from any of 20 starting points; a spiral mirrored too
const TPL = Object.fromEntries(Object.entries(GLYPHS).map(([k, g]) => {
  const base = resample(g), out = [base];
  if (Math.hypot(g[0][0] - g[g.length - 1][0], g[0][1] - g[g.length - 1][1]) < 0.05)
    for (let j = 1; j < 20; j++) { const s = Math.round(j * (N - 1) / 20); out.push(base.slice(s, N - 1).concat(base.slice(0, s + 1))); }
  if (k === 'spiral') out.push(base.map(([x, y]) => [1 - x, y]));
  return [k, out.flatMap(p => [p, p.slice().reverse()]).map(p => { const f = normalize(p); return [f, dirs(f), ends(f)]; })];
}));

// Your own way of drawing each glyph (spells.html, "Научи пръчката"): up to 3 strokes a glyph, kept in this browser
const MINE_KEY = 'vbt.wand.mine';
let mineRaw = {}, mineTpl = {};
function useMine(m) {
  mineRaw = m;
  mineTpl = Object.fromEntries(Object.entries(m).map(([g, list]) => [g, list.map(f => [f, dirs(f), ends(f)])]));
}
try { useMine(JSON.parse(LS?.getItem(MINE_KEY) || '{}')); } catch (_) { useMine({}); }
export const mine = () => mineRaw;   // glyph -> [normalized strokes]
// strokes: raw [[x, y], ...] in any units; none = forget that glyph; learn() = forget them all
export function learn(g, strokes) {
  const m = g ? { ...mineRaw } : {};
  if (g && strokes) m[g] = strokes.map(st => normalize(resample(st)).map(([x, y]) => [+x.toFixed(3), +y.toFixed(3)]));
  else if (g) delete m[g];
  useMine(m);
  LS?.setItem(MINE_KEY, JSON.stringify(m));
}

// A slice of the stroke between two fractions of its length (cuts the lead-in to the start point)
function slice(pts, a, b) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = cum[cum.length - 1], lo = a * L, hi = (1 - b) * L;
  return pts.filter((_, i) => cum[i] >= lo && cum[i] <= hi);
}

export const CAST = 0.45;     // a stroke casts its spell from this score up (tools/wand_selftest.mjs)
export const SCORE_D = 0.3;   // mean distance (shape units) that alone scores zero
export const DIR_K = 0.35;    // weight of the travel-direction gap
export const GAP_K = 0.5;     // weight of open vs closed
// stroke: [[x, y], ...] in any units, y down. Returns [{ glyph, score 0..1 }] best first.
// yours = false: the book's shapes only (how training checks a stroke is the right glyph at all)
export function recognize(stroke, only, yours = true) {
  if (stroke.length < 5 || pathLen(stroke) === 0) return [];
  const cands = [];
  for (const a of [0, .1, .2, .3]) for (const b of [0, .1]) {
    const s = slice(stroke, a, b);
    if (s.length < 5) continue;
    const n = normalize(resample(s));
    for (const r of [-14, -7, 0, 7, 14]) { const pts = r ? rotate(n, r / DEG) : n; cands.push({ pts, dir: dirs(pts), gap: ends(pts), pen: (a + b) * 0.3 + Math.abs(r) * 0.002 }); }
  }
  const res = [];
  for (const [g, tpls] of Object.entries(TPL)) {
    if (only && !only.includes(g)) continue;
    let best = 0;
    const all = yours && mineTpl[g] ? tpls.concat(mineTpl[g]) : tpls;
    for (const c of cands) for (const [t, td, tg] of all)
      best = Math.max(best, 1 - meanDist(c.pts, t) / SCORE_D - dirGap(c.dir, td) * DIR_K - Math.abs(c.gap - tg) * GAP_K - c.pen);
    res.push({ glyph: g, score: clamp(best, 0, 1) });
  }
  return res.sort((p, q) => q.score - p.score);
}

// SVG path of a glyph in a box of size s with padding p (for the spellbook icons)
export function glyphPath(g, s = 100, p = 12) {
  const pts = GLYPHS[g], w = s - 2 * p;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const k = w / Math.max(x1 - x0, y1 - y0), ox = p + (w - (x1 - x0) * k) / 2, oy = p + (w - (y1 - y0) * k) / 2;
  return pts.map(([x, y], i) => (i ? 'L' : 'M') + (ox + (x - x0) * k).toFixed(1) + ' ' + (oy + (y - y0) * k).toFixed(1)).join('');
}

// =====================================================================
// Air-mouse gestures from the pointer stream (degrees, seconds)
// flick (left/right/up/down), circle (cw/ccw, then a live knob), twist (roll), push (laser distance drops)
// =====================================================================
export class AirGestures {
  constructor(emit) { this.emit = emit; this.reset(); }
  reset() {
    this.pt = null; this.burst = null; this.calm = false; this.calmT0 = this.calmT1 = -1;
    this.lastFlick = null; this.head = null; this.hx = null; this.turn = 0; this.turnT0 = 0; this.slowT = null; this.knob = 0;
    this.dists = []; this.pushRef = 0; this.twistRef = 0; this.sp = 0;
  }
  feed(t, x, y, roll = 0) {
    if (this.pt == null) { this.pt = t; this.px = x; this.py = y; return; }
    const dt = Math.max(1e-3, t - this.pt);
    const vx = (x - this.px) / dt, vy = (y - this.py) / dt, sp = Math.hypot(vx, vy);
    this.sp = sp;

    // ---- twist: a fast roll while the aim stays put ----
    if (Math.abs(roll) > 100 && sp < 80 && !this.burst) {
      this.twistRef = t;
      this.emit({ type: 'twist', delta: roll * dt });
    }

    // ---- circle: the heading keeps turning one way; after ~1 turn it becomes a knob ----
    // heading over each 1 deg of travel, not each sample: 30, 50 and 100 Hz see the same turns, jitter can't flip them
    if (sp > 30) {
      if (this.hx == null) { this.hx = x; this.hy = y; }
      const hx = x - this.hx, hy = y - this.hy;
      if (Math.hypot(hx, hy) >= 1) {
        const h = Math.atan2(hy, hx) * DEG;
        this.hx = x; this.hy = y;
        let d = 0;
        if (this.head != null) {
          d = wrap180(h - this.head);
          if (Math.abs(d) > 75) { this.turn = 0; this.turnT0 = t; d = 0; }          // a sharp reversal is no circle
          else if (!this.knob && this.turn * d < 0 && Math.abs(d) > 8 && Math.abs(this.turn) < 120) { this.turn = 0; this.turnT0 = t; }
          this.turn += d;
        } else this.turnT0 = t;
        this.head = h;
        if (!this.knob && t - this.turnT0 > 3) { this.turn = 0; this.turnT0 = t; }
        if (!this.knob && Math.abs(this.turn) >= 320) {
          this.knob = Math.sign(this.turn);
          this.burst = null;
          this.emit({ type: 'circle', dir: this.knob > 0 ? 'cw' : 'ccw', delta: this.turn, start: true });
        } else if (this.knob && d) this.emit({ type: 'circle', dir: d > 0 ? 'cw' : 'ccw', delta: d });
      }
      this.slowT = null;
    } else {
      if (this.slowT == null) this.slowT = t;
      if (t - this.slowT > 0.25) {
        this.head = null; this.turn = 0; this.hx = null;
        if (this.knob) { this.knob = 0; this.emit({ type: 'circleEnd' }); }
      }
    }

    // ---- flick: a short, fast, straight burst that starts from rest ----
    if (sp < 60) {
      if (!this.calm) { this.calm = true; this.calmT0 = t; }
      this.calmT1 = t;
    } else this.calm = false;
    if (!this.burst && sp > 120 && !this.knob) {
      this.burst = { t0: this.pt, x0: this.px, y0: this.py, peak: sp, settled: this.calmT1 - this.calmT0 >= 0.1 && this.pt - this.calmT1 < 0.15 };
    } else if (this.burst) {
      const b = this.burst;
      b.peak = Math.max(b.peak, sp);
      if (sp < 60 || t - b.t0 > 0.6) {
        this.burst = null;
        const dx = x - b.x0, dy = y - b.y0, ax = Math.abs(dx), ay = Math.abs(dy);
        const dir = ax > ay ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
        const back = { right: 'left', left: 'right', up: 'down', down: 'up' }[dir];
        const isReturn = this.lastFlick && this.lastFlick.dir === back && t - this.lastFlick.t < 1.1;
        if (t - b.t0 <= 0.42 && b.peak > 170 && Math.hypot(dx, dy) >= 9 && Math.max(ax, ay) >= 1.8 * Math.min(ax, ay)
            && b.settled && !isReturn && !this.knob && t - this.twistRef > 0.3) {
          this.lastFlick = { dir, t };
          this.emit({ type: 'flick', dir });
        } else if (isReturn) this.lastFlick = null;   // one return per flick
      }
    }
    this.pt = t; this.px = x; this.py = y;
  }
  // laser distance in mm (null = no reading): a quick push toward the screen with steady aim = click
  feedDist(t, mm, x, y) {
    if (mm == null) { this.dists.length = 0; return; }
    this.dists.push([t, mm, x, y]);
    while (this.dists.length && t - this.dists[0][0] > 0.35) this.dists.shift();
    if (t < this.pushRef || this.dists.length < 4) return;
    let far = 0, moved = 0;
    for (const p of this.dists) { far = Math.max(far, p[1]); moved = Math.max(moved, Math.hypot(p[2] - x, p[3] - y)); }
    if (far - mm > 70 && moved < 2.5) {
      this.pushRef = t + 0.7; this.dists.length = 0;
      this.emit({ type: 'push' });
    }
  }
}
