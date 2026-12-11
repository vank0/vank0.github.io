// Posable skeleton for one body, held to the ranges a real body has.
// Bones sit at the solved joints with axis-aligned rest frames, so a pose is
// plain local rotations that carry over between bodies. Every change passes
// limit(): elbows, knees and finger joints are hinges with clinical flexion
// ranges; every other joint keeps its bone inside an anatomical cone and a
// twist range (AAOS 1965, Soucie 2011, Hume 1990). Fingers curl the way real
// ones do: the end joint follows the middle one (DIP ≈ 2/3 PIP). Then the pelvis
// shifts to keep the centre of mass (de Leva 1996 segment masses) over the feet,
// and the body drops or rises until its lowest point is on the floor. No part
// may pass through another: arms are turned out of the body, anything else
// stops where it touched.
import * as THREE from 'three';
import { BONES, JOINTS, FINGERS } from './shape.js';

const V3 = THREE.Vector3;
const Q = THREE.Quaternion;
const RAD = Math.PI / 180;
const SIDES = ['L', 'R'];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const BI = Object.fromEntries(BONES.map(([b], i) => [b, i]));
export const JI = Object.fromEntries(JOINTS.map(([j], i) => [j, i]));
/** Per joint: [bone it rides on, at that bone's tail?] (a joint heads one bone, or ends a chain). */
const AT = JOINTS.map(([j]) => {
  const h = BONES.findIndex((b) => b[2] === j);
  return h >= 0 ? [h, false] : [BONES.findIndex((b) => b[3] === j), true];
});
const DIGIT = /^(thumb|index|middle|ring|pinky)\d/;
/** Finger joints, drawn only on a hand big enough on screen (the middle knuckle always shows: it bends the wrist). */
export const FINGER_JOINT = JOINTS.map(([j]) => DIGIT.test(j) && !j.startsWith('middle0'));
/** Lines to draw: [joint, joint, finger?]. Bones head → tail, plus parent → child where the child starts elsewhere (fingers fan out from the wrist). */
export const SEGMENTS = [];
BONES.forEach(([name, parent, head, tail]) => {
  const finger = DIGIT.test(name);
  if (tail) SEGMENTS.push([JI[head], JI[tail], finger]);
  const p = parent && BONES[BI[parent]];
  if (p && p[3] !== head) SEGMENTS.push([JI[p[0].startsWith('hand.') ? p[2] : p[3] ?? p[2]], JI[head], finger]);
});

const X = new V3(1, 0, 0);
const Y = new V3(0, 1, 0);
const Z = new V3(0, 0, 1);
const DOWN = new V3(0, -1, 0);
const BACK = new V3(0, 0, -1);
const ID = new Q();
const _a = new V3();
const _b = new V3();
const _c = new V3();
const _n = new V3();
const _m = new V3();
const _o = new V3();
const _t = new V3();
const _w = new V3();
const _q = new Q();
const _p = new Q();
const _s = new Q();

export function makeRig(mesh, n) {
  const bones = BONES.map(([name]) => Object.assign(new THREE.Bone(), { name }));
  BONES.forEach(([, parent], i) => (parent ? bones[BI[parent]] : mesh).add(bones[i]));
  return { mesh, bones, skeleton: new THREE.Skeleton(bones), rest: BONES.map(() => new V3()), tail: BONES.map(() => new V3()), lim: [], fingers: {}, soles: {}, scale: 1, posed: new Float32Array(n * 3) };
}

/** New body shape: bones to its joints (metres, body space), limits and volumes from its proportions, rest pose, rebind. */
export function setRest(rig, J, pos, idx, wt) {
  const at = (j) => new V3().fromArray(J, JI[j] * 3);
  BONES.forEach(([, parent, head, tail], i) => {
    rig.rest[i].copy(at(head));
    if (tail) rig.tail[i].copy(at(tail)).sub(rig.rest[i]);
    const b = rig.bones[i];
    b.position.copy(rig.rest[i]);
    if (parent) b.position.sub(rig.rest[BI[parent]]);
    b.quaternion.identity();
  });
  rig.tail[0].set(0, 0.1, 0); // the pelvis has no tail of its own
  rig.scale = at('top').y / 1.75;
  setLimits(rig, at);
  setColliders(rig, pos, idx, wt);
  rig.mesh.bind(rig.skeleton);
}

// ---- joint limits ----
/** Signed angle a → b about axis k. */
const angle = (a, b, k) => Math.atan2(k.dot(_t.crossVectors(a, b)), a.dot(b));

/**
 * Ball joint: the bone's direction (in its parent's frame) stays inside a cone
 * around c whose radius (degrees) is given at 8 headings, starting at h0 and
 * turning toward h90; its twist about itself stays in tw (degrees).
 */
function makeCone(r, c, h0, h90, radii, tw) {
  c = c.clone().normalize();
  const a0 = h0.clone().addScaledVector(c, -h0.dot(c)).normalize();
  const a1 = h90.clone().addScaledVector(c, -h90.dot(c)).addScaledVector(a0, -h90.dot(a0)).normalize();
  const rad = (psi) => {
    const x = (psi / (2 * Math.PI)) * 8;
    const k = Math.floor(x);
    return (radii[k % 8] + (radii[(k + 1) % 8] - radii[k % 8]) * (x - k)) * RAD;
  };
  // The boundary every 3°, for the nearest allowed direction.
  const pts = Array.from({ length: 120 }, (_, k) => {
    const psi = (k / 120) * 2 * Math.PI;
    const rho = rad(psi);
    return c.clone().multiplyScalar(Math.cos(rho)).addScaledVector(a0, Math.cos(psi) * Math.sin(rho)).addScaledVector(a1, Math.sin(psi) * Math.sin(rho));
  });
  return { r: r.clone().normalize(), c, a0, a1, rad, pts, tw: tw.map((x) => x * RAD) };
}

/** Hinge about k; the anatomical angle is measured from the parent bone's direction, flexion positive. tw: a turn about itself too (degrees). */
function makeHinge(r, k, parentDir, lo, hi, tw) {
  r = r.clone().normalize();
  const a0 = angle(parentDir, r, k);
  return { hinge: true, r, k, a0, lo: Math.min(lo * RAD, a0) - a0, hi: Math.max(hi * RAD, a0) - a0, tw: tw && tw.map((x) => x * RAD) }; // MakeHuman's rest pose stays allowed
}

function setLimits(rig, at) {
  const lim = (rig.lim = []);
  const dir = (b) => rig.tail[BI[b]].clone().normalize();
  const cone = (b, ...a) => (lim[BI[b]] = makeCone(dir(b), ...a));
  const hinge = (b, ...a) => (lim[BI[b]] = makeHinge(dir(b), ...a));
  // Trunk, neck and head: flexion forward first, then toward the side, backward, other side.
  cone('spine', dir('spine'), Z, X, [45, 38, 25, 20, 25, 20, 25, 38], [-10, 10]);
  cone('chest', dir('chest'), Z, X, [30, 25, 15, 12, 15, 12, 15, 25], [-35, 35]);
  cone('neck', dir('neck'), Z, X, [35, 35, 35, 37, 40, 37, 35, 35], [-45, 45]);
  cone('head', dir('head'), Z, X, [15, 12, 10, 15, 20, 15, 10, 12], [-35, 35]);
  for (const s of SIDES) {
    const m = s === 'L' ? 1 : -1;
    const b = (n) => `${n}.${s}`;
    const OUT = new V3(m, 0, 0);
    const tw = (lo, hi) => (m > 0 ? [lo, hi] : [-hi, -lo]); // + turns the limb inward on the left side
    cone(b('clavicle'), dir(b('clavicle')), Y, Z, [30, 25, 20, 12, 8, 12, 20, 25], [-15, 15]);
    // Shoulder from the arm hanging down: forward, forward-out, out, back-out, back, back-in, in, forward-in.
    cone(b('upperarm'), DOWN, Z, OUT, [172, 172, 172, 100, 60, 40, 15, 100], tw(-90, 70));
    // Pronation and supination (80° each, AAOS 1965) turn the radius about the forearm: half of it is
    // the forearm's own turn, half the hand's, so the skin twists at the elbow and the wrist alike
    // (linear blend skinning pinches a joint turned far about itself at one place).
    hinge(b('forearm'), new V3().crossVectors(dir(b('upperarm')), dir(b('forearm'))).normalize(), dir(b('upperarm')), -5, 150, tw(-40, 40));
    const radial = at(b('index0')).sub(at(b('pinky0'))).normalize();
    const palm = new V3().crossVectors(dir(b('hand')), radial).multiplyScalar(m).normalize();
    // Wrist from in line with the forearm: palmar flexion, toward the thumb, back, toward the little finger.
    cone(b('hand'), dir(b('forearm')), palm, radial, [75, 45, 20, 40, 65, 45, 30, 55], tw(-40, 40)); // its turn: the other half of pronation
    const wrist = at(b('wrist'));
    for (const f of FINGERS) {
      const [b1, b2, b3] = [1, 2, 3].map((p) => b(`${f}${p}`));
      const thumb = f === 'thumb';
      // Fingers curl toward the palm; the thumb folds across it, toward the little finger.
      const toward = thumb ? at(b('pinky0')).sub(at(b('thumb1'))) : palm.clone();
      const d1 = dir(b1);
      const k = new V3().crossVectors(thumb ? dir(b2) : d1, toward).normalize();
      const base = thumb ? 0 : angle(at(b(`${f}0`)).sub(wrist).normalize(), d1, k); // rest knuckle flexion
      if (thumb) cone(b1, d1, toward, palm, [45, 50, 60, 50, 40, 20, 10, 25], [-35, 35]);
      else cone(b1, d1, palm, radial, [90 - base / RAD, 30, 20, 20, 30 + base / RAD, 20, 20, 30], [-5, 5]);
      hinge(b2, k, d1, thumb ? -10 : 0, thumb ? 55 : 105);
      hinge(b3, k, dir(b2), thumb ? -15 : -5, thumb ? 80 : 85);
      const flexAxis = thumb ? new V3().crossVectors(d1, toward).normalize() : k;
      const spreadAxis = new V3().crossVectors(d1, thumb ? palm : radial).normalize();
      rig.fingers[b(f)] = { b: [BI[b1], BI[b2], BI[b3]], ratio: thumb ? 1.1 : 2 / 3, base, flexAxis, spreadAxis };
    }
    // Hip from the leg hanging down, same headings as the shoulder.
    cone(b('thigh'), DOWN, Z, OUT, [125, 110, 45, 35, 25, 20, 25, 90], tw(-45, 40));
    hinge(b('shin'), new V3().crossVectors(dir(b('shin')), BACK).normalize(), dir(b('thigh')), -3, 145);
    // Ankle: toes up (dorsiflexion), out, down (plantarflexion), in; twist is inversion/eversion.
    cone(b('foot'), dir(b('foot')), Y, OUT, [30, 25, 15, 25, 50, 35, 20, 25], tw(-30, 15));
    // The sole as four ground points in the foot's frame: heel and toe tip, each with its width.
    const ank = at(b('ankle'));
    const toe = at(b('toes'));
    const fwd = new V3(toe.x - ank.x, 0, toe.z - ank.z);
    const len = fwd.length();
    fwd.normalize();
    const side = new V3(fwd.z, 0, -fwd.x);
    const heel = ank.clone().addScaledVector(fwd, -0.3 * len).setY(0.01);
    const tip = toe.clone().setY(0.01);
    const foot = rig.rest[BI[b('foot')]];
    rig.soles[s] = [[heel, 0.03], [heel, -0.03], [tip, 0.045], [tip, -0.045]].map(([p, w]) => p.clone().addScaledVector(side, w * rig.scale).sub(foot));
  }
}

/** Nearest direction inside the cone (d itself when already inside). */
function coneClamp(L, d) {
  let psi = Math.atan2(d.dot(L.a1), d.dot(L.a0));
  if (psi < 0) psi += 2 * Math.PI;
  if (Math.acos(clamp(d.dot(L.c), -1, 1)) <= L.rad(psi)) return d;
  const P = L.pts;
  let best = 0;
  let bd = -2;
  for (let k = 0; k < P.length; k++) {
    const v = d.dot(P[k]);
    if (v > bd) { bd = v; best = k; }
  }
  _n.copy(P[best]);
  for (const o of [P.length - 1, 1]) {
    const a = P[best];
    const b = P[(best + o) % P.length];
    _m.crossVectors(a, b).normalize();
    _o.copy(d).addScaledVector(_m, -d.dot(_m)).normalize();
    if (_t.crossVectors(a, _o).dot(_m) >= 0 && _t.crossVectors(_o, b).dot(_m) >= 0 && d.dot(_o) > bd) { bd = d.dot(_o); _n.copy(_o); }
  }
  return _n;
}

/** The turn of q about the unit axis r (radians, −π…π): q's twist in a swing-twist split. */
function twistOf(q, r) {
  const t = 2 * Math.atan2(q.x * r.x + q.y * r.y + q.z * r.z, q.w);
  return Math.atan2(Math.sin(t), Math.cos(t));
}
/** A hinge's bend in q (radians from rest, unclamped): its bone's direction about the axis. */
function hingeOf(L, q) {
  const d = _b.copy(L.r).applyQuaternion(q);
  d.addScaledVector(L.k, -d.dot(L.k));
  return d.lengthSq() < 1e-12 ? 0 : angle(L.r, d, L.k);
}
/** Pulls bone i's local rotation into its joint's range. Returns whether it moved. */
export function limit(rig, i) {
  const L = rig.lim[i];
  if (!L) return false;
  const q = rig.bones[i].quaternion;
  if (L.hinge) {
    const th = hingeOf(L, q);
    _q.setFromAxisAngle(L.k, clamp(th, L.lo, L.hi));
    if (L.tw) _q.multiply(_p.setFromAxisAngle(L.r, clamp(twistOf(_s.setFromAxisAngle(L.k, th).invert().multiply(q), L.r), L.tw[0], L.tw[1])));
    const moved = 1 - Math.abs(_q.dot(q)) > 1e-9;
    q.copy(_q);
    return moved;
  }
  _a.copy(L.r).applyQuaternion(q);
  _s.setFromUnitVectors(L.r, _a);
  _p.copy(_s).invert().multiply(q); // what's left is a twist about the bone
  const t = twistOf(_p, L.r);
  const t2 = clamp(t, L.tw[0], L.tw[1]);
  const d = coneClamp(L, _a);
  if (t2 === t && d === _a) return false;
  q.setFromUnitVectors(L.r, d).multiply(_p.setFromAxisAngle(L.r, t2));
  return true;
}
export function limitAll(rig) {
  let moved = false;
  for (let i = 1; i < rig.bones.length; i++) moved = limit(rig, i) || moved;
  rig.mesh.updateMatrixWorld(true);
  return moved;
}

// ---- posing primitives (world space) ----
export function jointWorld(rig, j, out) {
  const [b, tail] = AT[j];
  return rig.bones[b].localToWorld(tail ? out.copy(rig.tail[b]) : out.set(0, 0, 0));
}

/** Swings bone i (keeping its twist) so its local vector v points at a world target, part way if amount < 1, then limits it. */
function aimVec(rig, i, v, target, amount = 1) {
  const bone = rig.bones[i];
  bone.getWorldPosition(_a);
  bone.getWorldQuaternion(_q);
  const cur = _b.copy(v).applyQuaternion(_q).normalize();
  const want = _c.copy(target).sub(_a);
  if (want.lengthSq() < 1e-12 || cur.lengthSq() < 1e-12) return;
  _s.setFromUnitVectors(cur, want.normalize());
  if (amount < 1) _s.slerp(ID, 1 - amount);
  bone.parent.getWorldQuaternion(_p);
  bone.quaternion.copy(_p.invert().multiply(_s.multiply(_q)));
  limit(rig, i);
  bone.updateMatrixWorld(true);
}
const aim = (rig, i, target, amount) => aimVec(rig, i, rig.tail[i], target, amount);

function setWorldQuat(rig, i, wq) {
  const b = rig.bones[i];
  b.parent.getWorldQuaternion(_p);
  b.quaternion.copy(_p.invert().multiply(wq));
  limit(rig, i);
  b.updateMatrixWorld(true);
}

/** Rotation taking the orthonormal pair (a1, a2) to (b1, b2). */
const _ma = new THREE.Matrix4();
const _mb = new THREE.Matrix4();
function triad(a1, a2, b1, b2, out) {
  _ma.makeBasis(a1, a2, new V3().crossVectors(a1, a2)).transpose();
  _mb.makeBasis(b1, b2, new V3().crossVectors(b1, b2));
  return out.setFromRotationMatrix(_mb.multiply(_ma));
}

/**
 * Upper bone U and its hinged child L toward world directions u and f: U turns
 * about itself so the hinge bends in their plane. A near-straight limb keeps its
 * twist instead, easing between the two from 8° to 25° of bend: a sliver of
 * bend is not worth turning a leg for, and a jump between them shows.
 */
function aimChain(rig, U, L, u, f) {
  const bu = rig.bones[U];
  aim(rig, U, bu.getWorldPosition(new V3()).add(u));
  const n = new V3().crossVectors(u, f);
  const sure = clamp((n.length() - Math.sin(8 * RAD)) / (Math.sin(25 * RAD) - Math.sin(8 * RAD)), 0, 1); // a slight bend shows its plane too unsteadily to turn by fully
  if (sure > 0) {
    const rU = rig.tail[U].clone().normalize();
    const k = rig.lim[L].k.clone().addScaledVector(rU, -rig.lim[L].k.dot(rU)).normalize();
    const G = triad(rU, k, u.clone().normalize(), n.normalize(), new Q());
    bu.parent.getWorldQuaternion(_p);
    bu.quaternion.slerp(_p.invert().multiply(G), sure);
    limit(rig, U);
    bu.updateMatrixWorld(true);
  }
  aim(rig, L, rig.bones[L].getWorldPosition(new V3()).add(f)); // the hinge keeps only what it can bend
}


/** Two-bone IK: the hinge (elbow, knee) bends just enough for the reach, then the upper bone turns the end onto the target. */
function reach(rig, U, L, T) {
  const H = rig.lim[L];
  const bl = rig.bones[L];
  const dist = rig.bones[U].getWorldPosition(_a).distanceTo(T);
  const W = (th) => _w.copy(rig.tail[L]).applyAxisAngle(H.k, th).add(bl.position); // end, in U's frame
  let a = Math.max(H.lo, -H.a0); // straight
  let b = H.hi;
  let th;
  if (W(a).length() <= dist) th = a;
  else if (W(b).length() >= dist) th = b;
  else {
    for (let it = 0; it < 30; it++) { const mid = (a + b) / 2; if (W(mid).length() > dist) a = mid; else b = mid; }
    th = (a + b) / 2;
  }
  const tw = H.tw ? twistOf(_q.setFromAxisAngle(H.k, hingeOf(H, bl.quaternion)).invert().multiply(bl.quaternion), H.r) : 0;
  bl.quaternion.setFromAxisAngle(H.k, th).multiply(_q.setFromAxisAngle(H.r, tw)); // the forearm keeps its turn
  const end = W(th).clone();
  for (let it = 0; it < 3; it++) aimVec(rig, U, end, T); // the shoulder or hip limit may hold it short
}

/** Finger chain to a target: one curl bends the middle joint, the end joint follows it, the knuckle aims. */
function curl(rig, F, T) {
  const [b1, b2, b3] = F.b;
  const L2 = rig.lim[b2];
  const L3 = rig.lim[b3];
  const end = (c) => {
    const c3 = clamp(F.ratio * (c + L2.a0), L3.lo + L3.a0, L3.hi + L3.a0) - L3.a0;
    _w.copy(rig.tail[b3]).applyAxisAngle(L3.k, c3).add(rig.bones[b3].position);
    return [_w.applyAxisAngle(L2.k, c).add(rig.bones[b2].position), c3];
  };
  const dist = rig.bones[b1].getWorldPosition(_a).distanceTo(T);
  let a = Math.max(L2.lo, -L2.a0);
  let b = L2.hi;
  let c;
  if (end(a)[0].length() <= dist) c = a;
  else if (end(b)[0].length() >= dist) c = b;
  else {
    for (let it = 0; it < 24; it++) { const mid = (a + b) / 2; if (end(mid)[0].length() > dist) a = mid; else b = mid; }
    c = (a + b) / 2;
  }
  const [v, c3] = end(c);
  const tip = v.clone();
  rig.bones[b2].quaternion.setFromAxisAngle(L2.k, c);
  rig.bones[b3].quaternion.setFromAxisAngle(L3.k, c3);
  for (let it = 0; it < 3; it++) aimVec(rig, b1, tip, T);
}

// Hand shapes: per finger [knuckle flexion, spread toward the thumb, middle-joint curl] in degrees;
// for the thumb [fold across the palm, lift off the palm, curl], from its rest position.
const HANDS = {
  open: { thumb: [-12, 8, 0], index: [0, 6, 0], middle: [0, 0, 0], ring: [0, -5, 0], pinky: [0, -10, 0] },
  relaxed: { thumb: [6, 4, 14], index: [18, 0, 22], middle: [24, 0, 30], ring: [30, 0, 36], pinky: [36, 0, 42] },
  fist: { thumb: [30, 12, 45], index: [85, 0, 100], middle: [88, 0, 100], ring: [88, 0, 100], pinky: [86, 0, 100] },
};
function shapeHand(rig, s, shape) {
  const H = typeof shape === 'string' ? HANDS[shape] : shape;
  for (const f of FINGERS) {
    const F = rig.fingers[`${f}.${s}`];
    const [b1, b2, b3] = F.b;
    if (shape === 'rest') { for (const i of F.b) rig.bones[i].quaternion.identity(); continue; }
    const [flex, spread, c] = H[f].map((x) => x * RAD);
    rig.bones[b1].quaternion.setFromAxisAngle(F.spreadAxis, spread).multiply(_q.setFromAxisAngle(F.flexAxis, flex - F.base));
    const L2 = rig.lim[b2];
    const L3 = rig.lim[b3];
    rig.bones[b2].quaternion.setFromAxisAngle(L2.k, c - L2.a0);
    rig.bones[b3].quaternion.setFromAxisAngle(L3.k, F.ratio * c - L3.a0);
    for (const i of F.b) limit(rig, i);
  }
  rig.mesh.updateMatrixWorld(true);
}

// ---- self-collision ----
// Every bone with a body of its own keeps a volume: its rest skin cut in 2.5 cm
// slices across the bone, each slice an outline of 16 radii round its centre.
// Arms and legs also carry a sample of their skin, posed the way the mesh is.
// A sample point inside another part's volume is one part passing through
// another: an arm turns out of it at the shoulder; legs and trunk stop where
// they touched.
const SLICE = 0.025;
const DIRS = 16;
const TOL = 0.008; // soft tissue gives: this deep still counts as touching
/** 0 trunk and head, 1 left arm, 2 right arm, 3 left leg, 4 right leg. */
const PART = BONES.map(([n]) => (!n.includes('.') ? 0 : (/^(thigh|shin|foot)/.test(n) ? 3 : 1) + (n.endsWith('.R') ? 1 : 0)));
/** The parts each part's skin stays out of: arms out of everything, legs out of the trunk and each other. */
const HITS = [[], [0, 2, 3, 4], [0, 1, 3, 4], [0, 4], [0, 3]].map((h) => new Set(h));
const VOLUME = new Set(['hips', 'spine', 'chest', 'neck', 'head', 'upperarm', 'forearm', 'hand', 'thigh', 'shin', 'foot']);
/** Skin samples per bone: [from where along it, how many]. Near the shoulder and hip the skin joins the trunk anyway. */
const SAMPLE = { upperarm: [0.5, 32], forearm: [0, 40], hand: [0, 24], thigh: [0.35, 40], shin: [0, 40], foot: [0, 24] };

function setColliders(rig, pos, idx, wt) {
  const own = BONES.map(() => []);
  for (let v = 0; v < pos.length / 3; v++) {
    let k = v * 4;
    for (let j = k + 1; j < v * 4 + 4; j++) if (wt[j] > wt[k]) k = j;
    own[idx[k]].push(v);
  }
  rig.skin = { pos, idx, wt };
  rig.vols = [];
  const sv = [];
  const sp = [];
  const sb = [];
  BONES.forEach(([name], i) => {
    const base = name.split('.')[0];
    const take = DIGIT.test(name) ? [0, 6] : SAMPLE[base];
    if (!VOLUME.has(base) && !take) return;
    const toSlice = new Q().setFromUnitVectors(PART[i] ? rig.tail[i].clone().normalize() : Y, Y); // the trunk in level slices, limbs across
    const P = own[i].map((v) => new V3().fromArray(pos, v * 3).sub(rig.rest[i]).applyQuaternion(toSlice));
    if (take) {
      const ok = own[i].filter((_, k) => P[k].y >= take[0] * rig.tail[i].length());
      const step = Math.max(1, Math.ceil(ok.length / take[1]));
      for (let k = 0; k < ok.length; k += step) { sv.push(ok[k]); sp.push(PART[i]); sb.push(i); }
    }
    if (!VOLUME.has(base) || P.length < 12) return;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const p of P) { y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const n = Math.max(1, Math.ceil((y1 - y0) / SLICE));
    const at = (p) => Math.min(n - 1, Math.floor((p.y - y0) / SLICE));
    const cx = new Float32Array(n);
    const cz = new Float32Array(n);
    const cnt = new Float32Array(n);
    for (const p of P) { const s = at(p); cx[s] += p.x; cz[s] += p.z; cnt[s]++; }
    for (let s = 0; s < n; s++) if (cnt[s]) { cx[s] /= cnt[s]; cz[s] /= cnt[s]; }
    const R = new Float32Array(n * DIRS);
    for (const p of P) {
      const s = at(p);
      const k = Math.round((Math.atan2(p.z - cz[s], p.x - cx[s]) / (2 * Math.PI)) * DIRS + DIRS) % DIRS;
      R[s * DIRS + k] = Math.max(R[s * DIRS + k], Math.hypot(p.x - cx[s], p.z - cz[s]));
    }
    for (let s = 0; s < n; s++) { // a direction with no vertex takes its neighbours' radii; a slice of under 6 is none
      const r = R.subarray(s * DIRS, (s + 1) * DIRS);
      const got = Array.from(r);
      if (cnt[s] < 6 || !got.some(Boolean)) { r.fill(0); continue; }
      for (let k = 0; k < DIRS; k++) {
        if (got[k]) continue;
        let a = 1;
        let b = 1;
        while (!got[(k - a + DIRS) % DIRS]) a++;
        while (!got[(k + b) % DIRS]) b++;
        r[k] = (got[(k - a + DIRS) % DIRS] * b + got[(k + b) % DIRS] * a) / (a + b);
      }
    }
    rig.vols.push({ i, part: PART[i], y0, n, cx, cz, R, rot: new THREE.Matrix4().makeRotationFromQuaternion(toSlice), back: toSlice.clone().invert(), m: new THREE.Matrix4() });
  });
  rig.sv = Int32Array.from(sv);
  rig.sp = Uint8Array.from(sp);
  rig.sb = Uint8Array.from(sb);
}

/** The upper arm lies against the chest wall below the armpit: flesh pressed there, not passed through. */
const ARMPIT = (i, v) => v === BI.chest && (i === BI['upperarm.L'] || i === BI['upperarm.R']);
/** How far each part's skin is inside each other part (beyond touching; row: skin, column: volume), and each part's deepest point. */
const SK = BONES.map(() => new THREE.Matrix4());
const _u = new V3();
export function contacts(rig) {
  rig.mesh.updateMatrixWorld(true);
  const { pos, idx, wt } = rig.skin;
  rig.bones.forEach((b, i) => SK[i].multiplyMatrices(b.matrixWorld, _tm.makeTranslation(-rig.rest[i].x, -rig.rest[i].y, -rig.rest[i].z)));
  for (const V of rig.vols) V.m.copy(rig.bones[V.i].matrixWorld).invert().premultiply(V.rot);
  const pair = new Float32Array(25);
  const deep = [];
  for (let s = 0; s < rig.sv.length; s++) {
    const v = rig.sv[s];
    const part = rig.sp[s];
    _u.set(0, 0, 0);
    for (let k = v * 4; k < v * 4 + 4; k++) if (wt[k]) _u.addScaledVector(_w.fromArray(pos, v * 3).applyMatrix4(SK[idx[k]]), wt[k] / 255);
    for (const V of rig.vols) {
      if (!HITS[part].has(V.part) || (V.i === 0 && part > 2) || ARMPIT(rig.sb[s], V.i)) continue; // a leg starts at the pelvis
      _o.copy(_u).applyMatrix4(V.m);
      const sl = Math.floor((_o.y - V.y0) / SLICE);
      if (sl < 0 || sl >= V.n) continue;
      const dx = _o.x - V.cx[sl];
      const dz = _o.z - V.cz[sl];
      const x = ((Math.atan2(dz, dx) / (2 * Math.PI)) * DIRS + DIRS) % DIRS;
      const k = Math.floor(x);
      const r = Math.hypot(dx, dz);
      const d = V.R[sl * DIRS + k] * (k + 1 - x) + V.R[sl * DIRS + ((k + 1) % DIRS)] * (x - k) - r;
      if (d <= 0) continue;
      pair[part * 5 + V.part] = Math.max(pair[part * 5 + V.part], d - TOL);
      if (!deep[part] || d > deep[part].d) {
        const n = r > 1e-6 ? new V3(dx / r, 0, dz / r) : new V3(1, 0, 0);
        deep[part] = { d, p: _u.clone(), n: n.applyQuaternion(V.back).applyQuaternion(rig.bones[V.i].getWorldQuaternion(new Q())), skin: rig.sb[s], into: V.i };
      }
    }
  }
  return { pair, deep };
}

/** Turns each arm, at the shoulder, out of whatever it went into. */
function pushArms(rig) {
  for (let it = 0; it < 12; it++) {
    const { deep } = contacts(rig);
    let moved = false;
    for (const part of [1, 2]) {
      const c = deep[part];
      if (!c || c.d <= TOL) continue;
      const i = BI[`upperarm.${part === 1 ? 'L' : 'R'}`];
      aimVec(rig, i, rig.bones[i].worldToLocal(c.p.clone()), c.p.clone().addScaledVector(c.n, c.d - TOL / 2));
      moved = true;
    }
    if (!moved) return;
  }
}

/** Pelvis and legs, trunk, left arm, right arm: the groups a change is checked in. */
const GROUP = BONES.map((_, i) => (i === 0 || PART[i] > 2 ? 0 : PART[i] === 0 ? 1 : PART[i] + 1));
const NB = BONES.length;
function snap(rig) {
  const s = new Float64Array(NB * 4 + 3);
  rig.bones.forEach((b, i) => b.quaternion.toArray(s, i * 4));
  rig.bones[0].position.toArray(s, NB * 4);
  return s;
}
/** Group g (or all, g = -1) a fraction f of the way from pose A to pose B. */
function blend(rig, A, B, g, f) {
  rig.bones.forEach((b, i) => { if (g < 0 || GROUP[i] === g) b.quaternion.slerpQuaternions(_q.fromArray(A, i * 4), _p.fromArray(B, i * 4), f); });
  if (g <= 0) rig.bones[0].position.fromArray(A, NB * 4).lerp(_a.fromArray(B, NB * 4), f);
  rig.mesh.updateMatrixWorld(true);
}
const same = (A, B, g) => A.every((x, k) => x === B[k] || (k < NB * 4 ? GROUP[k >> 2] !== g : g !== 0));
/**
 * The rig holds a new pose that came from pose A. Group by group it is kept
 * unless it pushes something deeper into the body than A did; such a group
 * goes only as far as it can.
 */
function guard(rig, A) {
  const B = snap(rig);
  blend(rig, A, B, -1, 0);
  const P0 = contacts(rig).pair;
  const deeper = () => contacts(rig).pair.some((e, k) => e > P0[k] + 1e-4);
  // The arms first: turned out of the way (pushArms), they let the back or a leg move past them.
  for (const g of [2, 3, 0, 1]) {
    if (same(A, B, g)) continue;
    blend(rig, A, B, g, 1);
    if (!deeper()) continue;
    let lo = 0;
    let hi = 1;
    for (let it = 0; it < 7; it++) {
      const m = (lo + hi) / 2;
      blend(rig, A, B, g, m);
      if (deeper()) hi = m;
      else lo = m;
    }
    blend(rig, A, B, g, lo);
  }
}
/** The turn about the vertical in a pelvis rotation; the rest of it is lean. */
const yawOf = (q) => new Q(0, q.y, 0, q.w).normalize();
function toRest(rig) {
  rig.bones.forEach((b) => b.quaternion.identity());
  rig.bones[0].position.copy(rig.rest[0]);
  rig.mesh.updateMatrixWorld(true);
}
/**
 * A pose set all at once (preset, saved, copied, or the body changed under
 * it): arms out of the body, the rest as far from standing as this body lets
 * it, and no further than it can stay balanced in (a heavy body squats less deep).
 * Given the pose it moved on from (a camera frame), as far from that one instead.
 */
function allow(rig, from) {
  pushArms(rig);
  const B = snap(rig);
  let A = from; // a moving body gives up only this frame's move, never jumping back toward standing
  if (!A) {
    const yaw = yawOf(rig.bones[0].quaternion);
    toRest(rig);
    rig.bones[0].quaternion.copy(yaw); // which way the body faces is not part of the pose to give up
    rig.mesh.updateMatrixWorld(true);
    pushArms(rig);
    A = snap(rig);
  }
  blend(rig, A, B, -1, 1);
  guard(rig, A);
  const C = snap(rig);
  balance(rig);
  if (standing(rig)) return;
  let lo = 0;
  let hi = 1;
  for (let it = 0; it < 7; it++) {
    const m = (lo + hi) / 2;
    blend(rig, A, C, -1, m);
    balance(rig);
    if (standing(rig)) lo = m;
    else hi = m;
  }
  blend(rig, A, C, -1, lo);
  balance(rig);
}
/** Hand shape ('rest', 'open', 'relaxed', 'fist') for side s. */
export function setHand(rig, s, shape) {
  const A = snap(rig);
  shapeHand(rig, s, shape);
  pushArms(rig);
  guard(rig, A);
}

/**
 * Scapulohumeral rhythm: past 30° of arm elevation the shoulder girdle rises
 * with the arm, about a quarter as much, up to 30° (Inman 1944, Ludewig 2009).
 * The upper arm keeps its direction; below 30° a shrug set by hand stays.
 */
function rhythm(rig, s) {
  const ci = BI[`clavicle.${s}`];
  const ui = BI[`upperarm.${s}`];
  rig.mesh.updateMatrixWorld(true);
  const keep = rig.bones[ui].getWorldQuaternion(new Q());
  const down = DOWN.clone().applyQuaternion(rig.bones[BI.chest].getWorldQuaternion(_q));
  const e = Math.acos(clamp(rig.tail[ui].clone().normalize().applyQuaternion(keep).dot(down), -1, 1));
  if (e < 30 * RAD) return;
  rig.bones[ci].quaternion.setFromAxisAngle(Z, (s === 'L' ? 1 : -1) * Math.min(30 * RAD, (e - 30 * RAD) / 4));
  limit(rig, ci);
  rig.bones[ci].updateMatrixWorld(true);
  setWorldQuat(rig, ui, keep);
}

/** What dragging each joint does. ctx holds the feet as they were when the drag began. */
const keepFeet = (rig, ctx) => SIDES.forEach((s, k) => setWorldQuat(rig, BI[`foot.${s}`], ctx.feet[k]));
const ACT = {
  top: (r, T) => { aim(r, BI.neck, T, 0.4); aim(r, BI.head, T); },
  neck: (r, T) => { aim(r, BI.spine, T, 0.5); aim(r, BI.chest, T); },
  hips: (r, T, ctx) => {
    // The pelvis moves; the legs reach back to where the ankles were (squats, weight shifts).
    r.bones[0].position.copy(r.mesh.worldToLocal(T.clone()));
    r.bones[0].updateMatrixWorld(true);
    SIDES.forEach((s, k) => reach(r, BI[`thigh.${s}`], BI[`shin.${s}`], ctx.ankles[k]));
    keepFeet(r, ctx);
  },
};
for (const s of SIDES) {
  ACT[`shoulder.${s}`] = (r, T) => aim(r, BI[`clavicle.${s}`], T);
  ACT[`elbow.${s}`] = (r, T) => { aim(r, BI[`upperarm.${s}`], T); rhythm(r, s); aim(r, BI[`upperarm.${s}`], T); };
  ACT[`wrist.${s}`] = (r, T) => { reach(r, BI[`upperarm.${s}`], BI[`forearm.${s}`], T); rhythm(r, s); reach(r, BI[`upperarm.${s}`], BI[`forearm.${s}`], T); };
  ACT[`middle0.${s}`] = (r, T) => aim(r, BI[`hand.${s}`], T);
  for (const f of FINGERS) ACT[`${f}3.${s}`] = (r, T) => curl(r, r.fingers[`${f}.${s}`], T);
  ACT[`knee.${s}`] = (r, T, ctx) => { aim(r, BI[`thigh.${s}`], T); keepFeet(r, ctx); };
  ACT[`ankle.${s}`] = (r, T, ctx) => { reach(r, BI[`thigh.${s}`], BI[`shin.${s}`], T); keepFeet(r, ctx); };
  ACT[`toes.${s}`] = (r, T) => aim(r, BI[`foot.${s}`], T);
}
/** Joint indices you can drag. */
export const HANDLES = new Set(Object.keys(ACT).map((j) => JI[j]));

export function dragStart(rig) {
  rig.mesh.updateMatrixWorld(true);
  return {
    feet: SIDES.map((s) => rig.bones[BI[`foot.${s}`]].getWorldQuaternion(new Q())),
    ankles: SIDES.map((s) => jointWorld(rig, JI[`ankle.${s}`], new V3())),
  };
}
/** Moves joint j toward world point T. A step the body could not hold (falls over, or the balance pushes one part into another) is not taken. */
export function dragTo(rig, j, T, ctx) {
  const A = snap(rig);
  const P0 = contacts(rig).pair;
  ACT[JOINTS[j][0]](rig, T, ctx);
  return keepUp(rig, A, P0);
}
/** After a change from pose A (contacts P0): arms out of the body, nothing pushed deeper, ranges, shoulder rhythm, balance; undone if the body cannot hold it. */
function keepUp(rig, A, P0) {
  pushArms(rig);
  guard(rig, A);
  limitAll(rig);
  for (const s of SIDES) rhythm(rig, s);
  balance(rig);
  if (standing(rig) && contacts(rig).pair.every((e, k) => e <= P0[k] + 2e-3)) return true;
  blend(rig, A, A, -1, 0);
  return false;
}

// ---- a joint turned by hand: its movements as angles ----
// A ball joint's swing reads as degrees toward its cone's first heading (flex:
// forward, toward the palm, toes up) and its second (side: out, toward the
// thumb; the body's left for the back and head), its turn about itself as
// twist (+ inward for a limb, to the left for the back and head); a hinge's as
// bend. The neck and back spread a movement over their two bones by their
// ranges; the forearm's turn (pronation +) is the forearm's and the hand's,
// half each (setLimits). The shoulder reads against the chest, as a goniometer
// does: the shoulder girdle rides along by the rhythm. A right limb reads like
// a left one.
export const JOINT_MOVES = {
  head: { bones: ['neck', 'head'], moves: ['flex', 'side', 'twist'] },
  back: { bones: ['spine', 'chest'], moves: ['flex', 'side', 'twist'] },
};
for (const s of SIDES) {
  Object.assign(JOINT_MOVES, {
    [`shoulder.${s}`]: { bones: [`upperarm.${s}`], ref: 'chest', moves: ['flex', 'side', 'twist'] },
    [`elbow.${s}`]: { bones: [`forearm.${s}`], moves: ['bend'] },
    [`wrist.${s}`]: { bones: [`hand.${s}`], moves: ['flex', 'side', 'turn'] },
    [`hip.${s}`]: { bones: [`thigh.${s}`], moves: ['flex', 'side', 'twist'] },
    [`knee.${s}`]: { bones: [`shin.${s}`], moves: ['bend'] },
    [`ankle.${s}`]: { bones: [`foot.${s}`], moves: ['flex', 'side', 'twist'] },
  });
}
/** Bone i's turn against the frame it is read in: its parent's, or ref's (the chest for an upper arm). */
function relQ(rig, i, ref) {
  if (!ref) return rig.bones[i].quaternion.clone();
  return rig.bones[BI[ref]].getWorldQuaternion(new Q()).invert().multiply(rig.bones[i].getWorldQuaternion(new Q()));
}
/** Bone i's movements, degrees: flex, side and twist for a ball joint, bend and twist for a hinge. */
function anglesOf(rig, i, ref) {
  const L = rig.lim[i];
  const q = relQ(rig, i, ref);
  if (L.hinge) {
    const th = hingeOf(L, q);
    return { bend: (th + L.a0) / RAD, twist: L.tw ? twistOf(new Q().setFromAxisAngle(L.k, th).invert().multiply(q), L.r) / RAD : 0 };
  }
  const d = L.r.clone().applyQuaternion(q);
  const rho = Math.acos(clamp(d.dot(L.c), -1, 1));
  const x = d.dot(L.a0);
  const y = d.dot(L.a1);
  const k = Math.hypot(x, y) || 1;
  return { flex: (rho * x) / k / RAD, side: (rho * y) / k / RAD, twist: twistOf(new Q().setFromUnitVectors(L.r, d).invert().multiply(q), L.r) / RAD };
}
function setAngles(rig, i, ref, a) {
  const L = rig.lim[i];
  const q = new Q();
  if (L.hinge) q.setFromAxisAngle(L.k, a.bend * RAD - L.a0);
  else {
    const rho = Math.hypot(a.flex, a.side) * RAD;
    const d = L.c.clone();
    if (rho > 1e-9) d.multiplyScalar(Math.cos(rho)).addScaledVector(L.a0, (Math.sin(rho) * a.flex * RAD) / rho).addScaledVector(L.a1, (Math.sin(rho) * a.side * RAD) / rho);
    q.setFromUnitVectors(L.r, d);
  }
  q.multiply(new Q().setFromAxisAngle(L.r, (a.twist || 0) * RAD));
  if (ref) setWorldQuat(rig, i, rig.bones[BI[ref]].getWorldQuaternion(new Q()).multiply(q));
  else setWorldQuat(rig, i, rig.bones[i].parent.getWorldQuaternion(new Q()).multiply(q));
}
/** Bone i's range of movement m, degrees: a pure swing toward either heading, a twist, a bend. */
function rangeOf(L, m) {
  if (m === 'bend') return [(L.lo + L.a0) / RAD, (L.hi + L.a0) / RAD];
  if (m === 'twist') return L.tw ? [L.tw[0] / RAD, L.tw[1] / RAD] : [0, 0];
  const [back, toward] = m === 'flex' ? [Math.PI, 0] : [1.5 * Math.PI, 0.5 * Math.PI];
  return [-L.rad(back) / RAD, L.rad(toward) / RAD];
}
/** The bones movement m of joint key turns, what it is on each, and the sign a right limb reads with. */
function moveOf(key, m) {
  const J = JOINT_MOVES[key];
  const bones = m === 'turn' ? [J.bones[0].replace('hand', 'forearm'), J.bones[0]] : J.bones;
  const sign = (m === 'twist' || m === 'turn') && key.endsWith('.R') ? -1 : 1;
  return { bones: bones.map((n) => BI[n]), part: m === 'turn' ? 'twist' : m, sign, ref: J.ref };
}
/** Movement m ('flex', 'side', 'twist', 'turn', 'bend') of joint key now, degrees. */
export function jointAngle(rig, key, m) {
  const { bones, part, sign, ref } = moveOf(key, m);
  rig.mesh.updateMatrixWorld(true);
  return sign * bones.reduce((sum, i) => sum + anglesOf(rig, i, ref)[part], 0);
}
/** The range of movement m of joint key, degrees: the sum over its bones of each one's. */
export function jointRange(rig, key, m) {
  const { bones, part, sign } = moveOf(key, m);
  const [lo, hi] = bones.reduce(([a, b], i) => { const [c, d] = rangeOf(rig.lim[i], part); return [a + c, b + d]; }, [0, 0]);
  return sign > 0 ? [lo, hi] : [-hi, -lo];
}
/**
 * Movement m of joint key to deg, spread over its bones by their ranges, the
 * other movements kept. A turn the body cannot hold (it would fall, or press one
 * part further into another: a heavy body's thighs, a foot into the floor) goes
 * half or a quarter of the way instead; false if none of it holds.
 */
export function turnJoint(rig, key, m, deg) {
  const { bones, part, sign, ref } = moveOf(key, m);
  const from = jointAngle(rig, key, m);
  const A = snap(rig);
  const P0 = contacts(rig).pair;
  for (const f of [1, 0.5, 0.25]) {
    const v = (from + (deg - from) * f) * sign;
    const span = bones.map((i) => rangeOf(rig.lim[i], part)[v < 0 ? 0 : 1]);
    const total = span.reduce((a, b) => a + b, 0) || 1;
    for (const [k, i] of bones.entries()) {
      const a = anglesOf(rig, i, ref);
      a[part] = (v * span[k]) / total;
      setAngles(rig, i, ref, a);
    }
    if (keepUp(rig, A, P0)) return true;
  }
  return false;
}

// Presets as bone directions in body space (+x = the body's left, +z forward);
// a bare bone name means both sides, the right one mirrored. 'level' = the rest direction.
const POSES = {
  rest: { hands: 'rest', bones: [] },
  relaxed: { hands: 'relaxed', bones: [['upperarm', [0.14, -1, -0.03]], ['forearm', [0.06, -1, 0.14]], ['hand', [0.04, -1, 0.14]]] },
  tpose: { hands: 'open', bones: [['upperarm', [1, 0.03, 0]], ['forearm', [1, 0.03, 0]], ['hand', [1, 0.02, 0]]] },
  biceps: { hands: 'fist', bones: [['upperarm', [1, 0.12, -0.05]], ['forearm', [-0.1, 1, -0.12]], ['thigh', [0.14, -1, 0]], ['shin', [0.1, -1, 0]], ['foot', 'level']] },
  walk: {
    hands: 'relaxed',
    bones: [
      ['thigh.L', [0.04, -1, 0.45]], ['shin.L', [0.02, -1, 0.12]], ['foot.L', 'level'],
      ['thigh.R', [-0.04, -1, -0.32]], ['shin.R', [-0.02, -1, -0.6]], ['foot.R', [-0.03, -0.62, 0.8]],
      ['upperarm.L', [0.12, -1, -0.32]], ['forearm.L', [0.06, -1, -0.1]], ['upperarm.R', [-0.12, -1, 0.32]], ['forearm.R', [-0.06, -0.85, 0.55]],
    ],
  },
  squat: {
    hands: 'relaxed',
    bones: [
      ['spine', [0, 1, 0.7]], ['chest', [0, 1, 0.5]], ['neck', [0, 1, 0.1]],
      ['upperarm', [0.2, 0.05, 1]], ['forearm', [0.12, 0.05, 1]], ['hand', [0.1, 0, 1]],
      ['thigh', [0.42, -0.18, 0.9]], ['shin', [0.08, -1, -0.34]], ['foot', 'level'],
    ],
  },
};
/** Hinged bones and the bone they hang from: set as a pair so the hinge bends in the right plane. */
const HINGED = { forearm: 'upperarm', shin: 'thigh' };
/**
 * Sets the bones in want, world space: a direction to point along, 'level'
 * (a foot flat on the floor) or a number (flat, toes turned out that many
 * degrees). A limb's upper bone and its hinge go as a pair.
 */
function aimAll(rig, want, mq) {
  for (const [n] of BONES) {
    const w = want[n];
    if (!w) continue;
    const i = BI[n];
    if (w === 'level') { setWorldQuat(rig, i, mq); continue; }
    if (typeof w === 'number') { setWorldQuat(rig, i, mq.clone().multiply(_q.setFromAxisAngle(Y, w * RAD))); continue; }
    const [base, s] = n.split('.');
    if (HINGED[base] && want[`${HINGED[base]}.${s}`]) continue; // set with its upper bone
    const child = Object.keys(HINGED).find((c) => HINGED[c] === base);
    if (child && want[`${child}.${s}`]) aimChain(rig, i, BI[`${child}.${s}`], w, want[`${child}.${s}`]);
    else aim(rig, i, rig.bones[i].getWorldPosition(new V3()).add(w));
  }
}
const AXES = { x: X, y: Y, z: Z };
/** Bone i turned so two of its axes run along world directions, the first exactly: f = { z: forward, x: side }. */
function orient(rig, i, f) {
  const [a, b] = Object.keys(f);
  setWorldQuat(rig, i, triad(AXES[a], AXES[b], f[a], f[b].clone().addScaledVector(f[a], -f[b].dot(f[a])).normalize(), new Q()));
}
/** Preset directions (body space, a bare name for both sides) as world directions by bone. */
function directions(bones, mq) {
  const want = {};
  for (const [bone, d] of bones) {
    for (const s of bone in BI ? [''] : SIDES) {
      const n = s ? `${bone}.${s}` : bone;
      want[n] = d === 'level' ? d : typeof d === 'number' ? (s === 'R' ? -d : d) : new V3(s === 'R' ? -d[0] : d[0], d[1], d[2]).normalize().applyQuaternion(mq);
    }
  }
  return want;
}
export function applyPose(rig, name) {
  toRest(rig);
  const mq = rig.mesh.getWorldQuaternion(new Q());
  aimAll(rig, directions(POSES[name].bones, mq), mq);
  for (const s of SIDES) shapeHand(rig, s, POSES[name].hands);
  plant(rig);
  allow(rig);
}

/**
 * One moment of an exercise. p: bones (preset directions by name), hands, tilt
 * (the pelvis pitched forward, degrees: a hip hinge; 90 lies face down, -90 face
 * up), grip ([up, forward] from the shoulders in the trunk's frame, m) and width
 * (half the grip, m) for both hands on a bar, feet (by side, where each ankle
 * stands, m from the pelvis at rest) with drop (how far the pelvis comes down,
 * m) for a stance the knees bend in, floor ([half width, forward of the
 * toes], m) for hands flat on the floor, load (bar or dumbbells, a share of body
 * mass). ground 'feet' stands, body and load together over the middle of the
 * feet, or the bar there (over 'bar': a lifter keeps a heavy bar over the
 * middle of the foot), or anywhere over them (over 'feet': a split stance);
 * 'hands' is face down on hands and toes, pivoting on the toes; anything
 * else lies or hangs as it is posed (the caller sets it down: settle).
 * roll lays the pelvis on its side (degrees, 90 on the right side), twist
 * turns the chest over the pelvis (degrees, toward the body's left; the lower
 * back takes a quarter, up to its 10°), move shifts the pelvis ([x, z], m).
 */
export function perform(rig, p) {
  toRest(rig);
  const hips = rig.bones[0];
  hips.quaternion.setFromAxisAngle(Z, (p.roll || 0) * RAD).multiply(_q.setFromAxisAngle(X, (p.tilt || 0) * RAD));
  if (p.twist) {
    const low = clamp(p.twist / 4, -10, 10);
    for (const [i, a] of [[BI.spine, low], [BI.chest, p.twist - low]]) rig.bones[i].quaternion.setFromAxisAngle(rig.tail[i].clone().normalize(), a * RAD);
  }
  rig.mesh.updateMatrixWorld(true);
  const mq = rig.mesh.getWorldQuaternion(new Q());
  aimAll(rig, directions(Object.entries(p.bones), mq), mq);
  for (const s of SIDES) shapeHand(rig, s, p.hands);
  if (p.feet) stance(rig, p);
  if (p.floor) onFloor(rig, p.floor);
  if (p.grip) hold(rig, p);
  pushArms(rig);
  limitAll(rig);
  for (const s of SIDES) rhythm(rig, s);
  if (p.grip) hold(rig, p); // the shoulders rose with the arms: reach again
  if (p.ground === 'feet') {
    plant(rig);
    rig.load = p.load || 0;
    shift(rig, hips, p.over === 'feet' ? 'any' : p.over || 'mass');
    rig.load = 0;
  }
  if (p.move) {
    hips.position.x += p.move[0] * rig.scale;
    hips.position.z += p.move[1] * rig.scale;
    hips.updateMatrixWorld(true);
  }
}
const gripWorld = (rig, s, out) => jointWorld(rig, JI[`middle0.${s}`], out).lerp(jointWorld(rig, JI[`middle1.${s}`], _w), 0.5);
/** Where a hand holds a bar or dumbbell, body space: inside the fist, between the knuckle and the next joint. */
export const grip = (rig, s, out) => rig.mesh.worldToLocal(gripWorld(rig, s, out));
/** Both hands onto a bar: its centre p.grip from the shoulders in the trunk's frame, the hands p.width either side. */
function hold(rig, p) {
  rig.mesh.updateMatrixWorld(true);
  const k = rig.scale;
  const cq = rig.bones[BI.chest].getWorldQuaternion(new Q());
  const c = jointWorld(rig, JI['shoulder.L'], new V3()).add(jointWorld(rig, JI['shoulder.R'], new V3())).multiplyScalar(0.5);
  c.add(new V3(0, p.grip[0] * k, p.grip[1] * k).applyQuaternion(cq));
  for (const s of SIDES) {
    const T = c.clone().add(new V3((s === 'L' ? 1 : -1) * p.width * k, 0, 0).applyQuaternion(cq));
    for (let it = 0; it < 3; it++) { // the wrist goes where the fist misses the bar by, the knuckles turn toward it
      const miss = T.clone().sub(gripWorld(rig, s, new V3()));
      reach(rig, BI[`upperarm.${s}`], BI[`forearm.${s}`], jointWorld(rig, JI[`wrist.${s}`], new V3()).add(miss));
      aim(rig, BI[`hand.${s}`], T);
    }
  }
}
/** The ankles onto p.feet with the pelvis p.drop lower: the knees bend in the planes the bone directions gave them, the feet keep their turn. */
function stance(rig, p) {
  const k = rig.scale;
  const hips = rig.bones[0];
  hips.position.y -= p.drop * k;
  rig.mesh.updateMatrixWorld(true);
  for (const s of SIDES) {
    const foot = rig.bones[BI[`foot.${s}`]].getWorldQuaternion(new Q());
    const [x, y, z] = p.feet[s];
    const T = new V3(rig.rest[0].x + x * k, y * k, rig.rest[0].z + z * k);
    reach(rig, BI[`thigh.${s}`], BI[`shin.${s}`], rig.mesh.localToWorld(T));
    setWorldQuat(rig, BI[`foot.${s}`], foot);
  }
}
/** Face down on hands and toes: the toes stay put, so the body pivots on them; the wrists go to f = [half width, forward of the toes, height of what they rest on] just off it. */
function onFloor(rig, f) {
  const k = rig.scale;
  const hips = rig.bones[0];
  const toes = () => SIDES.map((s) => rig.mesh.worldToLocal(jointWorld(rig, JI[`toes.${s}`], new V3())));
  rig.mesh.updateMatrixWorld(true);
  const [a, b] = toes();
  hips.position.z -= 0.9 * k + (a.z + b.z) / 2;
  rig.mesh.updateMatrixWorld(true);
  const floor = Math.min(...toes().map((t) => t.y));
  for (const s of SIDES) {
    const T = new V3((s === 'L' ? 1 : -1) * f[0] * k, floor + (0.035 + (f[2] || 0)) * k, (f[1] - 0.9) * k);
    reach(rig, BI[`upperarm.${s}`], BI[`forearm.${s}`], rig.mesh.localToWorld(T));
  }
}
/**
 * Poses the body from what a camera sees, all in body space: turn (body yaw),
 * trunk ({ x: shoulder line, y: hips to shoulders, or none to keep the rest
 * line }), dirs.neck (shoulders to ears), frames.head ({ z: forward, x: ear
 * line }), limb and foot (heel to toe) directions by bone name, hands (side →
 * per finger [knuckle flexion, middle-joint curl] in degrees, thumb 0–1 open
 * to folded). Trunk, neck and feet are matched against the same lines on this
 * body at rest, so standing straight stays straight. Bones left out stay at rest.
 * t.at (ms) marks a frame of a stream: each joint then moves on from the last
 * frame no faster than a person can turn it (pace).
 */
export function track(rig, t) {
  const dt = (t.at - rig.at) / 1000;
  const from = dt > 0 && dt < 0.5 ? snap(rig) : null; // frames of one stream: move on from the last
  rig.at = t.at;
  if (!from) { rig.since = []; rig.spin = []; }
  toRest(rig);
  if (from) rig.bones[0].position.fromArray(from, NB * 4); // balance shifts the pelvis on from where it stood
  rig.bones[0].quaternion.setFromAxisAngle(Y, t.turn || 0);
  rig.mesh.updateMatrixWorld(true);
  const mq = rig.mesh.getWorldQuaternion(new Q());
  const w = (v) => new V3(...v).normalize().applyQuaternion(mq);
  const mid = (a, b) => rig.rest[BI[a]].clone().add(rig.rest[BI[b]]).multiplyScalar(0.5);
  const shoulders = mid('upperarm.L', 'upperarm.R');
  const sole = (s) => rig.soles[s][2].clone().sub(rig.soles[s][0]); // heel to toe tip
  const line = { neck: rig.rest[BI.head].clone().sub(shoulders), 'foot.L': sole('L'), 'foot.R': sole('R') };
  const { dirs = {}, frames = {} } = t;
  const along = (n) => dirs[n] && aimVec(rig, BI[n], line[n], rig.bones[BI[n]].getWorldPosition(new V3()).add(w(dirs[n])));
  if (t.trunk) {
    // The turn taking this body's shoulder line and hips-to-shoulders line at rest onto the
    // tracked ones, half in the lower back and all of it by the chest: four points cannot
    // tell how a bend splits between the two.
    const root = rig.bones[0].getWorldQuaternion(new Q());
    const flat = (v, a) => v.addScaledVector(a, -v.dot(a)).normalize();
    const x0 = rig.rest[BI['upperarm.L']].clone().sub(rig.rest[BI['upperarm.R']]).applyQuaternion(root).normalize();
    const y0 = flat(shoulders.clone().sub(mid('thigh.L', 'thigh.R')).applyQuaternion(root), x0);
    const x1 = w(t.trunk.x);
    const full = triad(x0, y0, x1, flat(t.trunk.y ? w(t.trunk.y) : y0.clone(), x1), new Q()).multiply(root);
    setWorldQuat(rig, BI.spine, root.clone().slerp(full, 0.5));
    setWorldQuat(rig, BI.chest, full);
  }
  along('neck');
  if (frames.head) orient(rig, BI.head, Object.fromEntries(Object.entries(frames.head).map(([k, v]) => [k, w(v)])));
  const want = {};
  for (const [n, v] of Object.entries(dirs)) if (!line[n]) want[n] = w(v);
  aimAll(rig, want, mq);
  for (const s of SIDES) along(`foot.${s}`);
  const toward = (f, c) => HANDS.open[f].map((o, k) => o + (HANDS.fist[f][k] - o) * Math.min(1, Math.max(0, c)));
  for (const s of SIDES) {
    const h = t.hands?.[s];
    if (h) shapeHand(rig, s, Object.fromEntries(FINGERS.map((f) => {
      if (f === 'thumb') return [f, toward(f, h.thumb)];
      const [flex, curl] = h[f]; // spread follows how closed the finger is
      return [f, [flex, toward(f, (flex + curl) / (HANDS.fist[f][0] + HANDS.fist[f][2]))[1], curl]];
    })));
  }
  plant(rig);
  if (from) pace(rig, from, dt, t.at);
  allow(rig, from);
}

// Top speed of each joint at full effort, degrees per second, from sport
// biomechanics: pelvis over 400 and upper trunk over 700 in a golf swing, the
// head turned as hard as one can 780, the elbow 2450 and the wrist about 850 in
// an elite pitch, fingers flexed as fast as they go 1400, the knee up to 1700
// in a full kick. Kept near the top for everyone: a frame that turns a joint
// faster than this is the camera erring, not the person moving.
const TOP = { hips: 600, spine: 700, chest: 700, neck: 800, head: 800, upperarm: 1200, forearm: 1500, hand: 1000, thigh: 800, shin: 1500, foot: 1000 };
const SPEED = BONES.map(([n]) => (TOP[n.split('.')[0]] ?? 1500) * RAD); // fingers 1500
// Nor does a joint get up to that speed at once: the quickest reaches take about
// a third of a second, speeding up and slowing down smoothly (minimum jerk,
// Flash and Hogan 1985), so from still it needs about a tenth of a second.
const RISE = 0.1;
const BRIEF = 150; // ms a jump far past what a joint can do is held back: gone again by then, it never shows
/**
 * Each joint from the pose shown last toward this frame's, no faster than a
 * person can turn it and gathering speed no faster than one can. A step up to
 * twice that is slowed down; a bigger one waits BRIEF, and if it is still there
 * the joint goes to it. The shoulder girdle counts with the arm, as the shoulder
 * rhythm moves it after the arm (finish).
 */
function pace(rig, from, dt, now) {
  rig.bones.forEach((b, i) => {
    const [name] = BONES[i];
    if (name.startsWith('clavicle')) return;
    const c = name.startsWith('upperarm') ? BI[`clavicle.${name.slice(-1)}`] : -1;
    const was = new Q().fromArray(from, i * 4);
    const want = b.quaternion.clone();
    if (c >= 0) { was.premultiply(_q.fromArray(from, c * 4)); want.premultiply(rig.bones[c].quaternion); }
    const d = was.angleTo(want);
    const step = Math.min(SPEED[i], (rig.spin[i] ?? 0) + (SPEED[i] * dt) / RISE) * dt;
    if (d <= step) { rig.since[i] = undefined; rig.spin[i] = d / dt; return; }
    if (d > 2 * step) rig.since[i] ??= now;
    const f = rig.since[i] !== undefined && now - rig.since[i] < BRIEF ? 0 : step / d;
    rig.spin[i] = (f * d) / dt;
    was.slerp(want, f);
    b.quaternion.copy(c >= 0 ? was.premultiply(_q.copy(rig.bones[c].quaternion).invert()) : was);
  });
  rig.mesh.updateMatrixWorld(true);
}

/** Presets: a foot hovering a little above the floor (bone directions rarely land both exactly) steps down onto it. */
function plant(rig) {
  const low = () => SIDES.map((s) => Math.min(...rig.soles[s].map((p) => rig.mesh.worldToLocal(rig.bones[BI[`foot.${s}`]].localToWorld(p.clone())).y)));
  for (let it = 0; it < 3; it++) {
    rig.mesh.updateMatrixWorld(true);
    const y = low();
    const floor = Math.min(...y);
    SIDES.forEach((s, k) => {
      const gap = y[k] - floor;
      if (gap < 0.002 || gap > 0.12 * rig.scale) return;
      const foot = rig.bones[BI[`foot.${s}`]].getWorldQuaternion(new Q());
      const T = rig.mesh.worldToLocal(jointWorld(rig, JI[`ankle.${s}`], new V3()));
      T.y -= gap;
      reach(rig, BI[`thigh.${s}`], BI[`shin.${s}`], rig.mesh.localToWorld(T));
      setWorldQuat(rig, BI[`foot.${s}`], foot);
    });
  }
}

// ---- standing: balance and floor ----
// de Leva (1996) segment masses (share of body mass) and where along each segment its centre lies.
const SEGS = [
  [0.068, 'neck', 'top', 0.5], [0.158, 'neck', 'chest', 0.5], [0.155, 'chest', 'waist', 0.5], [0.118, 'waist', 'hips', 0.6],
  ...SIDES.flatMap((s) => [
    [0.026, `shoulder.${s}`, `elbow.${s}`, 0.58], [0.015, `elbow.${s}`, `wrist.${s}`, 0.46], [0.006, `wrist.${s}`, `middle0.${s}`, 0.6],
    [0.145, `hip.${s}`, `knee.${s}`, 0.39], [0.046, `knee.${s}`, `ankle.${s}`, 0.44], [0.013, `ankle.${s}`, `toes.${s}`, 0.3],
  ]),
].map(([w, a, b, t]) => [w, JI[a], JI[b], t]);
const jointBody = (rig, j, out) => rig.mesh.worldToLocal(jointWorld(rig, j, out));
export function centerOfMass(rig) {
  const c = new V3();
  const p = new V3();
  for (const [w, a, b, t] of SEGS) c.addScaledVector(jointBody(rig, a, p).lerp(jointBody(rig, b, _w), t), w);
  if (!rig.load) return c;
  const g = grip(rig, 'L', p).add(grip(rig, 'R', new V3())).multiplyScalar(0.5); // what the hands hold
  return c.addScaledVector(g, rig.load).divideScalar(1 + rig.load);
}
/** Sole points touching the floor (body space x,z) as a convex polygon, and the feet they belong to. */
export function soles(rig) {
  const pts = SIDES.map((s) => {
    const fb = rig.bones[BI[`foot.${s}`]];
    return rig.soles[s].map((p) => rig.mesh.worldToLocal(fb.localToWorld(p.clone())));
  });
  const floor = Math.min(...pts.flat().map((p) => p.y));
  const down = pts.map((f) => f.filter((p) => p.y - floor < 0.025 * rig.scale));
  return { grounded: SIDES.filter((_, k) => down[k].length), poly: hull(down.flat().map((p) => [p.x, p.z])) };
}
function hull(P) {
  P.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [];
  const hi = [];
  for (const p of P) { while (lo.length > 1 && cr(lo.at(-2), lo.at(-1), p) <= 0) lo.pop(); lo.push(p); }
  for (const p of P.slice().reverse()) { while (hi.length > 1 && cr(hi.at(-2), hi.at(-1), p) <= 0) hi.pop(); hi.push(p); }
  return lo.slice(0, -1).concat(hi.slice(0, -1)); // counter-clockwise
}
/** Where the point (x, z) must move to be at least m inside the polygon, or null if it already is. */
export function intoSupport(poly, x, z, m) {
  if (poly.length < 3) { // on tiptoe or an edge: a contact line or point 2 cm wide
    if (!poly.length) return null;
    const [a, b = a] = poly;
    const ex = b[0] - a[0];
    const ez = b[1] - a[1];
    const t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1), 0, 1);
    const near = [a[0] + ex * t, a[1] + ez * t];
    return Math.hypot(x - near[0], z - near[1]) <= 0.02 - m ? null : near;
  }
  let inside = true;
  let best = null;
  let bd = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[(i + 1) % poly.length];
    const ex = bx - ax;
    const ez = bz - az;
    const l = Math.hypot(ex, ez) || 1;
    if ((ex * (z - az) - ez * (x - ax)) / l < m) inside = false;
    const t = clamp(((x - ax) * ex + (z - az) * ez) / (l * l), 0, 1);
    const d = Math.hypot(ax + ex * t - x, az + ez * t - z);
    if (d < bd) { bd = d; best = [ax + ex * t, az + ez * t]; }
  }
  if (inside) return null;
  const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
  const cz = poly.reduce((s, p) => s + p[1], 0) / poly.length;
  const k = Math.min(1, m / (Math.hypot(cx - best[0], cz - best[1]) || 1));
  return [best[0] + (cx - best[0]) * k, best[1] + (cz - best[1]) * k];
}
/**
 * A body only stands if its centre of mass is over its feet. The pelvis shifts
 * first, the standing legs re-reaching for where their ankles were; past what
 * they can follow, the whole body leans over its ankles.
 */
export function balance(rig) {
  const hips = rig.bones[0];
  rig.mesh.updateMatrixWorld(true);
  const S = snap(rig);
  const was = standing(rig);
  shift(rig, hips);
  if (was && !standing(rig)) blend(rig, S, S, -1, 0); // never trade a stance that holds for one that does not
}
/** The pelvis (the legs following, feet pinned) until the centre of mass, or the bar, is over the middle of the feet; 'any' (or none) only over them, then leaning up to 8°; with none at all, first undoing a lean of the pelvis if the stance holds without it. */
function shift(rig, hips, centre) {
  const any = !centre || centre === 'any';
  const pin = () => soles(rig).grounded.map((s) => ({ s, ankle: jointWorld(rig, JI[`ankle.${s}`], new V3()), foot: rig.bones[BI[`foot.${s}`]].getWorldQuaternion(new Q()) }));
  const lean = (pins, R) => {
    const O = pins.reduce((o, p) => o.add(rig.mesh.worldToLocal(p.ankle.clone())), new V3()).divideScalar(pins.length);
    hips.position.sub(O).applyQuaternion(R).add(O);
    hips.quaternion.premultiply(R);
    hips.updateMatrixWorld(true);
    for (const p of pins) setWorldQuat(rig, BI[`foot.${p.s}`], p.foot);
  };
  const tilt = hips.quaternion.clone().multiply(yawOf(hips.quaternion).invert());
  if (!centre && 1 - Math.abs(tilt.w) > 1e-9) { // a lean lasts only while the pose needs it
    const L = snap(rig);
    lean(pin(), tilt.invert());
    if (!standing(rig)) blend(rig, L, L, -1, 0);
  }
  const pins = pin();
  const { poly } = soles(rig);
  const m = 0.015 * rig.scale;
  const mid = [0, 1].map((k) => (Math.min(...poly.map((p) => p[k])) + Math.max(...poly.map((p) => p[k]))) / 2); // halfway from heel to toe
  const bar = () => grip(rig, 'L', new V3()).add(grip(rig, 'R', new V3())).multiplyScalar(0.5);
  let c;
  let to;
  for (let it = 0; it < 6; it++) {
    c = centre === 'bar' ? bar() : centerOfMass(rig);
    to = any ? intoSupport(poly, c.x, c.z, m) : Math.hypot(mid[0] - c.x, mid[1] - c.z) > 0.002 ? mid : null;
    if (!to) return;
    hips.position.x += (to[0] - c.x) / 0.85; // the standing legs only partly follow the pelvis
    hips.position.z += (to[1] - c.z) / 0.85;
    hips.updateMatrixWorld(true);
    for (const p of pins) {
      reach(rig, BI[`thigh.${p.s}`], BI[`shin.${p.s}`], p.ankle);
      setWorldQuat(rig, BI[`foot.${p.s}`], p.foot);
    }
  }
  if (!any) return;
  c = centerOfMass(rig);
  to = intoSupport(poly, c.x, c.z, m);
  if (!to) return;
  const D = new V3(to[0] - c.x, 0, to[1] - c.z);
  const h = c.y - pins.reduce((y, p) => y + rig.mesh.worldToLocal(p.ankle.clone()).y, 0) / pins.length;
  lean(pins, new Q().setFromAxisAngle(new V3().crossVectors(Y, D).normalize(), Math.min(8 * RAD, Math.atan2(D.length(), Math.max(h, 0.2))))); // more lean than this is falling
}
/** Whether the centre of mass is over the feet (up to 2 cm past their edge). */
export function standing(rig) {
  const c = centerOfMass(rig);
  return !intoSupport(soles(rig).poly, c.x, c.z, -0.02 * rig.scale);
}

/**
 * CPU skinning of the rest positions into rig.posed (body space), then the body
 * drops or rises so its lowest point is on the floor, or its hands on a bar at
 * height hang (or k of the way from the one to the other). fix.lo puts the floor
 * at that height instead (a body held up by a bench or pad), fix.up lifts it off.
 * Returns posed height, the furthest reach from the vertical axis (for spacing
 * and framing) and how low the lowest point was before the move.
 */
const M = BONES.map(() => new THREE.Matrix4());
const _inv = new THREE.Matrix4();
const _tm = new THREE.Matrix4();
export function settle(rig, rest, idx, wt, hang, k = 1, fix) {
  rig.mesh.updateMatrixWorld(true);
  _inv.copy(rig.mesh.matrixWorld).invert();
  rig.bones.forEach((b, i) => M[i].multiplyMatrices(_inv, b.matrixWorld).multiply(_tm.makeTranslation(-rig.rest[i].x, -rig.rest[i].y, -rig.rest[i].z)));
  const E = M.map((m) => m.elements);
  const out = rig.posed;
  let lo = Infinity;
  let hi = -Infinity;
  let r2 = 0;
  for (let v = 0, n = rest.length / 3; v < n; v++) {
    const x = rest[v * 3];
    const y = rest[v * 3 + 1];
    const z = rest[v * 3 + 2];
    let ox = 0;
    let oy = 0;
    let oz = 0;
    for (let k = v * 4; k < v * 4 + 4; k++) {
      const w = wt[k];
      if (!w) continue;
      const e = E[idx[k]];
      ox += w * (e[0] * x + e[4] * y + e[8] * z + e[12]);
      oy += w * (e[1] * x + e[5] * y + e[9] * z + e[13]);
      oz += w * (e[2] * x + e[6] * y + e[10] * z + e[14]);
    }
    out[v * 3] = ox / 255;
    out[v * 3 + 1] = oy / 255;
    out[v * 3 + 2] = oz / 255;
    if (oy < lo) lo = oy;
    if (oy > hi) hi = oy;
    if (ox * ox + oz * oz > r2) r2 = ox * ox + oz * oz;
  }
  lo /= 255;
  const low = lo;
  if (fix?.lo !== undefined) lo += (fix.lo - lo) * k; // held at one height by what it lies on: the lowest point of the whole exercise on the floor
  if (fix?.up) lo -= fix.up * k; // off the floor (m at this body's scale): on a raised bench, or in a jump's flight
  if (hang !== undefined) lo += ((grip(rig, 'L', new V3()).y + grip(rig, 'R', new V3()).y) / 2 - hang - lo) * k; // the hands on a bar at this height (k of the way from the floor)
  rig.bones[0].position.y -= lo;
  rig.bones[0].updateMatrixWorld(true);
  for (let i = 1; i < out.length; i += 3) out[i] -= lo;
  return { height: hi / 255 - lo, reach: Math.sqrt(r2) / 255, lo: low };
}
/** After any change: limits, shoulder rhythm, balance, floor. */
export function finish(rig, rest, idx, wt) {
  limitAll(rig);
  for (const s of SIDES) rhythm(rig, s);
  balance(rig);
  return settle(rig, rest, idx, wt);
}

/** Pose as plain data: local rotations by bone name (rest ones left out), and the hips offset as a fraction of height h. */
export function getPose(rig, h) {
  const q = {};
  rig.bones.forEach((b, i) => { if (1 - Math.abs(b.quaternion.w) > 1e-7) q[BONES[i][0]] = b.quaternion.toArray().map((x) => +x.toFixed(5)); });
  return { q, o: rig.bones[0].position.clone().sub(rig.rest[0]).divideScalar(h).toArray().map((x) => +x.toFixed(5)) };
}
/** Pose a fraction f of the way from pose A to pose B (getPose form, null for rest), joint by joint, as it comes: no limits or balance, settle() sets it down. */
export function tweenPose(rig, A, B, f, h) {
  const q = (P, n) => P?.q?.[n] ?? [0, 0, 0, 1];
  rig.bones.forEach((b, i) => b.quaternion.slerpQuaternions(_q.fromArray(q(A, BONES[i][0])), _p.fromArray(q(B, BONES[i][0])), f));
  rig.bones[0].position.copy(rig.rest[0]).addScaledVector(_a.fromArray(A?.o ?? [0, 0, 0]).lerp(_b.fromArray(B?.o ?? [0, 0, 0]), f), h);
  rig.mesh.updateMatrixWorld(true);
}
/** No pose (null), or one saved in an older shape, is the rest pose; any pose then goes only as far as this body allows. */
export function setPose(rig, pose, h) {
  const ok = pose && pose.q && !Array.isArray(pose.q);
  rig.bones.forEach((b, i) => (ok && pose.q[BONES[i][0]] ? b.quaternion.fromArray(pose.q[BONES[i][0]]).normalize() : b.quaternion.identity()));
  rig.bones[0].position.copy(rig.rest[0]);
  if (ok) rig.bones[0].position.addScaledVector(_a.fromArray(pose.o), h);
  rig.mesh.updateMatrixWorld(true);
  allow(rig);
}
