// Pure body-shape maths (no three.js): runs in the browser and in Node checks.
// Units inside: decimetres (MakeHuman's), centimetres/kilograms at the API.

export const TARGETS = [
  'minmuscle-minweight', 'minmuscle-averageweight', 'minmuscle-maxweight',
  'averagemuscle-minweight', 'averagemuscle-maxweight',
  'maxmuscle-minweight', 'maxmuscle-averageweight', 'maxmuscle-maxweight',
  'minheight', 'maxheight',
];
const LEVEL = ['minmuscle', 'averagemuscle', 'maxmuscle'];
const WLEVEL = ['minweight', 'averageweight', 'maxweight'];

// Skeleton: MakeHuman's default rig (CC0, 163 bones) folded to 19. A joint is the
// mean of its MakeHuman joint vertices: height and sex move it, weight and muscle
// don't (MakeHuman's design; measured drift under those targets is under 2 cm).
/** Fingers in MakeHuman's order: finger1 is the thumb. */
export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
// Per finger four joints: base (thumb: CMC, others: knuckle), the next two joints, the tip.
const DIGITS = (s) => FINGERS.flatMap((f, k) => [1, 2, 3].map((p) => [`${f}${p - 1}.${s}`, `finger${k + 1}-${p}.${s}____head`]).concat([[`${f}3.${s}`, `finger${k + 1}-3.${s}____tail`]]));
const SIDE = (s) => [
  [`clav.${s}`, `clavicle.${s}____head`], [`shoulder.${s}`, `upperarm01.${s}____head`], [`elbow.${s}`, `lowerarm01.${s}____head`],
  [`wrist.${s}`, `wrist.${s}____head`], [`hip.${s}`, `upperleg01.${s}____head`],
  [`knee.${s}`, `lowerleg01.${s}____head`], [`ankle.${s}`, `foot.${s}____head`], [`toes.${s}`, `toe2-3.${s}____tail`], ...DIGITS(s),
];
/** [joint, MakeHuman joint], in file order. */
export const JOINTS = [
  ['hips', 'spine05____head'], ['waist', 'spine04____head'], ['chest', 'spine02____head'],
  ['neck', 'neck01____head'], ['head', 'head____head'], ['top', 'head____tail'], ...SIDE('L'), ...SIDE('R'),
];
/** [bone, parent, head joint, tail joint, MakeHuman bones whose skin weights it takes, with their descendants]. Parents first. */
export const BONES = [
  ['hips', null, 'hips', null, ['root', 'spine05', 'pelvis.L', 'pelvis.R']],
  ['spine', 'hips', 'waist', 'chest', ['spine04', 'spine03']],
  ['chest', 'spine', 'chest', 'neck', ['spine02', 'spine01']],
  ['neck', 'chest', 'neck', 'head', ['neck01', 'neck02', 'neck03']],
  ['head', 'neck', 'head', 'top', ['head']],
  ...['L', 'R'].flatMap((s) => [
    [`clavicle.${s}`, 'chest', `clav.${s}`, `shoulder.${s}`, [`clavicle.${s}`, `shoulder01.${s}`]],
    [`upperarm.${s}`, `clavicle.${s}`, `shoulder.${s}`, `elbow.${s}`, [`upperarm01.${s}`, `upperarm02.${s}`]],
    [`forearm.${s}`, `upperarm.${s}`, `elbow.${s}`, `wrist.${s}`, [`lowerarm01.${s}`, `lowerarm02.${s}`]],
    // The palm (metacarpals) rides on the hand bone, which ends at the middle knuckle.
    [`hand.${s}`, `forearm.${s}`, `wrist.${s}`, `middle0.${s}`, [`wrist.${s}`]],
    ...FINGERS.flatMap((f, k) => [1, 2, 3].map((p) => [`${f}${p}.${s}`, p === 1 ? `hand.${s}` : `${f}${p - 1}.${s}`, `${f}${p - 1}.${s}`, `${f}${p}.${s}`, [`finger${k + 1}-${p}.${s}`]])),
    [`thigh.${s}`, 'hips', `hip.${s}`, `knee.${s}`, [`upperleg01.${s}`, `upperleg02.${s}`]],
    [`shin.${s}`, `thigh.${s}`, `knee.${s}`, `ankle.${s}`, [`lowerleg01.${s}`, `lowerleg02.${s}`]],
    [`foot.${s}`, `shin.${s}`, `ankle.${s}`, `toes.${s}`, [`foot.${s}`]],
  ]),
];

/**
 * Parses the gunzipped body data ('HBT2'): mesh, then per sex the base and each
 * target over the n mesh vertices followed by the nj joints, then 4 skin
 * influences per vertex (bone index + weight/255).
 */
export function decode(buf) {
  const [magic, n, nt, , nj] = new Uint32Array(buf, 0, 5);
  if (magic !== 0x32544248) throw new Error('body data: bad magic');
  const m = (n + nj) * 3;
  let off = 20;
  const tris = new Uint16Array(buf, off, nt * 3);
  off += nt * 6;
  off += (4 - (off % 4)) % 4;
  const sex = {};
  for (const s of ['female', 'male']) {
    const base = new Float32Array(buf, off, m);
    off += m * 4;
    const t = {};
    const jt = {};
    for (const name of TARGETS) {
      const q = new Int16Array(buf, off, m);
      off += m * 2;
      const d = Float32Array.from(q, (x) => x * 0.001);
      t[name] = d.subarray(0, n * 3);
      jt[name] = d.subarray(n * 3);
    }
    sex[s] = { base: base.subarray(0, n * 3), t, joints: { base: base.subarray(n * 3), t: jt } };
  }
  const skin = { index: new Uint8Array(buf, off, n * 4), weight: new Uint8Array(buf, off + n * 4, n * 4) };
  return { n, nj, tris, sex, skin };
}

// MakeHuman's piecewise-linear macro weights: 0 → min, 0.5 → average, 1 → max.
const lvl = (v) => (v < 0.5 ? [1 - 2 * v, 2 * v, 0] : [0, 2 - 2 * v, 2 * v - 1]);

/** MakeHuman-style blend. m = muscle, w = weight, h = height, all 0…1. Writes dm positions into out. */
export function blend(S, m, w, h, out) {
  out.set(S.base);
  const mw = lvl(m);
  const ww = lvl(w);
  const add = (d, k) => {
    if (k === 0) return;
    for (let i = 0; i < out.length; i++) out[i] += d[i] * k;
  };
  for (let a = 0; a < 3; a++)
    for (let b = 0; b < 3; b++) if (!(a === 1 && b === 1)) add(S.t[`${LEVEL[a]}-${WLEVEL[b]}`], mw[a] * ww[b]);
  add(S.t.minheight, Math.max(0, 1 - 2 * h));
  add(S.t.maxheight, Math.max(0, 2 * h - 1));
  return out;
}

export function yRange(P) {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 1; i < P.length; i += 3) {
    if (P[i] < lo) lo = P[i];
    if (P[i] > hi) hi = P[i];
  }
  return [lo, hi];
}

/** Enclosed volume (cube of P's unit) by the divergence theorem. */
export function volume(P, tris, ox = 0, oy = 0, oz = 0) {
  let v = 0;
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t] * 3;
    const b = tris[t + 1] * 3;
    const c = tris[t + 2] * 3;
    const ax = P[a] - ox, ay = P[a + 1] - oy, az = P[a + 2] - oz;
    const bx = P[b] - ox, by = P[b + 1] - oy, bz = P[b + 2] - oz;
    const cx = P[c] - ox, cy = P[c + 1] - oy, cz = P[c + 2] - oz;
    v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return v / 6;
}

/**
 * Tape-measure girth at height y: the horizontal cross-section loop that encloses
 * the probe (x = px, between the front-most and back-most points within pw of it;
 * the body's midline by default), measured as its convex-hull perimeter (a tape
 * bridges hollows). per is 0 when no loop encloses the probe (e.g. between the
 * legs). The hull comes back as mesh edges [i, j, s]: point = P[i] + s·(P[j] − P[i]),
 * so a ring drawn from them follows the skin in any pose.
 */
export function ring(P, tris, y, px = 0, pw = 0.15) {
  const pts = []; // x,z per crossing edge
  const ref = []; // i, j, s per crossing edge
  const key = new Map(); // edge "i_j" → point index
  const seg = []; // pairs of point indices
  const at = (i, j) => {
    const k = i < j ? i * 65536 + j : j * 65536 + i;
    let p = key.get(k);
    if (p === undefined) {
      const yi = P[i * 3 + 1] - y;
      const yj = P[j * 3 + 1] - y;
      const s = yi / (yi - yj);
      p = pts.length / 2;
      pts.push(P[i * 3] + s * (P[j * 3] - P[i * 3]), P[i * 3 + 2] + s * (P[j * 3 + 2] - P[i * 3 + 2]));
      ref.push(i, j, s);
      key.set(k, p);
    }
    return p;
  };
  for (let t = 0; t < tris.length; t += 3) {
    const v = [tris[t], tris[t + 1], tris[t + 2]];
    const e = [];
    for (let k = 0; k < 3; k++) {
      const i = v[k];
      const j = v[(k + 1) % 3];
      if (P[i * 3 + 1] < y !== P[j * 3 + 1] < y) e.push(at(i, j));
    }
    if (e.length === 2) seg.push(e[0], e[1]);
  }
  const none = { per: 0, area: 0, edges: [], cx: px, cz: 0 };
  if (!seg.length) return none;
  // Union-find the segments into loops.
  const np = pts.length / 2;
  const par = Int32Array.from({ length: np }, (_, i) => i);
  const find = (i) => {
    while (par[i] !== i) i = par[i] = par[par[i]];
    return i;
  };
  for (let s = 0; s < seg.length; s += 2) par[find(seg[s])] = find(seg[s + 1]);
  // Probe: halfway between the front-most and back-most points near x = px.
  let zf = -Infinity;
  let zb = Infinity;
  for (let p = 0; p < np; p++)
    if (Math.abs(pts[p * 2] - px) < pw) {
      zf = Math.max(zf, pts[p * 2 + 1]);
      zb = Math.min(zb, pts[p * 2 + 1]);
    }
  if (!(zf > zb)) return none;
  const pz = (zf + zb) / 2;
  // Ray-cast +x from (px, pz); a loop with an odd crossing count encloses it.
  const cross = new Map();
  for (let s = 0; s < seg.length; s += 2) {
    const a = seg[s];
    const b = seg[s + 1];
    const za = pts[a * 2 + 1];
    const zb2 = pts[b * 2 + 1];
    if (za < pz === zb2 < pz) continue;
    const x = pts[a * 2] + ((pz - za) / (zb2 - za)) * (pts[b * 2] - pts[a * 2]);
    if (x > px) {
      const r = find(a);
      cross.set(r, (cross.get(r) || 0) + 1);
    }
  }
  let best = none;
  for (const [r, c] of cross) {
    if (c % 2 === 0) continue;
    // Several loops can nest (e.g. hands beside the hips never do, but be safe): take the largest.
    const ids = [];
    for (let p = 0; p < np; p++) if (find(p) === r) ids.push(p);
    const hx = ids.map((p) => pts[p * 2]);
    const hz = ids.map((p) => pts[p * 2 + 1]);
    const [per, area, h] = hull(hx, hz);
    if (area > best.area) {
      const edges = h.map((k) => [ref[ids[k] * 3], ref[ids[k] * 3 + 1], ref[ids[k] * 3 + 2]]);
      best = { per, area, edges, cx: h.reduce((a, k) => a + hx[k], 0) / h.length, cz: h.reduce((a, k) => a + hz[k], 0) / h.length };
    }
  }
  return best;
}
export const girth = (P, tris, y) => ring(P, tris, y).per;

/** Convex hull perimeter, area and corner indices, in order (monotone chain). */
function hull(xs, zs) {
  const idx = xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b] || zs[a] - zs[b]);
  const cr = (o, a, b) => (xs[a] - xs[o]) * (zs[b] - zs[o]) - (zs[a] - zs[o]) * (xs[b] - xs[o]);
  const lo = [];
  for (const i of idx) {
    while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], i) <= 0) lo.pop();
    lo.push(i);
  }
  const up = [];
  for (let k = idx.length - 1; k >= 0; k--) {
    const i = idx[k];
    while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], i) <= 0) up.pop();
    up.push(i);
  }
  const h = lo.slice(0, -1).concat(up.slice(0, -1));
  let per = 0;
  let area = 0;
  for (let k = 0; k < h.length; k++) {
    const a = h[k];
    const b = h[(k + 1) % h.length];
    per += Math.hypot(xs[b] - xs[a], zs[b] - zs[a]);
    area += xs[a] * zs[b] - xs[b] * zs[a];
  }
  return [per, Math.abs(area) / 2, h];
}

// ---------------------------------------------------------------------------
// Height / weight / body-fat  →  shape.
//
// MakeHuman's muscle × weight grid is not a physical axis system (its "average
// muscle" row only spans BMI ≈ 20–24, and pushing weight past 1 folds the mesh),
// so each of the 9 corner shapes is placed in physical (BMI, body-fat %) space
// instead, and a body is a barycentric blend of the three corners around it.

// Body-fat % assigned to each corner [muscle min/avg/max][weight min/avg/max]:
// the US Navy tape formula and RFM measured on each mesh, settled by eye where
// they fail (a horizontal neck slice catches the trapezius on muscular shapes,
// RFM ignores muscle). BMI is then measured, not assigned (volume × density).
const CORNER_BF = {
  male: [[7, 24, 38], [10, 13, 19], [7, 9, 13]],
  female: [[14, 32, 45], [18, 25, 31], [15, 19, 17]],
};
export const ESSENTIAL_BF = { male: 3, female: 12 }; // ACE

// Realistic adult window. BMI: under 15 is starvation; above 45 (men) / 42
// (women) the sculpted forms run out and the volume stretch passes ~10 %.
// FFMI (lean kg ÷ m²): from anorexia-level lows to bodybuilder highs (men
// ≈ 25 without drugs, Kouri 1995). Body fat: from essential fat up.
export const LIMITS = {
  male: { h: [140, 210], w: [30, 200], bf: [3, 55], bmi: [15, 45], ffmi: [14, 28] },
  female: { h: [140, 210], w: [30, 200], bf: [10, 60], bmi: [15, 42], ffmi: [12, 22] },
};

/**
 * Brings {h, w, bf} into the realistic window after `key` changed. The edited
 * value wins (weight only inside the BMI window: nothing else can fix that);
 * a height or fat change moves the weight, a weight change moves the fat %.
 * Values snap to 0.5 steps, rounded inward.
 */
export function fit(sex, v, key) {
  const L = LIMITS[sex];
  const snap = (x, lo, hi) => Math.min(Math.floor(hi * 2) / 2, Math.max(Math.ceil(lo * 2) / 2, Math.round(x * 2) / 2));
  const h = snap(v.h, ...L.h);
  const h2 = (h / 100) ** 2;
  if (key === 'w') {
    const w = snap(v.w, Math.max(L.w[0], L.bmi[0] * h2), Math.min(L.w[1], L.bmi[1] * h2));
    return { h, w, bf: snap(v.bf, Math.max(L.bf[0], 100 * (1 - (L.ffmi[1] * h2) / w)), Math.min(L.bf[1], 100 * (1 - (L.ffmi[0] * h2) / w))) };
  }
  const bf = snap(v.bf, ...L.bf);
  const lean = 1 - bf / 100;
  return { h, bf, w: snap(v.w, Math.max(L.w[0], L.bmi[0] * h2, (L.ffmi[0] * h2) / lean), Math.min(L.w[1], L.bmi[1] * h2, (L.ffmi[1] * h2) / lean)) };
}
const FAT_DENSITY = 0.9007; // kg/L

/** Siri (1956) two-compartment body density, kg/L. */
export const density = (bf) => 495 / (bf + 450);
/** Air inside a standing body: FRC at age 30 (ERS 1993) + 0.1 L gut gas. */
const airL = (sex, hM) => (sex === 'male' ? 2.34 * hM - 0.82 : 2.24 * hM - 0.97) + 0.1;
const cornerTarget = (S, c) => (c === 4 ? null : S.t[`${LEVEL[(c / 3) | 0]}-${WLEVEL[c % 3]}`]);

export function makeModel(D, sex) {
  const S = D.sex[sex];
  const n = D.n;
  const P = new Float32Array(n * 3);
  // Natural heights (cm) at MakeHuman height 0 / 0.5 / 1, to invert the height target.
  const hcm = [0, 0.5, 1].map((h) => {
    blend(S, 0.5, 0.5, h, P);
    const [lo, hi] = yRange(P);
    return (hi - lo) * 10;
  });
  const model = { sex, S, D, n, hcm, cache: null };
  // Triangulate the corners in (BMI, BF) at the reference height (fixed connectivity).
  const ref = cornersAt(model, hcm[1]);
  model.tris = delaunay(ref.map((c) => [c.bmi, c.bf]));
  model.prop = propensity(model);
  model.region = regions(model);
  return model;
}

export const REGIONS = ['глава и врат', 'ръце', 'гърди', 'горен гръб', 'корем', 'хълбоци и кръст', 'ханш и седалище', 'бедра', 'подбедрици'];

/** Region index per vertex, from the average shape (vertex ids are shared by every blend). */
function regions(model) {
  const { S, D, n } = model;
  const P = blend(S, 0.5, 0.5, 0.5, new Float32Array(n * 3));
  const N = vertexNormals(P, D.tris);
  const [lo, hi] = yRange(P);
  const H = hi - lo;
  const r = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const y = (P[i * 3 + 1] - lo) / H;
    const ax = Math.abs(P[i * 3]) / H;
    const nz = N[i * 3 + 2];
    if (y > 0.45 && ax > 0.115) r[i] = 1; // A-pose arms hang clear of the torso below the shoulder
    else if (y >= 0.83) r[i] = 0;
    else if (y >= 0.66) r[i] = nz > 0 ? 2 : 3;
    else if (y >= 0.53) r[i] = nz > 0.35 ? 4 : 5;
    else if (y >= 0.44) r[i] = 6;
    else if (y >= 0.27) r[i] = 7;
    else r[i] = 8;
  }
  return r;
}

function heightParam(model, cm) {
  const [lo, mid, hi] = model.hcm;
  const h = cm < mid ? 0.5 * (cm - lo) / (mid - lo) : 0.5 + 0.5 * (cm - mid) / (hi - mid);
  return Math.min(1, Math.max(0, h));
}

/** Position of each corner in (BMI, BF) space when built at this height. Cached per height. */
function cornersAt(model, cm) {
  if (model.cache && model.cache.cm === cm) return model.cache.corners;
  const { S, D, n, sex } = model;
  const h = heightParam(model, cm);
  const base = new Float32Array(n * 3);
  blend(S, 0.5, 0.5, h, base); // base + height target
  const P = new Float32Array(n * 3);
  const hM = cm / 100;
  const corners = [];
  for (let c = 0; c < 9; c++) {
    const T = cornerTarget(S, c);
    for (let i = 0; i < P.length; i++) P[i] = base[i] + (T ? T[i] : 0);
    const [lo, hi] = yRange(P);
    const s = cm / 10 / (hi - lo);
    const vol = volume(P, D.tris) * s * s * s;
    const bf = CORNER_BF[sex][(c / 3) | 0][c % 3];
    const kg = (vol - airL(sex, hM)) * density(bf);
    corners.push({ bmi: kg / (hM * hM), bf, vol });
  }
  model.cache = { cm, corners, base, h, jbase: blend(S.joints, 0.5, 0.5, h, new Float32Array(D.nj * 3)) };
  return corners;
}

/** Bowyer–Watson by brute force (9 points): every triangle whose circumcircle is empty. */
function delaunay(pts) {
  const out = [];
  for (let a = 0; a < pts.length; a++)
    for (let b = a + 1; b < pts.length; b++)
      for (let c = b + 1; c < pts.length; c++) {
        const [ax, ay] = pts[a];
        const [bx, by] = pts[b];
        const [cx, cy] = pts[c];
        const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
        if (Math.abs(d) < 1e-9) continue;
        const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
        const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
        const r2 = (ax - ux) ** 2 + (ay - uy) ** 2;
        if (pts.every((p, i) => i === a || i === b || i === c || (p[0] - ux) ** 2 + (p[1] - uy) ** 2 > r2 * (1 + 1e-9))) out.push([a, b, c]);
      }
  return out;
}

/** Barycentric weights of p in the triangulation; outside the hull, of the nearest hull point. */
function locate(pts, tris, p) {
  let best = null;
  for (const t of tris) {
    const [a, b, c] = t.map((i) => pts[i]);
    const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    const l1 = ((b[1] - c[1]) * (p[0] - c[0]) + (c[0] - b[0]) * (p[1] - c[1])) / det;
    const l2 = ((c[1] - a[1]) * (p[0] - c[0]) + (a[0] - c[0]) * (p[1] - c[1])) / det;
    const l3 = 1 - l1 - l2;
    if (l1 >= -1e-9 && l2 >= -1e-9 && l3 >= -1e-9) return { tri: t, w: [l1, l2, l3], d: 0 };
    // Nearest point on the triangle's edges.
    const ed = [[0, 1], [1, 2], [2, 0]];
    for (const [i, j] of ed) {
      const P0 = [a, b, c][i];
      const P1 = [a, b, c][j];
      const ex = P1[0] - P0[0];
      const ey = P1[1] - P0[1];
      const s = Math.min(1, Math.max(0, ((p[0] - P0[0]) * ex + (p[1] - P0[1]) * ey) / (ex * ex + ey * ey)));
      const d = Math.hypot(P0[0] + s * ex - p[0], P0[1] + s * ey - p[1]);
      if (!best || d < best.d) {
        const w = [0, 0, 0];
        w[i] = 1 - s;
        w[j] = s;
        best = { tri: t, w, d };
      }
    }
  }
  return best;
}

/**
 * Where this sex stores fat: per-vertex outward growth between MakeHuman's
 * sculpted shapes, which carry the android / gynoid patterns. Two pairs, each
 * normalised, then averaged: emaciated → obese (low muscle) puts the man's fat
 * on the belly first; slim → heavy (average muscle) gives the woman's hips,
 * thighs and breasts. Lightly smoothed. Unitless, ≥ 0. tools/check.mjs holds
 * the regional split against DXA data.
 */
function propensity(model) {
  const { S, D, n } = model;
  const mid = blend(S, 0.5, 0.5, 0.5, new Float32Array(n * 3));
  const N = vertexNormals(mid, D.tris);
  const A = vertexAreas(mid, D.tris, n);
  let p = new Float32Array(n);
  for (const [[m0, w0], [m1, w1]] of [[[0, 0], [0, 1]], [[0.5, 0], [0.5, 1]]]) {
    const a = blend(S, m0, w0, 0.5, new Float32Array(n * 3));
    const b = blend(S, m1, w1, 0.5, new Float32Array(n * 3));
    const q = new Float32Array(n);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      q[i] = Math.max(0, (b[k] - a[k]) * N[k] + (b[k + 1] - a[k + 1]) * N[k + 1] + (b[k + 2] - a[k + 2]) * N[k + 2]);
      sum += q[i] * A[i];
    }
    for (let i = 0; i < n; i++) p[i] += q[i] / sum;
  }
  // A few Laplacian passes so seams and creases don't speckle the map.
  const nb = neighbours(D.tris, n);
  for (let it = 0; it < 4; it++) {
    const q = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = p[i];
      for (const j of nb[i]) s += p[j];
      q[i] = s / (nb[i].length + 1);
    }
    p = q;
  }
  return p;
}

function neighbours(tris, n) {
  const nb = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < tris.length; t += 3)
    for (let k = 0; k < 3; k++) {
      nb[tris[t + k]].add(tris[t + ((k + 1) % 3)]);
      nb[tris[t + k]].add(tris[t + ((k + 2) % 3)]);
    }
  return nb.map((s) => [...s]);
}

export function vertexNormals(P, tris) {
  const N = new Float32Array(P.length);
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t] * 3;
    const b = tris[t + 1] * 3;
    const c = tris[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) { N[i] += nx; N[i + 1] += ny; N[i + 2] += nz; }
  }
  for (let i = 0; i < N.length; i += 3) {
    const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1;
    N[i] /= l; N[i + 1] /= l; N[i + 2] /= l;
  }
  return N;
}

/**
 * Builds the body for height (cm), weight (kg) and body fat (%).
 * Returns metre positions (feet on y = 0, centred), per-vertex fat thickness
 * (cm) and the numbers behind them.
 */
export function solve(model, heightCm, weightKg, bf) {
  const { S, D, n, sex } = model;
  const corners = cornersAt(model, heightCm);
  const { base } = model.cache;
  const hM = heightCm / 100;
  const bmi = weightKg / (hM * hM);
  const pts = corners.map((c) => [c.bmi, c.bf]);
  const loc = locate(pts, model.tris, [bmi, bf]);
  const P = Float32Array.from(base);
  loc.tri.forEach((c, k) => {
    const T = cornerTarget(S, c);
    if (T && loc.w[k]) for (let i = 0; i < P.length; i++) P[i] += T[i] * loc.w[k];
  });
  // Exact stature, then a horizontal stretch so the volume carries the exact weight.
  const [lo, hi] = yRange(P);
  const s = hM / (hi - lo); // dm → m at the exact stature
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) { cx += P[i * 3]; cz += P[i * 3 + 2]; }
  cx /= n;
  cz /= n;
  const target = weightKg / density(bf) + airL(sex, hM); // L
  // Joints blend with the same weights (weight/muscle targets leave them be).
  const J = Float32Array.from(model.cache.jbase);
  loc.tri.forEach((c, k) => {
    const T = cornerTarget(S.joints, c);
    if (T && loc.w[k]) for (let i = 0; i < J.length; i++) J[i] += T[i] * loc.w[k];
  });
  for (const A of [P, J])
    for (let i = 0; i < A.length; i += 3) {
      A[i] = (A[i] - cx) * s;
      A[i + 1] = (A[i + 1] - lo) * s;
      A[i + 2] = (A[i + 2] - cz) * s;
    }
  const vol = volume(P, D.tris) * 1000; // m³ → L
  const k = Math.sqrt(target / vol);
  for (const A of [P, J]) for (let i = 0; i < A.length; i += 3) { A[i] *= k; A[i + 2] *= k; }

  // Fat thickness: storage fat (above essential) spread by the propensity map.
  const storageL = Math.max(0, (weightKg * (bf - ESSENTIAL_BF[sex])) / 100) / FAT_DENSITY;
  const area = vertexAreas(P, D.tris, n); // m²
  let denom = 0;
  for (let i = 0; i < n; i++) denom += model.prop[i] * area[i];
  const thick = new Float32Array(n);
  const f = denom > 0 ? (storageL / 1000 / denom) * 100 : 0; // → cm
  const share = new Float64Array(REGIONS.length); // fraction of the fat volume per region
  const regionArea = new Float64Array(REGIONS.length);
  for (let i = 0; i < n; i++) {
    thick[i] = model.prop[i] * f;
    share[model.region[i]] += model.prop[i] * area[i];
    regionArea[model.region[i]] += area[i];
  }
  const regionCm = Float64Array.from(share, (s, j) => (s * f) / regionArea[j]); // mean thickness, cm
  for (let j = 0; j < share.length; j++) share[j] = denom > 0 ? share[j] / denom : 0;

  return {
    pos: P,
    joints: J,
    thick,
    share,
    regionCm,
    info: { bmi, stretch: k, outside: loc.d, weights: Object.fromEntries(loc.tri.map((c, i) => [c, loc.w[i]])) },
  };
}

function vertexAreas(P, tris, n) {
  const A = new Float32Array(n);
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t] * 3;
    const b = tris[t + 1] * 3;
    const c = tris[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const ar = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 6; // ⅓ of the triangle
    A[tris[t]] += ar; A[tris[t + 1]] += ar; A[tris[t + 2]] += ar;
  }
  return A;
}

// Navel vertex of the compacted mesh (front-midline dimple); stable while
// build-data.mjs keeps the same face groups.
export const NAVEL = 4328;

/**
 * Tape measurements of a solved body (metres in), cm out, and where each is
 * taken (at: height, and the x of the loop measured). Waist: navel for men,
 * narrowest for women; hip: the buttocks' furthest point back (as the Navy
 * method measures both). Chest: fullest below the
 * armpits. Thigh (with the joints J): the left thigh 2 cm below where it parts
 * from the other leg, just under the buttock.
 */
export function measure(P, tris, sex, J) {
  const [, top] = yRange(P);
  const scan = (lo, hi, better) => {
    let best = { cm: 0, y: lo * top };
    for (let f = lo; f <= hi; f += 0.004) {
      const g = girth(P, tris, f * top) * 100;
      if (g > 0 && (!best.cm || better(g, best.cm))) best = { cm: g, y: f * top };
    }
    return best;
  };
  const j = (n) => JOINTS.findIndex(([m]) => m === n) * 3;
  // Neck (with the joints): the narrowest slice square to the neck's own axis (C7
  // to the skull base), as the tape goes round it sloping down to the front; a
  // level slice of a muscular neck takes in the trapezius. at: [y, 0, tilt, pivot y, z].
  let neck = scan(0.8, 0.88, (a, b) => a < b);
  let neckAt = [neck.y, 0];
  if (J) {
    const [y0, z0] = [J[j('neck') + 1], J[j('neck') + 2]];
    const dy = J[j('head') + 1] - y0;
    const dz = J[j('head') + 2] - z0;
    const a = Math.atan2(dz, dy);
    const len = Math.hypot(dy, dz);
    const R = tiltX(P, a, y0, z0);
    neck = { cm: 0, y: y0 + len / 2 };
    for (let t = 0.1; t <= 0.9; t += 0.025) {
      const g = girth(R, tris, y0 + t * len) * 100;
      if (g > 0 && (!neck.cm || g < neck.cm)) neck = { cm: g, y: y0 + t * len };
    }
    neckAt = [neck.y, 0, a, y0, z0];
  }
  const navel = { cm: girth(P, tris, P[NAVEL * 3 + 1]) * 100, y: P[NAVEL * 3 + 1] };
  const waist = sex === 'male' ? navel : scan(0.55, 0.68, (a, b) => a < b);
  let back = Infinity; // hip: where the buttocks stand out furthest behind, seen from the side (the Navy site)
  let by = 0.5 * top;
  for (let v = 0; v < P.length; v += 3) if (Math.abs(P[v]) < 0.1 && P[v + 1] > 0.44 * top && P[v + 1] < 0.58 * top && P[v + 2] < back) { back = P[v + 2]; by = P[v + 1]; }
  const hip = { cm: girth(P, tris, by) * 100, y: by };
  let chest = { cm: 0, y: 0.72 * top };
  for (let f = 0.66, last = 0; f <= 0.76; f += 0.004) { // up to where the arms join the slice
    const g = girth(P, tris, f * top) * 100;
    if (last && g > last * 1.08) break;
    if (g > chest.cm) chest = { cm: g, y: f * top };
    last = g;
  }
  const out = { neck: neck.cm, chest: chest.cm, waist: waist.cm, navel: navel.cm, hip: hip.cm, at: { neck: neckAt, chest: [chest.y, 0], waist: [waist.y, 0], hip: [hip.y, 0] } };
  if (J) {
    const hx = J[j('hip.L')];
    const hy = J[j('hip.L') + 1];
    const ky = J[j('knee.L') + 1];
    let y = hy - 0.35 * (hy - ky); // legs that never part
    for (let yy = hy, last = 0; yy > hy - 0.6 * (hy - ky); yy -= 0.005) {
      const g = ring(P, tris, yy, hx, 0.04).per;
      if (last && g < last * 0.75) { y = yy - 0.02; break; }
      last = g;
    }
    out.thigh = ring(P, tris, y, hx, 0.04).per * 100;
    out.at.thigh = [y, hx];
  }
  return out;
}

/** P turned about the x axis through (y0, z0) by a (radians): a level slice of the copy is a slice of P tilted forward by a. */
function tiltX(P, a, y0, z0) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const R = new Float32Array(P.length);
  for (let v = 0; v < P.length; v += 3) {
    const y = P[v + 1] - y0;
    const z = P[v + 2] - z0;
    R[v] = P[v];
    R[v + 1] = y0 + y * c + z * s;
    R[v + 2] = z0 - y * s + z * c;
  }
  return R;
}
/** The tape loop of site at (from measure) on the body P: the trunk around its midline, a thigh around x, the neck square to its axis. */
export const tapeRing = (P, tris, [y, x, a, y0, z0]) => (a ? ring(tiltX(P, a, y0, z0), tris, y) : ring(P, tris, y, x, x ? 0.04 : 0.15));

/** US Navy circumference method (Hodgdon & Beckett 1984, DoDI 1308.3), inputs in cm. */
export function navyBF(sex, heightCm, neckCm, waistCm, hipCm) {
  const lg = (cm) => Math.log10(cm / 2.54);
  return sex === 'male'
    ? 86.01 * lg(waistCm - neckCm) - 70.041 * lg(heightCm) + 36.76
    : 163.205 * lg(waistCm + hipCm - neckCm) - 97.684 * lg(heightCm) - 78.387;
}
/**
 * Body fat % from the tape (cm): the mean of the US Navy formula and RFM
 * (Woolcott and Bergman 2018), the pair the body shapes are measured to fit.
 * g: neck, waist, hip and navel (RFM's waist is at the navel).
 */
export function tapeBF(sex, heightCm, g) {
  const rfm = (sex === 'male' ? 64 : 76) - 20 * (heightCm / g.navel);
  return (navyBF(sex, heightCm, g.neck, g.waist, g.hip) + rfm) / 2;
}
