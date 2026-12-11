// Muscle groups on the skin: the 17 of the FORTIVS catalogue, each a region of
// the mesh's vertices. A vertex belongs to the muscle under it by the bone that
// moves it (MakeHuman's skin weights), the way its surface faces and where it
// sits against the joints, all read once on the rest A-pose: vertex ids are the
// same in every body, so the regions hold for any height, weight or pose.
import { JOINTS, BONES } from './shape.js';

/** id → Bulgarian name, in the order the legend lists them. */
export const MUSCLES = {
  chest: 'гърди',
  front_delts: 'предно рамо',
  side_delts: 'средно рамо',
  rear_delts: 'задно рамо',
  traps: 'трапец',
  lats: 'широк гръбен',
  lower_back: 'изправители на гърба',
  abs: 'прав коремен',
  obliques: 'коси коремни',
  biceps: 'бицепс',
  triceps: 'трицепс',
  forearms: 'предмишници',
  glutes: 'седалище',
  quads: 'четириглав бедрен',
  hamstrings: 'задно бедро',
  adductors: 'привеждащи бедрото',
  calves: 'прасци',
};
const IDS = Object.keys(MUSCLES);
const NONE = 255;

/**
 * The muscle under each vertex (an index into MUSCLES' ids, 255 for none: head,
 * hands, feet, joints' creases) on a rest body: P and N in metres (feet on y = 0,
 * +x the body's left, +z forward), J its joints, skin MakeHuman's influences.
 */
export function muscleLabels(P, N, J, skin) {
  const n = P.length / 3;
  const j = (name) => {
    const i = JOINTS.findIndex(([m]) => m === name) * 3;
    return [J[i], J[i + 1], J[i + 2]];
  };
  const chest = j('chest');
  const neck = j('neck');
  const hips = j('hips');
  const L = { shoulder: j('shoulder.L'), elbow: j('elbow.L'), hip: j('hip.L'), knee: j('knee.L'), ankle: j('ankle.L') };
  const out = new Uint8Array(n).fill(NONE);
  const id = Object.fromEntries(IDS.map((m, k) => [m, k]));
  /** Where p lies along a segment from a to b (0 at a, 1 at b), and its distance off the line. */
  const along = (p, a, b) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    return ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / l2;
  };
  for (let v = 0; v < n; v++) {
    let k = v * 4;
    for (let q = k + 1; q < v * 4 + 4; q++) if (skin.weight[q] > skin.weight[k]) k = q;
    const [bone] = BONES[skin.index[k]];
    const side = P[v * 3] >= 0 ? 1 : -1;
    // Mirrored onto the left: x outward, the normal's x outward.
    const p = [P[v * 3] * side, P[v * 3 + 1], P[v * 3 + 2]];
    const nx = N[v * 3] * side;
    const ny = N[v * 3 + 1];
    const nz = N[v * 3 + 2];
    const base = bone.split('.')[0];
    let m = null;
    if (base === 'forearm') m = 'forearms';
    else if (base === 'upperarm') {
      const t = along(p, L.shoulder, L.elbow);
      // up and out of the arm's line: the cap of the shoulder
      const a = [L.elbow[0] - L.shoulder[0], L.elbow[1] - L.shoulder[1]];
      const al = Math.hypot(...a);
      const out2 = (nx * -a[1] + ny * a[0]) / al; // the normal toward the arm's upper-outer side
      if (t < 0.42 && out2 > -0.25) m = nz > 0.35 ? 'front_delts' : nz < -0.35 ? 'rear_delts' : 'side_delts';
      else m = nz > 0 ? 'biceps' : 'triceps';
    } else if (base === 'clavicle') {
      if (nz < -0.15 || ny > 0.6) m = 'traps';
      else if (p[0] < L.shoulder[0] * 0.8 && nz > 0.3) m = 'chest';
      else m = nz > 0.25 ? 'front_delts' : 'side_delts';
    } else if (base === 'chest') {
      const up = (p[1] - chest[1]) / (neck[1] - chest[1]); // 0 at the chest joint, 1 at the neck
      if (nz > 0.25) m = up > 0.05 && p[0] < L.shoulder[0] * 0.95 ? 'chest' : p[0] < 0.08 ? 'abs' : 'lats';
      else if (nz < -0.2) m = up > 0.6 || (p[0] < 0.07 && up > 0.25) ? 'traps' : 'lats';
      else m = up > 0.75 ? 'side_delts' : 'lats';
    } else if (base === 'spine') {
      if (nz > 0.35) m = p[0] < 0.075 ? 'abs' : 'obliques';
      else if (nz < -0.3) m = p[0] < 0.06 ? 'lower_back' : 'lats';
      else m = 'obliques';
    } else if (base === 'hips') {
      const crest = hips[1] + 0.035;
      if (nz < -0.15) m = p[1] < crest ? 'glutes' : p[0] < 0.07 ? 'lower_back' : 'obliques';
      else if (nx > 0.6) m = p[1] < crest ? 'glutes' : 'obliques';
      else if (nz > 0.3 && p[0] < 0.08 && p[1] > L.hip[1] + 0.03) m = 'abs';
    } else if (base === 'thigh') {
      const t = along(p, L.hip, L.knee);
      if (nx < -0.45 && t < 0.75) m = 'adductors';
      else if (nz < -0.25) m = p[1] > L.hip[1] - 0.07 ? 'glutes' : t < 0.92 ? 'hamstrings' : null;
      else if (t < 0.9) m = 'quads';
    } else if (base === 'shin') {
      const t = along(p, L.knee, L.ankle);
      if (nz < 0.05 && t > 0.08 && t < 0.78 && !(nz > -0.2 && Math.abs(nx) < 0.5)) m = 'calves';
    } else if (base === 'neck') {
      if (nz < -0.2 || (Math.abs(nx) > 0.5 && nz < 0.3)) m = 'traps';
    }
    if (m) out[v] = id[m];
  }
  return out;
}

/** Vertex neighbours, for softening a region's edge. */
export function neighbours(tris, n) {
  const sets = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < tris.length; t += 3)
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) if (a !== b) sets[tris[t + a]].add(tris[t + b]);
  return sets.map((s) => Uint32Array.from(s));
}

/**
 * How strongly each vertex shows muscles ms (ids → strength 0…1): the region's
 * own vertices at their strength, its edge softened over a few rings of
 * neighbours so the colour fades instead of stepping.
 */
export function tint(labels, nb, ms) {
  const n = labels.length;
  let a = new Float32Array(n);
  for (let v = 0; v < n; v++) {
    const m = labels[v] === NONE ? null : IDS[labels[v]];
    if (m && ms[m]) a[v] = ms[m];
  }
  for (let pass = 0; pass < 3; pass++) {
    const b = new Float32Array(n);
    for (let v = 0; v < n; v++) {
      let s = a[v] * 2;
      for (const u of nb[v]) s += a[u];
      b[v] = s / (nb[v].length + 2);
    }
    a = b;
  }
  return a;
}
