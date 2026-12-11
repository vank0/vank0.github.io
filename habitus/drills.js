// FORTIVS Gladiator's exercise catalogue as motion. Each exercise is matched by
// its movement pattern, equipment and name to one of a few dozen archetypes (a
// press, a row, a curl, a hinge, a crunch, a stride…), done in the posture its
// name says (standing, seated, on a flat, incline or decline bench, on the
// floor, face down, kneeling, on hands and knees, hanging), with one arm or leg,
// or the two in turn, where the catalogue says so, and starting with the phase
// its tempo starts with. Output is moves.js format (poses for rig.perform())
// plus the props the scene draws: bar, dumbbells, kettlebell, ball, the cable
// or band to its anchor, bench, seat, back pad, box, pull-up or dip bars.
// Technique: NSCA's Essentials of Strength Training and Conditioning (4th ed.).
import { MOVES } from './moves.js';

const RAD = Math.PI / 180;
const sin = (d) => Math.sin(d * RAD);
const cos = (d) => Math.cos(d * RAD);
const unit = (v) => {
  const n = Math.hypot(...v) || 1;
  return v.map((x) => Math.round((x / n) * 1e4) / 1e4);
};
/** A limb pointing el degrees up from straight down (90 level, 180 straight up), in the plane pl degrees round from out to the side through forward (90); behind is negative. */
const g = (el, pl = 90) => unit([sin(el) * cos(pl), -cos(el), sin(el) * sin(pl)]);
/** Straight up pitched forward d degrees, bent toward the body's left s degrees. */
const up = (d, s = 0) => unit([sin(s), cos(d) * cos(s), sin(d) * cos(s)]);
/** v pitched forward d degrees about the body's left-right axis. */
const pitch = ([x, y, z], d) => [x, y * cos(d) - z * sin(d), y * sin(d) + z * cos(d)];
const flip = ([x, y, z]) => [-x, y, z];
/** In the plane of forward and up: e degrees from straight down toward the front (negative toward the back), x a little out to the side. */
const sag = (e, x = 0) => unit([x, -cos(e), sin(e)]);
/** Thigh and shin from the hip to a foot at (y, z) m off it, the knee bending forward (a 0.43 m thigh and shin); side 1 left, -1 right. */
function leg2(y, z, side = 1) {
  const T = 0.43;
  const l = Math.min(2 * T - 1e-3, Math.hypot(y, z));
  const th = Math.atan2(z, -y) + Math.acos(l / (2 * T));
  const ky = -Math.cos(th) * T;
  const kz = Math.sin(th) * T;
  return { thigh: unit([0.08 * side, -Math.cos(th), Math.sin(th)]), shin: unit([0.05 * side, y - ky, z - kz]) };
}
/** Every direction of a pose pitched by d: the trunk and arms of an upright body carried by a trunk that leans or lies. */
const tip = (bones, d) => (d ? Object.fromEntries(Object.entries(bones).map(([n, v]) => [n, Array.isArray(v) ? unit(pitch(v, d)) : v])) : bones);
/** The back and head pitched forward (degrees): lower back, chest, neck, head. */
const T = (s, c = s, n = c, h = n) => ({ spine: up(s), chest: up(c), neck: up(n), head: up(h) });
/** Arm directions carried round with the chest turned tw degrees toward the body's left about the chest's own axis. */
function turned(bones, tw) {
  const a = unit(bones.chest ?? [0, 1, 0]);
  const c = cos(tw);
  const s2 = sin(tw);
  const rot = (v) => {
    const d = a[0] * v[0] + a[1] * v[1] + a[2] * v[2];
    const x = [a[1] * v[2] - a[2] * v[1], a[2] * v[0] - a[0] * v[2], a[0] * v[1] - a[1] * v[0]];
    return unit(v.map((vi, i) => vi * c + x[i] * s2 + a[i] * d * (1 - c)));
  };
  const out = {};
  for (const [n, v] of Object.entries(bones)) {
    if (!/^(clavicle|upperarm|forearm|hand)/.test(n) || !Array.isArray(v)) out[n] = v;
    else if (n.includes('.')) out[n] = rot(v);
    else Object.assign(out, { [`${n}.L`]: rot(v), [`${n}.R`]: rot(flip(v)) });
  }
  return out;
}
/** The trunk bent toward the body's left (degrees, negative to the right), pitched forward p. */
const SB = (s, p = 0) => ({ spine: up(p, s * 0.55), chest: up(p, s), neck: up(p, s * 0.6), head: up(p, s * 0.3) });
/** Arm bones: upper arm, forearm, hand (the hand in line with the forearm unless given). */
const A = (u, f = u, h = f) => ({ upperarm: unit(u), forearm: unit(f), hand: unit(h) });
/** Leg bones: thigh, shin, foot ('level' flat, a number turned out that far, or a direction). */
const L = (t, s = t, f = 'level') => ({ thigh: unit(t), shin: unit(s), foot: Array.isArray(f) ? unit(f) : f });

// Push-up and plank line: the body straight at a degrees off the floor, on its toes.
const plank = (a) => {
  const u = up(90 - a);
  return { spine: u, chest: u, neck: u, head: u, thigh: [0.04, -u[1], -u[2]], shin: [0.02, -u[1], -u[2]], foot: [0, -u[2], u[1]] };
};

// ---- lower bodies (body space) ----
const STAND = L([0.08, -1, 0], [0.07, -1, 0]);
const WIDE = L([0.26, -1, 0.02], [0.22, -1, 0], 30);
const SIT = L([0.14, -0.06, 1], [0.07, -1, 0.06]);
const INCL = L([0.15, -0.04, 1], [0.06, -1, 0.1]);
const DECL = L([0.15, 0.32, 1], [0.05, -1, 0.35], [0, -0.2, 1]);
const ONBENCH = L([0.25, -0.07, 0.97], [0.02, -1, -0.15]);
const KNEES_UP = L([0.1, 0.72, 0.68], [0.05, -0.72, 0.68]);
const LONG = L([0.08, 0, 1], [0.05, 0, 1], [0, 1, 0.3]);
const PRONE = L([0.06, 0.02, -1], [0.04, 0.02, -1], [0, -0.4, -1]);
const KNEEL = L([0.08, -1, 0], [0.04, -0.05, -1], [0, -0.35, -1]);
const PADL = L([0.08, -1, -0.3], [0.06, -1, -0.12]);
const HANGL = L([0.05, -1, 0.12], [0.04, -1, 0.05], [0, -0.6, 0.8]);
const BENTL = L([0.1, -1, 0.8], [-0.02, -1, -0.05]);
const DEEPL = L([0.1, -1, 0.5], [0, -1, -0.1]);
const LOWSEAT = L([0.12, 0.25, 1], [0.06, -0.3, 1], [0, 0.85, 0.5]);
const SQUAT_TOP = L([0.1, -1, 0.02], [0.08, -1, 0], 20);
const SQUAT_LOW = L([0.34, 0.04, 0.94], [-0.2, -1, -0.54], 20);
const HALF = L([0.12, -1, 0.5], [0.04, -1, -0.32], 15); // a quarter squat: the dip of a jerk, the catch of a power clean

// ---- props ----
const SEAT = { kind: 'box', under: 'hips', size: [0.34, 0.36] };
const FLAT = { kind: 'bench' };
const BACK = { kind: 'pad', side: 'back' };
const CHEST = { kind: 'pad', side: 'front' };
const RACK = { kind: 'rack' };
const BARS = { kind: 'bars' };
const line = (to, from = 'mid', band = false) => ({ kind: 'line', to, from, band });

// ---- postures: pelvis tilt, the trunk's pitch d (arms and trunk are given for an upright trunk and pitched by it), legs, ground, props ----
const P = {
  stand: { d: 0, tilt: 0, tr: T(0, 0, 4, 3), legs: STAND, ground: 'feet' },
  wide: { d: 0, tilt: 0, tr: T(0, 0, 4, 3), legs: WIDE, ground: 'feet' },
  lean: { d: 14, tilt: 8, tr: T(0, 0, -5, -8), legs: STAND, ground: 'feet' },
  bent: { d: 48, tilt: 45, tr: T(0, 0, -3, -10), legs: BENTL, ground: 'feet' },
  deep: { d: 78, tilt: 70, tr: T(0, 0, -10, -22), legs: DEEPL, ground: 'feet' },
  seat: { d: 0, tilt: -4, tr: T(0, 0, 4, 3), legs: SIT, ground: 'seat', props: [SEAT], fix: true },
  seatBack: { d: -8, tilt: -10, tr: T(0, 0, 6, 4), legs: SIT, ground: 'seat', props: [SEAT, BACK], fix: true },
  seatLean: { d: 32, tilt: 22, tr: T(0, 0, -8, -14), legs: SIT, ground: 'seat', props: [SEAT], fix: true },
  lowSeat: { d: 0, tilt: -8, tr: T(0, 0, 4, 3), legs: LOWSEAT, ground: 'seat', props: [{ ...SEAT, size: [0.3, 0.5] }], fix: true },
  incline: { d: -50, tilt: -50, tr: T(6, -3, 3, 6), legs: INCL, ground: 'seat', props: [SEAT, BACK], fix: true },
  bench: { d: -90, tilt: -90, tr: T(6, -3, 3, 6), legs: ONBENCH, ground: 'back', props: [FLAT] },
  decline: { d: -110, tilt: -110, tr: T(4, -3, 6, 10), legs: DECL, ground: 'back', props: [BACK], fix: true, up: 0.25 },
  floor: { d: -90, tilt: -90, tr: T(2, -1, 4, 6), legs: KNEES_UP, ground: 'back' },
  floorLong: { d: -90, tilt: -90, tr: T(2, -1, 4, 6), legs: LONG, ground: 'back' },
  prone: { d: 90, tilt: 90, tr: T(0, 0, -15, -25), legs: PRONE, ground: 'front' },
  proneBench: { d: 90, tilt: 90, tr: T(0, 0, -5, -10), legs: PRONE, ground: 'front', props: [FLAT], fix: true, up: 0.42 },
  chestPad: { d: 42, tilt: 36, tr: T(0, 0, -8, -16), legs: PADL, ground: 'pad', props: [CHEST], fix: true },
  kneel: { d: 0, tilt: 0, tr: T(0, 0, 4, 3), legs: KNEEL, ground: 'knees' },
  fours: { d: 90, tilt: 90, tr: T(0, 0, -10, -22), legs: L([0.08, -1, 0], [0.04, -0.05, -1], [0, -0.35, -1]), ground: 'knees' },
  longSit: { d: -6, tilt: -18, tr: T(10, 4, 4, 2), legs: LONG, ground: 'seat', fix: true },
  hang: { d: 0, tilt: 0, tr: T(-2, -3, 2, 0), legs: HANGL, ground: 'hang', props: [RACK] },
};

// ---- arms for an upright trunk ----
const HANG = A([0.1, -1, 0.04], [0.07, -1, 0.06], [0.05, -1, 0.06]);
const ARMS_DOWN = A([0.06, -1, 0], [0.03, -1, 0.02], [0.02, -1, 0.02]); // straight down from the shoulders, to a bar
const LOCKOUT = A([0.05, -1, 0.08], [0.02, -1, 0.12], [0.02, -1, 0.1]); // standing tall, a bar held against the front of the thighs
const PRESS_OUT = A([0.3, -0.02, 1], [0.18, 0, 1], [0.1, 0, 1]);
const PRESS_IN = A([0.78, -0.45, -0.42], [0, -0.05, 1], [0, 0, 1]);
const PRESS_CLOSE = A([0.3, -0.8, -0.5], [0.02, 0.05, 1], [0, 0.05, 1]);
const PRESS_WIDE = A([0.95, -0.2, -0.25], [0.05, 0, 1], [0.02, 0, 1]);
const PRESS_FLOOR = A([0.85, -0.45, -0.1], [0, -0.05, 1], [0, 0, 1]); // the floor stops the elbows
const FLY_IN = A([0.22, 0, 1], [0.08, 0.02, 1], [0.05, 0, 1]);
const FLY_OUT = A([1, -0.12, -0.25], [0.9, -0.1, 0.35], [0.85, -0.1, 0.45]);
const RACK_ARMS = A([0.25, -0.9, 0.35], [0, 1, 0.05], [0, 1, 0]); // bar on the front of the shoulders
const MID_ARMS = A([0.7, 0.05, 0.6], [-0.1, 1, 0], [0, 1, 0]);
const OH_TOP = A([0.24, 1, 0.06], [0.1, 1, 0.02], [0.05, 1, 0]);
const OH_LOW = A([0.92, -0.15, 0.3], [0.05, 1, 0.08], [0, 1, 0.05]); // dumbbells by the ears
const OH_IN = A([0.35, -0.6, 0.72], [0.02, 1, 0.12], [0, 1, 0.1]); // palms in, elbows forward
const BACK_ARMS = A([0.62, -0.65, -0.42], [-0.3, 1, 0.15], [-0.2, 1, 0.1]); // bar on the upper back
// A bar on the upper back is held this wide (half the hands' spacing, m): closer, a shoulder cannot turn the forearms up behind it, and the hands stop short of the bar (rig.js hold).
const SHELF = 0.44;
const FRONT_ARMS = A([0.3, 0.05, 1], [-0.35, 0.35, -0.85], [-0.2, 0.6, -0.5]); // front rack, elbows high
const GOBLET = A([0.25, -0.8, 0.55], [-0.35, 0.55, 0.5], [-0.3, 0.7, 0.4]); // one weight held at the chest
const REACH = A([0.12, -0.05, 1], [0.08, -0.05, 1], [0.05, -0.05, 1]); // straight out in front
const OVERHEAD = A([0.22, 1, 0.1], [0.12, 1, 0.08], [0.08, 1, 0.08]);
const WIDE_UP = A([0.52, 1, -0.04], [0.42, 1, -0.02], [0.36, 1, 0]);
const T_ARMS = A([1, 0.02, 0], [1, 0.02, 0.02], [1, 0, 0.04]);
const FOLDED = A([0.3, -0.7, 0.65], [-0.9, 0.25, 0.3], [-0.9, 0.3, 0.2]); // crossed on the chest
const HEAD_HANDS = A([0.63, 0.77, -0.13], [-0.98, 0.09, -0.16], [-0.85, 0.05, -0.5]); // hands behind the head: wrists 12 cm from its centre, elbows out and bent 122°
const GUARD = A([0.25, -0.75, 0.6], [-0.1, 0.85, 0.5], [-0.05, 0.9, 0.4]); // fists up by the chin
const HIPS_HANDS = A([0.55, -0.8, -0.2], [-0.2, -0.6, 0.75], [-0.3, -0.5, 0.8]); // hands on the hips
const SIDES_DOWN = A([0.2, -1, -0.05], [0.15, -1, -0.05], [0.1, -1, 0]); // lying: along the floor by the sides, once tipped
const GRAB_FRONT = A([0.3, 0.6, 0.6], [0.1, 0.7, 0.7]); // face down: holding on in front of the head, once tipped
const CLAV = [1, -0.18, -0.03]; // the collarbone at rest

/** Keys for posture p from frames: arms (for an upright trunk, pitched with it), body (body-space bones, as they are), and anything a key carries. */
function keysIn(p, frames) {
  return frames.map(({ arms = {}, body = {}, tr, d, legs, ...k }) => ({
    tilt: p.tilt,
    hands: 'fist',
    ...k,
    bones: { ...tip({ ...(tr ?? p.tr), ...arms }, d ?? p.d), ...(legs ?? p.legs), ...body },
  }));
}

// ---- sides ----
const LIMBS = { arm: ['clavicle', 'upperarm', 'forearm', 'hand'], leg: ['thigh', 'shin', 'foot'] };
const SIDE_BONES = [...LIMBS.arm, ...LIMBS.leg];
const mirrorDir = (v) => (Array.isArray(v) ? flip(v) : typeof v === 'number' ? -v : v);
/** Bare limb names as a left and a right bone, the right mirrored, in every key: once one key names a side, all must. */
function bySide(keys, names = SIDE_BONES) {
  for (const n of names) {
    for (const k of keys) {
      const v = k.bones[n];
      if (v === undefined) continue;
      delete k.bones[n];
      k.bones[`${n}.L`] ??= v;
      k.bones[`${n}.R`] ??= mirrorDir(v);
    }
  }
  return keys;
}
/** The key seen in a mirror: left and right swap, a side bend or twist goes the other way. */
function mirrorKey(k) {
  const bones = {};
  for (const [n, v] of Object.entries(k.bones)) {
    const [b, s] = n.split('.');
    bones[s ? `${b}.${s === 'L' ? 'R' : 'L'}` : n] = s || !SIDE_BONES.includes(b) ? mirrorDir(v) : v;
  }
  const out = { ...k, bones };
  if (k.twist) out.twist = -k.twist;
  if (k.roll) out.roll = -k.roll;
  if (k.move) out.move = [-k.move[0], k.move[1]];
  if (k.feet) out.feet = { L: flip(k.feet.R), R: flip(k.feet.L) };
  if (k.hold) out.hold = Object.fromEntries(Object.entries(k.hold).map(([e, h]) => [swapLR(e), mirrorHold(h)]));
  return out;
}
const swapLR = (n) => n.replace(/\.(L|R)$/, (_, s) => (s === 'L' ? '.R' : '.L'));
/** A hold target seen in a mirror: rig.js holdTarget's forms. */
function mirrorHold(h) {
  if (h[0] === 'floor') return ['floor', swapLR(h[1]), -(h[2] ?? 0), h[3]];
  if (h[0][0] === '@') return [`@${swapLR(h[0].slice(1))}`, -(h[1] ?? 0), h[2], h[3]];
  const [bone, f, side, gap] = h;
  return [swapLR(bone), f, Array.isArray(side) ? flip(side) : side === 'left' ? 'right' : side === 'right' ? 'left' : side, gap];
}
/** Only the left arm (or leg) moves; the other holds where it started. */
function oneSide(keys, limb) {
  bySide(keys);
  for (const k of keys) for (const n of LIMBS[limb]) if (keys[0].bones[`${n}.R`] !== undefined) k.bones[`${n}.R`] = keys[0].bones[`${n}.R`];
  return keys;
}
/** The left, then the right: [both at the start, left through, right through], with a rep's timing each. */
function alternate(keys, limb, up = 1, down = 1.4) {
  const [k0, k1] = oneSide([keys[0], keys[1]], limb);
  return { keys: [k0, k1, mirrorKey(k1)], cycle: [[0, 0.4], [1, up], [1, 0.3], [0, down], [2, up], [2, 0.3], [0, down]] };
}

// ---- timing ----
/** One rep: key 0 to key 1 and back, the lowering (eccentric) slower, 2 s against about 1 s (NSCA); a short pause at each end. */
const rep = (ecc) => (ecc ? [[0, 0.5], [1, 2], [1, 0.3], [0, 1.1]] : [[0, 0.5], [1, 1.1], [1, 0.4], [0, 2]]);
/** Into a position and held there. */
const HOLD = [[0, 0.6], [1, 1.4], [1, 5], [0, 1.4]];
/** Through keys in order and back. */
const there = (n, t = 0.8) => [...Array.from({ length: n }, (_, i) => [i, i ? t : 0.5]), ...Array.from({ length: n - 1 }, (_, i) => [n - 2 - i, t])];
/** A loop through keys at a pace (seconds per key). */
const loop = (n, t) => Array.from({ length: n }, (_, i) => [i, t]);

// ---- equipment ----
const BAR_LEN = { Barbell: 2.2, 'EZ Bar': 1.25, Smith: 2.2 };
/** What the hands hold for this equipment: 'mid' is one weight in both hands, 'L' or 'R' one hand's. */
function held(ex, o = {}) {
  const eq = o.eq ?? ex.eq;
  if (o.none) return [];
  if (BAR_LEN[eq] || o.bar) return [{ kind: 'bar', len: BAR_LEN[eq] ?? 1.3, plates: eq !== 'EZ Bar' && !o.light }];
  if (eq === 'Dumbbell') return o.mid ? [{ kind: 'bell', side: 'mid' }] : (o.sides ?? ['L', 'R']).map((side) => ({ kind: 'bell', side }));
  if (eq === 'Kettlebell') return o.mid ? [{ kind: 'kb', side: 'mid' }] : (o.sides ?? ['L', 'R']).map((side) => ({ kind: 'kb', side }));
  if (eq === 'Medicine Ball') return [{ kind: 'ball', r: 0.11 }];
  return [];
}

// ---- the archetypes ----
// Each returns a partial move: p (posture), keys (from keysIn, or ready-made), cycle or ecc (whether the
// rep opens with the lowering), view (0 from the front, 90 in profile), props, limb (what one side moves).
const fromMove = (id, extra = {}) => {
  const m = MOVES.find((x) => x.id === id);
  return { keys: structuredClone(m.keys), cycle: m.cycle, view: m.view, ground: m.ground, over: m.over, load: m.load, width: m.width, floor: m.floor, rests: m.rests, ...extra };
};

const T_ = {
  // Horizontal press on a bench (flat, incline, decline), the floor, a machine or a cable, upright.
  press(ex, { at = 'bench', bar, close, wide, floor }) {
    const p = P[floor ? 'floor' : at];
    const inArms = floor ? PRESS_FLOOR : close ? PRESS_CLOSE : wide ? PRESS_WIDE : PRESS_IN;
    const low = at === 'incline' ? -0.05 : at === 'decline' ? -0.17 : close ? -0.17 : -0.12;
    // On any bench the weight travels plumb, up and down over the shoulders (NSCA): the forearms upright under it, the arms ending straight over the shoulders, not out square to a sloped back.
    const top = tip(PRESS_OUT, -90);
    const under = tip(inArms, -90);
    return { p, width: close ? 0.17 : wide ? 0.43 : 0.36, keys: keysIn(p, [{ arms: PRESS_OUT, body: top, grip: bar && [0, 0.8], plumb: 1 }, { arms: inArms, body: { forearm: under.forearm, hand: under.hand }, grip: bar && [low, 0.15] }]), ecc: true, limb: 'arm' };
  },
  fly(ex, { at = 'bench' }) {
    const p = P[at];
    return { p, keys: keysIn(p, [{ arms: FLY_IN, body: tip(FLY_IN, -90) }, { arms: FLY_OUT }]), ecc: true, limb: 'arm' }; // the top plumb over the shoulders, as the press
  },
  crossover(ex, { low }) {
    const p = P.lean;
    const ins = low ? A([0.12, 0.42, 0.9], [0.04, 0.45, 0.9]) : A([0.12, -0.55, 0.85], [0.02, -0.5, 0.85]);
    const outs = low ? A([0.95, -0.35, -0.1], [0.9, -0.3, 0.3]) : A([0.95, 0.3, -0.12], [0.9, 0.2, 0.3]);
    const y = low ? 0.15 : 2.05;
    return { p, keys: keysIn(p, [{ arms: ins }, { arms: outs }]), ecc: false, view: 0, limb: 'arm', props: [line([1.05, y, 0.05], 'L', ex.eq === 'Band'), line([-1.05, y, 0.05], 'R', ex.eq === 'Band')] };
  },
  pecDeck() {
    const p = P.seatBack;
    return { p, keys: keysIn(p, [{ arms: A([1, 0.02, -0.12], [0.12, 1, 0.08], [0.1, 1, 0.05]) }, { arms: A([0.3, 0.02, 1], [0.08, 1, 0.15], [0.05, 1, 0.1]) }]), ecc: false, view: 0, limb: 'arm' };
  },
  reverseDeck() {
    const p = { ...P.seat, d: 10 };
    return { p, keys: keysIn(p, [{ arms: REACH }, { arms: A([1, 0, -0.15], [1, 0, 0.05]) }]), ecc: false, view: 0, limb: 'arm' };
  },
  pushUp(ex, { h = 0, close, wide, air }) {
    const top = Math.asin((0.33 + h) / 1.4) / RAD;
    const low = Math.asin((0.04 + h) / 1.4) / RAD;
    const lowArms = close ? { upperarm: [0.25, 0.45, -0.86], forearm: [-0.05, -0.85, 0.5], hand: [0, -0.15, 1] } : { upperarm: [0.64, 0.43, -0.64], forearm: [-0.15, -0.8, 0.55], hand: [0, -0.15, 1] };
    const fw = close ? 0.13 : wide ? 0.38 : 0.24;
    const reachZ = (1.38 * cos(top)) / cos(13.3);
    const keys = [
      { tilt: 90 - top, hands: 'open', air: air ? 0.1 : 0, bones: { ...plank(top), upperarm: [0.06, -1, 0], forearm: [0.02, -1, 0], hand: [0, -0.15, 1] } },
      { tilt: 90 - low, hands: 'open', bones: { ...plank(low), ...lowArms } },
    ];
    return { ground: 'hands', floor: [fw, reachZ, h], keys, ecc: true, props: h > 0.05 ? [{ kind: 'box', under: 'hands', size: [fw * 2 + 0.3, 0.4] }] : h < -0.05 ? [{ kind: 'box', under: 'feet', size: [0.5, 0.4] }] : [] };
  },
  // Overhead press: a bar from the front rack (or behind the neck), dumbbells or kettlebells, standing or seated.
  ohPress(ex, { at = 'stand', bar, neck, arnold, neutral }) {
    const p = P[at];
    if (bar) {
      const rack = neck ? [0.07, -0.08] : [0.03, 0.1];
      return {
        p, width: 0.27,
        keys: keysIn(p, [
          { arms: neck ? A([0.95, -0.12, -0.2], [-0.05, 1, -0.05]) : RACK_ARMS, grip: rack, tr: T(0, -2, 4, 2) },
          { arms: MID_ARMS, grip: [0.3, neck ? -0.02 : 0.1], tr: neck ? T(2, 4, 12, 10) : T(-2, -4, -10, -8) },
          { arms: OH_TOP, grip: [0.8, 0], tr: T(0, -1, 6, 4) },
        ]),
        cycle: [[0, 0.7], [1, 0.6], [2, 0.6], [2, 0.5], [1, 0.9], [0, 0.8]],
        limb: 'arm',
      };
    }
    if (arnold) return { p, keys: keysIn(p, [{ arms: OH_IN }, { arms: OH_LOW }, { arms: OH_TOP }]), cycle: [[0, 0.5], [1, 0.6], [2, 0.6], [2, 0.4], [1, 0.9], [0, 0.9]], limb: 'arm' };
    return { p, keys: keysIn(p, [{ arms: neutral ? OH_IN : OH_LOW }, { arms: OH_TOP }]), ecc: false, limb: 'arm' };
  },
  landmine(ex) {
    const p = P.stand;
    return { p, keys: keysIn(p, [{ arms: A([0.3, -0.75, 0.6], [-0.15, 0.55, 0.82]) }, { arms: A([0.12, 0.6, 0.8], [0.06, 0.6, 0.8]) }]), ecc: false, limb: 'arm', props: [{ kind: 'landmine' }] };
  },
  // A rack position, a dip of the knees and a drive: push press, jerks, thrusters.
  dipDrive(ex, { bar, split, squat, catchLow }) {
    const p = P.stand;
    const rackArms = bar ? RACK_ARMS : OH_IN;
    const top = bar ? { arms: OH_TOP, grip: [0.8, 0] } : { arms: OH_TOP };
    const rk = bar ? { grip: [0.03, 0.1] } : {};
    const keys = keysIn(p, [
      { arms: rackArms, ...rk },
      squat ? { arms: rackArms, ...rk, legs: SQUAT_LOW, tilt: 18, tr: T(32, 30, 16, 8), d: 0 } : { arms: rackArms, ...rk, legs: HALF, tilt: 4 },
      { ...top },
      ...(catchLow ? [{ ...top, ...(split ? { feet: { L: [0.1, 0.08, 0.4], R: [-0.1, 0.12, -0.45] }, drop: 0.12 } : { legs: HALF, tilt: 5 }) }] : []),
    ]);
    if (split) for (const k of keys) if (!k.feet) Object.assign(k, { feet: { L: [0.1, 0.08, 0], R: [-0.1, 0.08, 0] }, drop: 0 });
    const n = keys.length;
    return { p, width: 0.27, keys, cycle: n === 4 ? [[0, 0.6], [1, 0.4], [2, 0.3], [3, 0.25], [3, 0.4], [2, 0.6], [2, 0.3], [0, 1]] : [[0, 0.6], [1, 0.45], [2, 0.35], [2, 0.6], [0, 1.1]], over: split ? 'feet' : undefined, limb: 'arm' };
  },
  dip(ex, { chest }) {
    const lean = chest ? 25 : 6;
    const legs = L([0.08, -1, 0.25], [0.04, -0.6, -0.8], [0, -0.5, -0.85]);
    return {
      ground: 'hang', props: [BARS], ecc: true,
      keys: [
        { tilt: lean * 0.6, hands: 'fist', bones: { ...T(lean, lean, lean - 8, lean - 12), ...A([0.2, -1, -0.02], [0.08, -1, 0.02], [0.04, -1, 0.1]), ...legs } },
        { tilt: lean, hands: 'fist', bones: { ...T(lean + 10, lean + 12, lean, lean - 6), ...A([0.22, -0.1, -1], [0.06, -1, 0.12], [0.03, -1, 0.15]), ...legs } },
      ],
    };
  },
  benchDip() {
    return {
      // The palms on the bench's edge behind, fingers forward over it; the hips drop past the edge, close to it.
      ground: 'free', ecc: true, props: [{ kind: 'box', under: 'hands', size: [0.5, 0.4], behind: true, at: 1 }],
      keys: [
        { tilt: 0, hands: 'open', palms: 'down', bones: { ...T(4, 2, 6, 4), ...A([0.14, -1, -0.3], [0.08, -1, -0.25], [0.05, -0.35, 1]), ...L([0.06, -0.52, 0.85], [0.04, -0.52, 0.85], [0, 1, 0.2]) } },
        { tilt: 0, hands: 'open', palms: 'down', bones: { ...T(8, 6, 10, 6), ...A([0.15, -0.15, -1], [0.06, -1, 0.05], [0.04, -0.35, 1]), ...L([0.06, -0.23, 0.97], [0.04, -0.23, 0.97], [0, 1, 0.2]) } },
      ],
    };
  },
  handstand() {
    const legs = L([0.06, 1, 0.02], [0.04, 1, 0.02], [0, 0.3, -1]);
    return {
      ground: 'free', ecc: true, view: 90,
      keys: [
        { tilt: 180, hands: 'open', bones: { spine: [0, -1, 0], chest: [0, -1, 0.02], neck: [0, -1, 0.1], head: [0, -1, 0.2], ...A([0.25, -1, 0], [0.12, -1, 0], [0, -0.1, 1]), ...legs } },
        { tilt: 180, hands: 'open', bones: { spine: [0, -1, 0.05], chest: [0, -1, 0.08], neck: [0, -1, 0.2], head: [0, -1, 0.35], ...A([0.6, -0.5, -0.4], [-0.1, -1, 0.1], [0, -0.1, 1]), ...legs } },
      ],
    };
  },
  // Rows bent over a hinge: a bar (onto the lower ribs), dumbbells or kettlebells.
  row(ex, { at = 'bent', bar, wide, under }) {
    const p = P[at];
    const topArms = wide ? A([0.95, 0.15, -0.3], [0.05, -1, 0.1]) : A([0.3, 0.1, -0.95], [0, -1, 0.1], [0, -1, 0.1]);
    return {
      p, width: wide ? 0.4 : under ? 0.2 : 0.26, over: bar ? 'bar' : undefined, load: bar ? 0.6 : 0.3,
      keys: keysIn(p, [{ body: ARMS_DOWN, grip: bar && [-0.5, 0.56] }, { body: topArms, grip: bar && [-0.27, 0.16] }]),
      ecc: false, limb: 'arm', view: wide ? 0 : 90,
    };
  },
  oneArmRow(ex) {
    const p = P.deep;
    const keys = keysIn(p, [
      { body: { ...ARMS_DOWN, 'upperarm.R': [-0.12, -0.9, 0.42], 'forearm.R': [-0.08, -1, 0.3], 'hand.R': [0, -0.3, 1] } },
      { body: { ...A([0.3, 0.1, -0.95], [0, -1, 0.1]), 'upperarm.R': [-0.12, -0.9, 0.42], 'forearm.R': [-0.08, -1, 0.3], 'hand.R': [0, -0.3, 1] } },
    ]);
    return { p, keys: oneSide(keys, 'arm'), ecc: false, props: [{ kind: 'box', under: 'hand.R', size: [0.4, 0.9] }], one: true };
  },
  seatedRow(ex, { high, kneel, chestPad }) {
    const p = kneel ? P.kneel : chestPad ? { ...P.seat, d: 4 } : high ? P.seat : P.lowSeat;
    const start = high ? A([0.15, 0.62, 0.78], [0.1, 0.62, 0.78]) : A([0.1, -0.12, 1], [0.06, -0.1, 1], [0.04, -0.1, 1]);
    const end = high ? A([0.35, -0.55, -0.75], [0.05, 0.6, 0.8]) : A([0.25, -0.7, -0.66], [0.04, 0.05, 1], [0.02, 0.05, 1]);
    const lean = high || chestPad ? 0 : 18;
    const anchor = high ? [0, 2.25, 0.95] : [0, 0.35, 1.25];
    return { p, keys: keysIn(p, [{ arms: start, d: (p.d ?? 0) + lean }, { arms: end, d: (p.d ?? 0) - (high ? 0 : 6) }]), ecc: false, limb: 'arm', props: ex.eq === 'Cable' || ex.eq === 'Band' ? [line(anchor, 'mid', ex.eq === 'Band'), { kind: 'stack', to: anchor }] : [] };
  },
  padRow(ex, { bar }) {
    const p = P.chestPad;
    return { p, width: 0.26, keys: keysIn(p, [{ body: ARMS_DOWN }, { body: A([0.3, 0.2, -0.93], [0.02, -1, 0.1]) }]), ecc: false, limb: 'arm', bar };
  },
  invertedRow() {
    const body = (t) => T(t, t, t + 5, t + 10);
    const legs = (t) => { const v = pitch([0, -1, 0], t); return L([0.06, v[1], v[2]], [0.04, v[1], v[2]], [0, 0.8, 0.6]); };
    return {
      ground: 'hang', props: [RACK], ecc: false, width: 0.3,
      keys: [
        { tilt: -75, hands: 'fist', bones: { ...body(-75), ...legs(-75), ...A([0.15, 1, 0.05], [0.1, 1, 0.05]) } },
        { tilt: -55, hands: 'fist', bones: { ...body(-55), ...legs(-55), ...A([0.4, -0.89, 0.05], [0.05, 1, 0.1]) } },
      ],
    };
  },
  facePull() {
    const p = P.stand;
    const anchor = [0, 1.75, 1.3];
    return { p, keys: keysIn(p, [{ body: A([0.2, 0.12, 1], [0.12, 0.12, 1]) }, { body: A([0.95, 0.12, -0.25], [-0.3, 0.6, 0.75], [-0.2, 0.7, 0.65]) }]), ecc: false, view: 0, limb: 'arm', props: [line(anchor), { kind: 'stack', to: anchor }] };
  },
  reverseFly(ex, { at = 'deep', apart, cable }) {
    const p = P[at];
    if (apart) return { p: P.stand, keys: keysIn(P.stand, [{ arms: REACH }, { arms: A([1, 0, -0.1], [1, 0, 0.05]) }]), ecc: false, view: 0, limb: 'arm' };
    const pr = at === 'proneBench';
    const down = pr ? A([0.1, -1, 0.1], [0.08, -1, 0.15]) : A([0.1, -1, 0.15], [0.08, -1, 0.2], [0.06, -1, 0.2]);
    const outs = A([1, -0.1, -0.15], [0.95, -0.15, 0.15], [0.95, -0.15, 0.15]);
    return { p, keys: keysIn(p, [{ body: down }, { body: outs }]), ecc: false, view: 0, limb: 'arm', props: cable ? [line([-1, 0.2, 0.3], 'L'), line([1, 0.2, 0.3], 'R')] : [] };
  },
  pullover(ex, { bent }) {
    const p = P.bench;
    const fore = bent ? [0.08, 0.62, 0.78] : null;
    return { p, keys: keysIn(p, [{ arms: A([0.12, 0.02, 1], fore ?? [0.08, 0.02, 1]) }, { arms: A([0.12, 0.95, -0.3], fore ? [0.05, 1, 0.4] : [0.1, 0.96, -0.25]) }]), ecc: true, limb: 'arm' };
  },
  // Hanging pull-ups and chin-ups (from MOVES), muscle-ups over the bar.
  pullUp(ex, { width = 0.36, muscle }) {
    const m = fromMove('pullup', { width, props: [RACK] });
    if (muscle) {
      m.keys.push({ tilt: 0, hands: 'fist', grip: [-0.45, 0.14], bones: { ...T(10, 8, 6, 2), ...A([0.25, -0.9, -0.4], [0.05, -1, 0.1]), ...HANGL } });
      m.cycle = [[0, 0.6], [1, 0.7], [2, 0.6], [2, 0.4], [1, 0.8], [0, 1]];
    }
    return m;
  },
  pulldown(ex, { width = 0.38, neck, one, kneel }) {
    const p = kneel ? P.kneel : P.seat;
    const anchor = [0, 2.6, 0.1];
    if (one) return { p, keys: keysIn(p, [{ arms: OVERHEAD }, { arms: A([0.55, -0.7, -0.25], [0.05, 1, 0.1]) }]), ecc: false, limb: 'arm', props: [line(anchor, 'L', ex.eq === 'Band')], one: true };
    return { p, width, keys: keysIn(p, [{ arms: OVERHEAD, grip: [0.78, 0.05] }, { arms: A([0.75, -0.5, -0.3], [0.05, 1, 0.1]), grip: neck ? [0.06, -0.08] : [0.02, 0.14], d: neck ? 12 : -10 }]), ecc: false, props: [{ kind: 'bar', len: 1.2, plates: false }, line(anchor), { kind: 'stack', to: [0, 2.6, -0.35] }] };
  },
  straightArm(ex) {
    const p = { ...P.lean, d: 25, tilt: 18 };
    const anchor = [0, 2.1, 0.95];
    return { p, keys: keysIn(p, [{ body: A(g(150, 90), g(152, 90)) }, { body: A(g(12, 90), g(14, 90)) }]), ecc: false, props: [{ kind: 'bar', len: 0.9, plates: false }, line(anchor), { kind: 'stack', to: anchor }] };
  },
  shrug(ex, { behind }) {
    const p = P.stand;
    const g0 = behind ? [-0.6, -0.14] : [-0.6, 0.1];
    const arms = behind ? A([0.1, -1, -0.2], [0.06, -1, -0.15]) : HANG;
    return { p, width: 0.25, keys: keysIn(p, [{ arms, grip: BAR_LEN[ex.eq] && g0, body: { clavicle: [1, -0.12, 0] } }, { arms, grip: BAR_LEN[ex.eq] && g0, body: { clavicle: [0.86, 0.5, -0.06] } }]), ecc: false, view: 0, limb: 'arm' };
  },
  uprightRow(ex, { bar }) {
    const p = P.stand;
    return { p, width: 0.14, keys: keysIn(p, [{ arms: HANG, grip: bar && [-0.6, 0.1] }, { arms: A([0.9, 0.25, 0.05], [-0.6, -0.55, 0.45]), grip: bar && [-0.06, 0.12] }]), ecc: false, view: 0, limb: 'arm' };
  },
  // Elbow flexion: standing, on an incline, over a preacher pad, the knee, an incline face down, lying, overhead.
  curl(ex, { at = 'stand', drag, overhead, behind }) {
    if (at === 'incline') return { p: P.incline, keys: keysIn(P.incline, [{ body: A([0.1, -1, -0.12], [0.07, -1, -0.08]) }, { body: A([0.1, -1, -0.12], g(130, 90)) }]), ecc: false, limb: 'arm' };
    if (at === 'preacher') return { p: { ...P.seat, d: 15, tilt: 6 }, keys: keysIn({ ...P.seat, d: 15, tilt: 6 }, [{ body: A([0.08, -0.7, 0.7], g(52, 90)) }, { body: A([0.08, -0.7, 0.7], g(160, 90)) }]), ecc: false, limb: 'arm', props: [{ kind: 'pad', under: 'upperarm' }] }; // the seat comes with the posture
    if (at === 'knee') {
      const keys = keysIn(P.seatLean, [
        { body: { ...A([0.12, -1, 0.25], [0.05, -1, 0.3]), 'upperarm.R': [-0.15, -0.9, 0.45], 'forearm.R': [-0.1, -0.8, 0.6] } },
        { body: { ...A([0.12, -1, 0.25], [-0.15, 0.55, 0.82]), 'upperarm.R': [-0.15, -0.9, 0.45], 'forearm.R': [-0.1, -0.8, 0.6] } },
      ]);
      return { p: P.seatLean, keys: oneSide(keys, 'arm'), ecc: false, one: true };
    }
    if (at === 'chestPad') return { p: P.chestPad, keys: keysIn(P.chestPad, [{ body: A([0.06, -1, 0.05], [0.04, -1, 0.06]) }, { body: A([0.06, -1, 0.05], g(130, 90)) }]), ecc: false, limb: 'arm' };
    if (at === 'floor') return { p: P.floorLong, keys: keysIn(P.floorLong, [{ body: A([0.12, 1, 0.05], [0.08, 1, 0.1]) }, { body: A([0.12, 1, 0.05], [0.02, -0.5, -0.87]) }]), ecc: false, limb: 'arm' };
    if (overhead) return { p: P.stand, keys: keysIn(P.stand, [{ body: A([1, 0.1, 0], [1, 0.12, 0.05]) }, { body: A([1, 0.1, 0], [-0.25, 0.95, 0.1]) }]), ecc: false, view: 0, limb: 'arm', props: [line([1.35, 1.7, 0], 'L'), line([-1.35, 1.7, 0], 'R')] };
    const upper = behind ? [0.1, -0.95, -0.3] : [0.1, -1, 0.04];
    const top = drag ? A([0.12, -0.75, -0.65], [0.05, 0.55, 0.83]) : A(behind ? upper : [0.1, -1, 0.15], [0.02, 0.75, 0.66], [0, 0.75, 0.66]);
    return { p: P.stand, keys: keysIn(P.stand, [{ body: A(upper, [0.07, -1, 0.06], [0.05, -1, 0.06]) }, { body: top }]), ecc: false, limb: 'arm' };
  },
  // Elbow extension: cable pushdown, overhead, lying (skull crusher), kickback, over a pad.
  pushdown(ex, { one }) {
    const p = P.lean;
    const anchor = [0, 2.1, 0.5];
    return { p, keys: keysIn(p, [{ body: A([0.1, -1, 0.06], [0.05, 0.25, 1]) }, { body: A([0.1, -1, 0.06], [0.06, -1, 0.15]) }]), ecc: false, limb: 'arm', props: [line(anchor, one ? 'L' : 'mid', ex.eq === 'Band'), { kind: 'stack', to: anchor }], one };
  },
  overheadExt(ex, { at = 'stand', cable, one }) {
    const p = P[at];
    if (cable) {
      const q = { ...P.stand, d: 30, tilt: 18 };
      const anchor = [0, 0.4, -0.7];
      return { p: q, keys: keysIn(q, [{ arms: A([0.37, 0.87, 0.31], [-0.72, -0.46, -0.52]) }, { arms: A([0.37, 0.87, 0.31], [0.15, 0.97, 0.15]) }]), ecc: false, limb: 'arm', props: [line(anchor), { kind: 'stack', to: anchor }] };
    }
    return { p, keys: keysIn(p, [{ arms: A([0.37, 0.87, 0.31], [-0.72, -0.46, -0.52]) }, { arms: A([0.37, 0.87, 0.31], [0.15, 0.97, 0.15]) }]), ecc: true, limb: 'arm', mid: !one };
  },
  skull(ex, { at = 'bench' }) {
    const p = P[at];
    return { p, keys: keysIn(p, [{ arms: A([0.1, 0.22, 1], [0.08, 0.15, 1]) }, { arms: A([0.1, 0.22, 1], [0.04, 1, 0.15]) }]), ecc: true, limb: 'arm' };
  },
  kickback(ex, { seated }) {
    const p = seated ? { ...P.seatLean, d: 60, tilt: 40 } : P.deep;
    return { p, keys: keysIn(p, [{ body: A([0.08, 0.15, -1], [0.04, -1, 0.05]) }, { body: A([0.08, 0.15, -1], [0.07, 0.2, -1]) }]), ecc: false, limb: 'arm' };
  },
  padExt() {
    const p = P.seat;
    return { p, keys: keysIn(p, [{ body: A([0.08, -0.5, 0.86], [0.02, 0.6, 0.8]) }, { body: A([0.08, -0.5, 0.86], [0.06, -0.5, 0.86]) }]), ecc: false, limb: 'arm' };
  },
  // Shoulder raises: to the side, the front, bent over (rear), a Y face down, rotations at the elbow.
  raise(ex, { dir = 'side', at = 'stand', over, partial }) {
    const p = P[at];
    if (dir === 'front') {
      const topEl = over ? 170 : 95;
      return { p, keys: keysIn(p, [{ arms: A([0.1, -1, 0.1], [0.08, -1, 0.12]) }, { arms: A(g(topEl, 85), g(topEl - 4, 85)) }]), ecc: false, limb: 'arm', view: 90 };
    }
    if (dir === 'y') {
      const q = P.chestPad;
      return { p: q, keys: keysIn(q, [{ body: A([0.08, -1, 0.05], [0.06, -1, 0.06]) }, { body: A([0.5, 0.6, 0.62], [0.48, 0.6, 0.64]) }]), ecc: false, view: 0, limb: 'arm' };
    }
    // A cable or band raise: each hand its own handle, the cable from a low pulley beside it and a little behind, clear of the body.
    const band = ex.eq === 'Band';
    const props = ex.eq === 'Cable' || band ? [line([0.9, 0.12, -0.15], 'L', band), line([-0.9, 0.12, -0.15], 'R', band)] : [];
    if (dir === 'scaption') return { p, keys: keysIn(p, [{ arms: HANG }, { arms: A(g(100, 35), g(98, 35)) }]), ecc: false, view: 0, limb: 'arm', props };
    const el = partial ? 55 : 90;
    return {
      p, ...(at === 'stand' && { tr: T(8, 8, 8, 5) }),
      keys: keysIn(p, [{ arms: A([0.25, -1, 0.12], [0.25, -1, 0.25], [0.2, -1, 0.2]) }, { arms: A(g(el, 14), g(el - 6, 22), g(el - 8, 24)) }]),
      ecc: false, view: 0, limb: 'arm', props,
    };
  },
  rotation(ex, { inward }) {
    const p = P.stand;
    const keys = keysIn(p, [{ body: A([0.08, -1, 0.02], [-0.5, 0, 0.87]) }, { body: A([0.08, -1, 0.02], [0.85, 0, 0.5]) }]);
    if (inward) keys.reverse();
    return { p, keys, ecc: false, view: 0, limb: 'arm', one: true, props: ex.eq === 'Cable' || ex.eq === 'Band' ? [line(inward ? [0.9, 1.0, 0.2] : [-0.7, 1.0, 0.2], 'L', ex.eq === 'Band')] : [] };
  },
  // Squats: bar on the back (MOVES), in front, a weight at the chest, overhead, wide; machines.
  squat(ex, { arms = 'back', wide, box, deep = true }) {
    const legsLow = wide ? L([0.75, 0.0, 0.66], [0.15, -1, 0.05], 35) : deep ? SQUAT_LOW : L([0.2, -0.45, 0.85], [-0.1, -1, -0.45], 20);
    const legsTop = wide ? L([0.28, -1, 0.02], [0.24, -1, 0], 35) : SQUAT_TOP;
    const set = {
      back: { arms: BACK_ARMS, grip: [0.06, -0.07], tr0: T(12, 10, 12, 6), tr1: T(36, 40, 32, 26), tilt: [8, 15], width: SHELF, shelf: true, lean: [0, 40] },
      front: { arms: FRONT_ARMS, grip: [0.02, 0.14], tr0: T(4, 2, 6, 4), tr1: T(30, 28, 16, 8), tilt: [4, 18], width: 0.24, lean: [0, 26] },
      goblet: { arms: GOBLET, tr0: T(4, 2, 6, 4), tr1: T(22, 20, 14, 8), tilt: [3, 12], lean: [0, 20] },
      overhead: { arms: WIDE_UP, grip: [0.85, -0.03], tr0: T(2, 0, 4, 2), tr1: T(32, 28, 14, 6), tilt: [3, 18], width: 0.55, lean: [0, 0] },
      forward: { arms: REACH, tr0: T(2, 0, 4, 2), tr1: T(30, 30, 20, 12), tilt: [3, 14], lean: [0, 0] },
      zercher: { arms: A([0.15, -0.65, 0.75], [0.02, 0.6, 0.8]), tr0: T(4, 2, 6, 4), tr1: T(24, 22, 14, 8), tilt: [4, 12], lean: [0, 22] },
    }[arms];
    const k = (i) => ({ arms: tip(set.arms, set.lean[i]), grip: set.grip, tr: i ? set.tr1 : set.tr0, legs: i ? legsLow : legsTop, tilt: set.tilt[i] });
    return {
      p: P.stand, width: set.width, shelf: set.shelf, over: set.grip && arms !== 'overhead' ? 'bar' : undefined, load: set.grip ? 1 : 0.3,
      keys: keysIn(P.stand, [k(0), k(1)]), ecc: true, mid: true,
      props: box ? [{ kind: 'box', under: 'hips', at: 1, size: [0.4, 0.4] }] : [],
    };
  },
  legPress(ex, { calf }) {
    const p = { ...P.incline, d: -60, tilt: -60, props: [SEAT, BACK] };
    const foot = [0, 0.71, -0.71];
    const bent = calf ? L([0.1, 0.66, 0.74], [0.06, 0.66, 0.74], [0, 0.8, -0.6]) : L([0.14, 0.99, 0.08], [0.06, 0.05, 1], foot);
    const straight = calf ? L([0.1, 0.66, 0.74], [0.06, 0.66, 0.74], [0, 0.45, 0.89]) : L([0.1, 0.66, 0.74], [0.06, 0.68, 0.73], foot);
    return { p, keys: keysIn(p, [{ arms: A([0.25, -0.9, 0.3], [0.1, -0.5, 0.86]), legs: straight }, { arms: A([0.25, -0.9, 0.3], [0.1, -0.5, 0.86]), legs: bent }]), ecc: !calf, props: [{ kind: 'platform' }], view: 90 };
  },
  pistol(ex, { box }) {
    const p = P.stand;
    const rest = { 'thigh.R': g(25, 92), 'shin.R': g(22, 92), 'foot.R': 'level' };
    const keys = keysIn(p, [
      { arms: REACH, tr: T(4, 2, 6, 4), legs: { ...L([0.08, -1, 0.02], [0.07, -1, 0], 'level'), ...rest } },
      { arms: REACH, tr: T(35, 30, 20, 10), tilt: 14, legs: { ...L([0.12, 0.2, 0.97], [0.04, -1, -0.55], 'level'), 'thigh.R': g(95, 92), 'shin.R': g(95, 92), 'foot.R': [0, 0.4, 1] } },
    ]);
    return { p, keys: bySide(keys), ecc: true, over: 'feet', props: box ? [{ kind: 'box', under: 'hips', at: 1, size: [0.4, 0.4] }] : [] };
  },
  sissy() {
    const p = P.stand;
    return { p, keys: keysIn(p, [{ arms: REACH }, { arms: REACH, tr: T(-25, -25, -15, -8), d: 0, tilt: -15, legs: L([0.1, -0.35, 0.94], [0.05, -1, -0.45], [0, -0.7, 0.7]) }]), ecc: true, over: 'feet' };
  },
  // Hip hinges: deadlifts (MOVES), Romanian and stiff-legged, sumo, good mornings, one-legged.
  deadlift(ex, { sumo, rack, deficit, hands = 'bar' }) {
    const m = fromMove('deadlift');
    if (hands !== 'bar') m.over = undefined;
    if (sumo) {
      for (const [i, k] of m.keys.entries()) Object.assign(k.bones, i < 2 ? L([0.55, i ? -0.55 : -0.3, i ? 0.6 : 0.75], [0.15, -1, -0.05], 35) : L([0.28, -1, 0], [0.24, -1, 0], 35));
      m.keys[0].tilt = 45;
      m.keys[1].tilt = 32;
    }
    if (rack) {
      m.keys = m.keys.slice(1);
      m.cycle = [[0, 0.5], [1, 0.8], [1, 0.6], [0, 1.2]];
    }
    if (deficit) m.props = [{ kind: 'box', under: 'feet', size: [0.7, 0.5] }];
    return m;
  },
  rdl(ex, { stiff, one, legs = 'bar' }) {
    const p = P.stand;
    const top = { arms: LOCKOUT, tr: T(0, -2, 5, 3) }; // the bar against the front of the thighs, as a deadlift ends
    const low = { tilt: 72, tr: T(76, 76, 70, 62), d: 0, legs: stiff ? L([0.08, -1, 0.2], [0.04, -1, -0.05]) : L([0.08, -1, 0.3], [0.02, -1, -0.12]), body: ARMS_DOWN };
    if (one) {
      const keys = keysIn(p, [
        { ...top, legs: { ...STAND, 'thigh.R': [-0.08, -1, -0.1], 'shin.R': [-0.07, -1, -0.12] } },
        { tilt: 85, tr: T(90, 90, 84, 75), d: 0, body: ARMS_DOWN, legs: { ...L([0.08, -1, 0.25], [0.02, -1, -0.1]), 'thigh.R': [-0.05, -0.087, -0.996], 'shin.R': [-0.04, -0.087, -0.996], 'foot.R': [0, -1, -0.1] } },
      ]);
      return { p, keys: bySide(keys), ecc: true, over: 'feet', load: 0.25 };
    }
    return { p, keys: keysIn(p, [top, low]), ecc: true, over: legs === 'bar' ? 'bar' : undefined, load: 0.8 };
  },
  goodMorning(ex, { seated }) {
    const p = seated ? P.seat : P.stand;
    return {
      p, width: SHELF, shelf: true,
      keys: keysIn(p, [
        { arms: BACK_ARMS, grip: [0.06, -0.07], tr: T(0, -2, 5, 3) },
        { arms: BACK_ARMS, grip: [0.06, -0.07], tilt: seated ? 40 : 70, d: seated ? 48 : 76, tr: T(0, 0, -6, -14), ...(seated ? {} : { legs: L([0.08, -1, 0.22], [0.03, -1, -0.08]) }) },
      ]),
      ecc: true, over: seated ? undefined : 'mass', load: 0.5,
    };
  },
  hipThrust(ex, { bridge, one, bar }) {
    const arms = bar ? { grip: [-0.5, 0.2] } : {};
    const armsOn = bar ? A([0.35, -0.75, 0.55], [0, 0.3, 1]) : SIDES_DOWN;
    if (bridge) {
      const keys = [
        { tilt: -90, hands: bar ? 'fist' : 'open', ...arms, bones: { ...T(-88, -91, -86, -82), ...tip(armsOn, -90), ...KNEES_UP } },
        { tilt: -117, hands: bar ? 'fist' : 'open', ...arms, bones: { ...T(-117, -112, -98, -88), ...tip(armsOn, -117), ...L([0.1, 0.45, 0.9], [0.05, -0.93, -0.37]) } },
      ];
      if (one) {
        bySide(keys);
        keys[0].bones['thigh.R'] = [-0.08, 0.72, 0.68];
        keys[0].bones['shin.R'] = [-0.06, 0.72, 0.68];
        keys[1].bones['thigh.R'] = [-0.08, 0.45, 0.9];
        keys[1].bones['shin.R'] = [-0.06, 0.45, 0.9];
      }
      return { ground: 'back', keys, ecc: false, width: 0.3 };
    }
    return {
      ground: 'back', width: 0.3, ecc: false, props: [{ kind: 'box', under: 'chest', size: [0.9, 0.4] }],
      keys: [
        { tilt: -50, hands: 'fist', ...arms, bones: { ...T(-50, -55, -50, -30), ...tip(armsOn, -50), ...L([0.12, 0.6, 0.8], [0.05, -1, -0.15]) } },
        { tilt: -90, hands: 'fist', ...arms, bones: { ...T(-90, -92, -80, -55), ...tip(armsOn, -90), ...L([0.12, 0, 1], [0.05, -1, 0]) } },
      ],
    };
  },
  backExt(ex, { floor, reverse, superman }) {
    if (reverse) return { ground: 'front', fix: true, up: 0.45, props: [FLAT], keys: [{ tilt: 90, hands: 'fist', bones: { ...T(90, 90, 75, 65), ...tip(GRAB_FRONT, 90), ...L([0.08, -1, 0], [0.06, -1, 0]) } }, { tilt: 90, hands: 'fist', bones: { ...T(90, 90, 75, 65), ...tip(GRAB_FRONT, 90), ...L([0.06, 0.12, -1], [0.04, 0.12, -1]) } }], ecc: false };
    if (floor) {
      const armsUp = superman ? A([0.25, 0.2, 0.95], [0.2, 0.25, 0.95]) : A([0.15, -0.15, -1], [0.1, -0.2, -1]);
      return {
        ground: 'front', ecc: false,
        keys: [
          { tilt: 90, hands: 'open', bones: { ...T(90, 90, 80, 72), ...(superman ? A([0.2, -0.05, 1], [0.15, -0.05, 1]) : A([0.15, -0.1, -1], [0.1, -0.1, -1])), ...PRONE } },
          { tilt: 90, hands: 'open', bones: { ...T(78, 68, 58, 52), ...armsUp, ...L([0.06, 0.22, -0.97], [0.04, 0.22, -0.97], [0, -0.3, -1]) } },
        ],
      };
    }
    const legs = L([0.06, -0.71, -0.71], [0.04, -0.71, -0.71], [0, -1, 0.2]);
    return {
      ground: 'pad', fix: true, up: 0.12, ecc: true, props: [{ kind: 'box', under: 'hips', size: [0.4, 0.3] }],
      keys: [
        { tilt: 45, hands: 'fist', bones: { ...T(45, 42, 35, 25), ...tip(FOLDED, 45), ...legs } },
        { tilt: 120, hands: 'fist', bones: { ...T(125, 128, 120, 110), ...tip(FOLDED, 125), ...legs } },
      ],
    };
  },
  pullThrough(ex) {
    const p = P.stand;
    const anchor = [0, 0.15, -1.1];
    return { p, keys: keysIn(p, [{ body: A([0.04, -1, 0.08], [0.02, -1, 0.05]), tr: T(0, -2, 5, 3) }, { tilt: 65, tr: T(70, 70, 60, 50), d: 0, legs: L([0.1, -1, 0.35], [0.02, -1, -0.12]), body: A([0.02, -0.75, -0.66], [0.01, -0.7, -0.7]) }]), ecc: true, props: [line(anchor, 'mid', ex.eq === 'Band'), { kind: 'stack', to: anchor }] };
  },
  swing(ex, { high }) {
    const p = P.stand;
    return {
      p, mid: true,
      keys: keysIn(p, [
        { tilt: 62, tr: T(66, 62, 52, 40), d: 0, legs: L([0.12, -1, 0.45], [0.03, -1, -0.12]), body: A([0.02, -0.72, -0.7], [0.01, -0.7, -0.72]) },
        { tilt: 0, tr: T(-2, -4, 4, 2), d: 0, body: high ? A(g(170, 90), g(170, 90)) : A(g(90, 90), g(92, 90)) },
      ]),
      cycle: [[0, 0.3], [1, 0.55], [1, 0.1], [0, 0.6]],
    };
  },
  // Olympic lifts: from the floor (or the hang), up through the hips onto the toes, caught in front or overhead.
  olympic(ex, { snatch, hang, power, split, pull }) {
    const dl = MOVES.find((x) => x.id === 'deadlift').keys;
    const start = structuredClone(hang ? dl[1] : dl[0]);
    const hangKey = structuredClone(dl[1]);
    // Fully extended, the bar brushing the hip crease: arms straight, a little forward of the shoulders leaning back past it.
    const ext = { tilt: -4, hands: 'fist', bones: { ...T(-4, -6, 2, 2), ...L([0.06, -1, 0.02], [0.05, -1, -0.04], [0, -0.75, 0.66]), ...A([0.05, -1, 0.16], [0.02, -1, 0.18], [0.02, -1, 0.15]), clavicle: [0.86, 0.5, -0.06] } };
    const wide = snatch ? 0.5 : 0.26;
    let caught;
    if (pull) caught = { tilt: 0, hands: 'fist', grip: [-0.06, 0.12], bones: { ...T(0, -2, 4, 2), ...STAND, ...A([0.9, 0.25, 0.05], [-0.6, -0.55, 0.45]) } };
    else if (snatch) caught = { tilt: power ? 5 : 18, hands: 'fist', grip: [0.85, -0.03], bones: { ...(power ? T(6, 4, 4, 2) : T(32, 28, 14, 6)), ...(power ? HALF : SQUAT_LOW), ...WIDE_UP } };
    else caught = { tilt: power ? 5 : 18, hands: 'fist', grip: [0.02, 0.14], bones: { ...(power ? T(6, 4, 6, 4) : T(30, 28, 16, 8)), ...(power ? HALF : SQUAT_LOW), ...tip(FRONT_ARMS, power ? 0 : 26) } };
    if (split && !pull) Object.assign(caught, { feet: { L: [0.1, 0.08, 0.42], R: [-0.1, 0.12, -0.47] }, drop: 0.15 });
    const stood = { ...structuredClone(caught), tilt: 0, bones: { ...caught.bones, ...T(0, -1, 5, 3), ...STAND } };
    delete stood.feet;
    delete stood.drop;
    const keys = [start, hangKey, ext, caught, stood];
    if (split) for (const k of keys) if (!k.feet) Object.assign(k, { feet: { L: [0.1, 0.08, 0], R: [-0.1, 0.08, 0] }, drop: 0 });
    return {
      width: wide, over: split ? 'feet' : undefined, load: 0.8, rests: !hang, keys,
      cycle: [[0, 0.6], [1, 0.45], [2, 0.3], [3, 0.3], [3, 0.3], [4, 0.6], [4, 0.6], [1, 1.1], [0, 0.7]],
    };
  },
  windmill(ex) {
    const p = P.wide;
    return {
      p, view: 0,
      keys: keysIn(p, [
        { body: { ...A([0.08, 1, 0], [0.04, 1, 0]), 'upperarm.R': [-0.1, -1, 0.05], 'forearm.R': [-0.07, -1, 0.06], 'hand.R': [-0.05, -1, 0.06] }, tr: T(0, 0, 4, 3) },
        { tilt: 25, body: { ...SB(-55, 20), ...A([0.08, 1, 0], [0.04, 1, 0]), 'upperarm.R': [-0.1, -1, 0.1], 'forearm.R': [-0.07, -1, 0.1], 'hand.R': [-0.05, -1, 0.1] }, tr: {} },
      ]).map((k) => bySide([k])[0]),
      ecc: true, over: 'feet', sides: ['L'], one: true,
      grasp: 'over', // locked out overhead, the palm forward (the bell over the back of the forearm)
    };
  },
  kickback_leg(ex, { stand, straight, side }) {
    if (stand) {
      const p = P.stand;
      const end = side ? { 'thigh.L': g(40, 0), 'shin.L': g(40, 0) } : { 'thigh.L': g(35, -90), 'shin.L': g(35, -90) };
      return { p, keys: bySide(keysIn(p, [{ arms: HIPS_HANDS, legs: { ...STAND, 'thigh.L': [0.08, -1, 0], 'shin.L': [0.07, -1, 0] } }, { arms: HIPS_HANDS, legs: { ...STAND, ...end } }])), ecc: false, over: 'feet', view: side ? 0 : 90 };
    }
    const p = P.fours;
    const kneeIn = { 'thigh.L': [0.08, -1, 0.15], 'shin.L': [0.04, -0.05, -1] };
    const out = straight ? { 'thigh.L': [0.06, 0.2, -0.98], 'shin.L': [0.04, 0.2, -0.98] } : { 'thigh.L': [0.06, 0.25, -0.97], 'shin.L': [0.04, 1, 0] };
    return { p, keys: bySide(keysIn(p, [{ body: A([0.08, -1, 0], [0.04, -1, 0], [0, -0.15, 1]), legs: { ...p.legs, ...kneeIn }, hands: 'open' }, { body: A([0.08, -1, 0], [0.04, -1, 0], [0, -0.15, 1]), legs: { ...p.legs, ...out }, hands: 'open' }])), ecc: false };
  },
  nordic() {
    const fall = (t) => ({ tilt: t, hands: 'open', bones: { ...T(t, t, t - 5, t - 12), ...tip(A([0.25, -0.6, 0.75], [0.15, -0.2, 1]), t), thigh: unit([0.08, -cos(t), -sin(t)]), shin: [0.04, -0.05, -1], foot: [0, -0.35, -1] } });
    return { ground: 'knees', keys: [fall(0), fall(62)], ecc: true };
  },
  // Lunges (MOVES), split squats with the rear foot up, step-ups onto a box, to the side.
  lunge(ex, { bar, back, side }) {
    if (side) {
      const p = P.stand;
      const keys = keysIn(p, [
        { arms: REACH, feet: { L: [0.32, 0.08, 0.02], R: [-0.32, 0.08, 0.02] }, drop: 0, legs: WIDE },
        { arms: REACH, tilt: 25, tr: T(25, 22, 15, 8), feet: { L: [0.5, 0.08, 0.02], R: [-0.32, 0.08, 0.02] }, drop: 0.3, legs: { 'thigh.L': [0.55, -0.45, 0.7], 'shin.L': [0, -1, -0.25], 'foot.L': 20, 'thigh.R': [-0.6, -1, 0.05], 'shin.R': [-0.6, -1, 0], 'foot.R': -15 } },
      ]);
      return { p, keys: bySide(keys), ecc: true, over: 'feet', view: 0 };
    }
    const m = fromMove('lunge');
    if (bar) for (const k of m.keys) Object.assign(k, { grip: [0.06, -0.07] }, { bones: { ...k.bones, ...BACK_ARMS } });
    if (back) {
      for (const k of m.keys) {
        k.feet.R = [-0.1, k.feet.R[1] + 0.33, -0.6];
        k.bones['foot.R'] = [0, -0.6, -0.8];
      }
      m.props = [{ kind: 'box', under: 'foot.R', size: [0.4, 0.5] }];
      m.ground = 'free';
      m.fix = true;
    }
    if (bar) Object.assign(m, { width: SHELF, shelf: true });
    m.keys = bySide(m.keys);
    return m;
  },
  stepUp(ex, { knee }) {
    // The left foot up on a 40 cm box in front, then standing on it: the body moves forward over that foot and up.
    const p = P.stand;
    const keys = keysIn(p, [
      { arms: HANG, feet: { L: [0.12, 0.475, 0.3], R: [-0.12, 0.075, -0.15] }, drop: 0.08, tilt: 12, tr: T(14, 10, 8, 4), legs: { 'thigh.L': [0.08, -0.3, 0.95], 'shin.L': [0.06, -1, -0.1], 'foot.L': 'level', 'thigh.R': [-0.06, -1, -0.15], 'shin.R': [-0.05, -1, -0.1], 'foot.R': 'level' } },
      { arms: HANG, move: [0, 0.3], feet: { L: [0.12, 0.475, 0], R: knee ? [-0.12, 0.85, 0.3] : [-0.12, 0.475, 0] }, drop: -0.4, legs: { 'thigh.L': [0.08, -1, 0], 'shin.L': [0.07, -1, 0], 'foot.L': 'level', 'thigh.R': knee ? g(95, 90) : [-0.08, -1, 0], 'shin.R': knee ? [-0.04, -1, 0.05] : [-0.07, -1, 0], 'foot.R': knee ? [0, -0.5, 0.86] : 'level' } },
    ]);
    return { p, ground: 'free', fix: true, keys: bySide(keys), ecc: false, props: [{ kind: 'box', under: 'foot.L', size: [0.45, 0.5] }] };
  },
  legCurl(ex, { at = 'proneBench' }) {
    if (at === 'seat') return { p: P.seatBack, keys: keysIn(P.seatBack, [{ arms: HANG, legs: L([0.14, -0.06, 1], [0.08, 0.05, 1], [0, 0.5, 0.86]) }, { arms: HANG, legs: L([0.14, -0.06, 1], [0.05, -1, -0.35], [0, -0.3, 1]) }]), ecc: false };
    if (at === 'stand') {
      const p = P.stand;
      return { p, keys: bySide(keysIn(p, [{ arms: REACH, legs: { ...STAND } }, { arms: REACH, legs: { ...STAND, 'thigh.L': [0.08, -1, -0.05], 'shin.L': [0.05, 0.6, -0.8] } }])), ecc: false, over: 'feet' };
    }
    if (at === 'ball') return { ground: 'back', props: [{ kind: 'swiss', under: 'foot.L' }], keys: [{ tilt: -110, hands: 'open', bones: { ...T(-110, -100, -90, -84), ...A([0.25, 0, 1], [0.15, 0, 1]), ...L([0.08, 0.36, 0.93], [0.05, 0.36, 0.93], [0, 1, 0.3]) } }, { tilt: -125, hands: 'open', bones: { ...T(-125, -110, -94, -86), ...A([0.25, 0, 1], [0.15, 0, 1]), ...L([0.08, 0.8, 0.6], [0.05, -0.6, 0.8], [0, 0.6, 0.8]) } }], ecc: false };
    const p = P.proneBench;
    return { p, keys: keysIn(p, [{ arms: GRAB_FRONT }, { arms: GRAB_FRONT, legs: L([0.06, 0.02, -1], [0.04, 0.9, -0.42], [0, -0.42, -0.9]) }]), ecc: false };
  },
  legExt(ex) {
    const p = P.seatBack;
    return { p, keys: keysIn(p, [{ arms: HANG, legs: L([0.14, -0.06, 1], [0.06, -1, -0.12]) }, { arms: HANG, legs: L([0.14, -0.06, 1], [0.08, -0.02, 1], [0, 0.6, 0.8]) }]), ecc: false };
  },
  hipOpen(ex, { inward, clam, walk }) {
    if (clam) {
      const trunk = { spine: [-1, 0.02, 0], chest: [-1, 0.02, 0], neck: [-1, 0.08, 0], head: [-1, 0.15, 0] };
      const arms = { 'upperarm.R': [-0.95, -0.1, 0.2], 'forearm.R': [-0.95, -0.1, 0.2], 'hand.R': [-0.95, -0.1, 0.2], 'upperarm.L': [0.1, -0.5, 0.86], 'forearm.L': [0, -0.6, 0.8], 'hand.L': [0, -0.6, 0.8] };
      const legs = { 'thigh.L': [0.7, 0.05, 0.7], 'shin.L': [0.7, 0.05, -0.7], 'foot.L': [0.7, 0, 0.7], 'thigh.R': [0.7, -0.05, 0.7], 'shin.R': [0.7, -0.05, -0.7], 'foot.R': [0.7, 0, 0.7] };
      const k0 = { tilt: 0, roll: 90, hands: 'open', bones: { ...trunk, ...arms, ...legs } };
      const k1 = { ...k0, bones: { ...k0.bones, 'thigh.L': [0.55, 0.45, 0.7], 'shin.L': [0.62, -0.35, -0.7] } };
      return { ground: 'side', keys: [k0, k1], ecc: false, view: 0 };
    }
    if (walk) {
      const p = P.stand;
      const k = (d) => ({ arms: HANG, tilt: 15, tr: T(18, 14, 8, 4), feet: { L: [0.18 + d, 0.08, 0.05], R: [-0.18 + d, 0.08, 0.05] }, drop: 0.12, legs: HALF });
      return { p, keys: bySide(keysIn(p, [k(0), k(0.14), k(0.07)])), cycle: [[0, 0.5], [1, 0.6], [2, 0.6], [0, 0.6]], over: 'feet', view: 0, props: [] };
    }
    const p = P.seatBack;
    const shut = L([0.06, -0.06, 1], [0.05, -1, 0.06]);
    const open = L([0.55, -0.06, 0.84], [0.35, -1, 0.06]);
    return { p, keys: keysIn(p, inward ? [{ arms: HANG, legs: open }, { arms: HANG, legs: shut }] : [{ arms: HANG, legs: shut }, { arms: HANG, legs: open }]), ecc: false, view: 0 };
  },
  cableHip(ex) {
    const p = P.stand;
    return { p, keys: bySide(keysIn(p, [{ arms: HIPS_HANDS, legs: { ...STAND, 'thigh.L': g(25, 0), 'shin.L': g(25, 0) } }, { arms: HIPS_HANDS, legs: { ...STAND, 'thigh.L': g(18, 180), 'shin.L': g(18, 180) } }])), ecc: false, over: 'feet', view: 0, props: [line([0.9, 0.12, 0], 'foot.L')] };
  },
  calf(ex, { at = 'stand', donkey, one, bar }) {
    if (at === 'seat') {
      const p = P.seat;
      return { p, keys: keysIn(p, [{ arms: A([0.2, -0.9, 0.4], [0.05, -0.5, 0.86]), legs: L([0.14, -0.06, 1], [0.07, -1, 0.06], [0, -0.35, 0.94]) }, { arms: A([0.2, -0.9, 0.4], [0.05, -0.5, 0.86]), legs: L([0.14, -0.06, 1], [0.07, -1, 0.06], [0, -0.85, 0.53]) }]), ecc: false };
    }
    const p = donkey ? { ...P.deep, d: 88, tilt: 82 } : P.stand;
    const raised = { foot: [0, -0.85, 0.53] };
    // A barbell or a Smith bar rests on the upper back, as in a squat; nothing else would load the calves.
    const arms = donkey ? { body: A([0.1, -1, 0.3], [0.05, -1, 0.25], [0, -0.2, 1]) } : bar ? { arms: BACK_ARMS, grip: [0.06, -0.07] } : { arms: HANG };
    const keys = keysIn(p, [{ ...arms }, { ...arms, legs: { ...p.legs, ...raised } }]);
    if (one) {
      bySide(keys);
      for (const k of keys) Object.assign(k.bones, { 'thigh.R': [-0.08, -1, -0.15], 'shin.R': [-0.06, 0.2, -1] });
    }
    return { p, keys, ecc: false, view: 90, width: bar ? SHELF : undefined, shelf: bar };
  },
  // The trunk: crunches, sit-ups, leg raises, twists, side bends, the wheel, the cable crunch.
  crunch(ex, { full, arms = 'head', legsUp, oblique, decline, ball, hold }) {
    const p = decline ? { ...P.decline, legs: DECL } : P.floor;
    const base = decline ? -110 : -90;
    const tr0 = T(base + 2, base - 1, base + 4, base + 6);
    const tr1 = full ? T(-8, -10, 0, 6) : T(base + 25, base + 45, base + 60, base + 65);
    const a = { head: HEAD_HANDS, chest: FOLDED, up: OVERHEAD, reach: A([0.12, -0.2, 1], [0.08, -0.2, 1]) }[arms];
    const legs = legsUp ? L([0.08, 0.9, 0.35], [0.05, 0.2, 1], [0, 1, 0.2]) : p.legs;
    const k0 = { tilt: base, hands: 'open', bones: { ...tr0, ...tip(a, base), ...legs } };
    const b1 = { ...tr1, ...tip(a, full ? -10 : base + 40), ...legs };
    const k1 = { tilt: full ? -15 : base, hands: 'open', twist: oblique ? 30 : 0, bones: oblique ? turned(b1, 30) : b1 };
    const m = { ground: 'back', keys: [k0, k1], ecc: false, props: [...(decline ? [BACK] : []), ...(ball ? [{ kind: 'swiss', under: 'spine' }] : [])], fix: decline || ball, up: decline ? 0.25 : ball ? 0.3 : 0 };
    if (hold) m.cycle = HOLD;
    return m;
  },
  legRaise(ex, { hang, knees, flutter, reverse, bench, vup }) {
    if (hang) {
      const up = knees ? L(g(115, 90), g(10, 90), [0, -0.3, 1]) : L(g(92, 90), g(92, 90), [0, 0.2, 1]);
      return { p: P.hang, width: 0.36, props: [RACK], keys: keysIn(P.hang, [{ arms: OVERHEAD, grip: [0.8, 0.02] }, { arms: OVERHEAD, grip: [0.8, 0.02], legs: up, tilt: -8 }]), ecc: false };
    }
    const base = -90;
    const flat = L([0.08, 0.03, 1], [0.05, 0.03, 1], [0, 1, 0.3]);
    const arms = tip(SIDES_DOWN, base);
    if (flutter) {
      const a = { ...L([0.08, 0.25, 1], [0.05, 0.25, 1], [0, 1, 0.3]), 'thigh.R': [-0.08, 0.05, 1], 'shin.R': [-0.05, 0.05, 1], 'foot.R': [0, 1, 0.3] };
      const keys = bySide([{ tilt: base, hands: 'open', bones: { ...T(-86, -88, -78, -74), ...arms, ...a } }]);
      keys.push(mirrorKey(keys[0]));
      return { ground: 'back', keys, cycle: [[0, 0.35], [1, 0.35]] };
    }
    if (vup) return { ground: 'back', ecc: false, keys: [{ tilt: base, hands: 'open', bones: { ...T(-88, -91, -86, -82), ...tip(OVERHEAD, -90), ...flat } }, { tilt: -60, hands: 'open', bones: { ...T(-45, -35, -25, -20), ...A(g(130, 90), g(130, 90)), ...L(g(140, 90), g(140, 90), sag(190)) } }] };
    const up = reverse ? L([0.08, 0.95, -0.3], [0.05, 0.15, 1], [0, 0.92, 0.38]) : knees ? L(g(150, 90), g(60, 90), [0, 0.3, 1]) : L([0.08, 1, 0.1], [0.05, 1, 0.1], [0, 0.3, -1]);
    const start = reverse || knees ? KNEES_UP : flat;
    return { ground: 'back', fix: !!bench, up: bench ? 0.42 : 0, props: bench ? [FLAT] : [], keys: [{ tilt: base, hands: 'open', bones: { ...T(-88, -91, -86, -82), ...arms, ...start } }, { tilt: reverse ? -120 : base, hands: 'open', bones: { ...T(reverse ? -112 : -88, -95, -86, -82), ...arms, ...up } }], ecc: false };
  },
  bicycle() {
    const a = tip(HEAD_HANDS, -90);
    const k = { tilt: -90, hands: 'open', twist: 28, bones: { ...T(-70, -50, -35, -30), ...turned(a, 28), 'thigh.L': g(150, 80), 'shin.L': g(60, 90), 'foot.L': [0, 0.3, 1], 'thigh.R': [-0.08, 0.15, 1], 'shin.R': [-0.05, 0.15, 1], 'foot.R': [0, 1, 0.3] } };
    return { ground: 'back', keys: [k, mirrorKey(k)], cycle: [[0, 0.6], [1, 0.6]] };
  },
  deadBug() {
    const k0 = { tilt: -90, hands: 'open', bones: { ...T(-88, -91, -86, -82), ...A([0.15, 1, 0.05], [0.1, 1, 0.05]), ...L(g(178, 90), g(90, 90), [0, 0.3, 1]) } };
    const k1 = { ...k0, bones: { ...k0.bones } };
    bySide([k0, k1]);
    Object.assign(k1.bones, { 'upperarm.L': [0.1, 0.1, -1], 'forearm.L': [0.08, 0.1, -1], 'hand.L': [0.05, 0.1, -1], 'thigh.R': [-0.08, 0.12, 1], 'shin.R': [-0.05, 0.12, 1] });
    return { ground: 'back', keys: [k0, k1, mirrorKey(k1)], cycle: [[0, 0.5], [1, 0.9], [1, 0.4], [0, 0.9], [2, 0.9], [2, 0.4], [0, 0.9]] };
  },
  twist(ex, { stand, chop, low }) {
    if (chop) {
      const p = P.stand;
      const hi = A([0.6, 0.75, 0.3], [0.5, 0.8, 0.3]);
      const lo = A([-0.55, -0.6, 0.6], [-0.5, -0.65, 0.6]);
      const keys = keysIn(p, low ? [{ body: lo, twist: -35, tilt: 15, tr: T(18, 15, 10, 5) }, { body: hi, twist: 35 }] : [{ body: hi, twist: 35 }, { body: lo, twist: -35, tilt: 15, tr: T(18, 15, 10, 5) }]);
      return { p, keys, cycle: [[0, 0.5], [1, 0.8], [1, 0.3], [0, 1.4]], view: 0, mid: true, props: ex.eq === 'Cable' ? [line(low ? [-0.9, 0.2, 0.2] : [0.9, 2.1, 0.2])] : [] };
    }
    if (stand) {
      const p = P.stand;
      const k = { arms: REACH, twist: 40 };
      const keys = keysIn(p, [k]);
      keys.push(mirrorKey(keys[0]));
      return { p, keys, cycle: [[0, 0.8], [1, 1.2]], view: 0, mid: true };
    }
    const k = { tilt: -45, hands: 'fist', twist: 40, bones: { ...T(-40, -35, -25, -15), ...tip(A([0.05, -0.5, 0.86], [-0.6, 0.2, 0.77]), -20), ...L([0.12, 0.75, 0.66], [0.06, -0.3, 0.95], [0, 0.4, 0.9]) } };
    return { ground: 'seat', keys: [k, mirrorKey(k)], cycle: [[0, 0.8], [1, 0.9]], view: 0, mid: true };
  },
  sideBend(ex, { cable }) {
    const p = P.stand;
    const free = { 'upperarm.R': [-0.6, -0.75, 0.1], 'forearm.R': [0.3, 0.3, 0.9], 'hand.R': [0.3, 0.3, 0.9] };
    const keys = keysIn(p, [{ body: { ...A([0.1, -1, 0.04], [0.07, -1, 0.06]), ...free }, tr: SB(0) }, { body: { ...A([0.2, -1, 0.04], [0.15, -1, 0.06]), ...free }, tr: SB(30) }]);
    return { p, keys: bySide(keys), ecc: true, view: 0, sides: ['L'], props: cable ? [line([0.5, 0.12, 0], 'L')] : [] };
  },
  rollout(ex, { stand }) {
    if (stand) {
      const p = P.stand;
      return { p, ground: 'free', keys: keysIn(p, [{ tilt: 60, tr: T(64, 60, 45, 30), d: 0, legs: L([0.08, -1, 0.3], [0.04, -1, -0.1]), body: A(g(55, 90), g(55, 90), [0, -0.4, 0.9]) }, { tilt: 82, tr: T(84, 82, 70, 60), d: 0, legs: L([0.08, -1, -0.3], [0.04, -1, -0.15]), body: A(g(100, 90), g(100, 90)) }]), ecc: true, props: [{ kind: 'ball', r: 0.1 }] };
    }
    const p = P.kneel;
    return { p, ecc: true, props: [{ kind: 'ball', r: 0.1 }], keys: keysIn(p, [{ tilt: 35, d: 0, tr: T(40, 38, 30, 20), body: A(g(40, 90), g(40, 90), [0, -0.4, 0.9]), legs: L([0.08, -0.85, -0.5], [0.04, -0.05, -1], [0, -0.35, -1]) }, { tilt: 70, d: 0, tr: T(75, 78, 70, 60), body: A(g(100, 90), g(100, 90)), legs: L([0.08, -0.35, -0.94], [0.04, -0.05, -1], [0, -0.35, -1]) }]) };
  },
  pallof(ex, { rotate }) {
    const p = P.stand;
    const keys = keysIn(p, [{ body: A([0.3, -0.8, 0.5], [-0.35, 0.2, 0.9]) }, { body: REACH, twist: rotate ? -30 : 0 }]);
    return { p, keys, ecc: false, mid: true, view: 0, props: [line([1.2, 1.2, 0.3])] };
  },
  cableCrunch(ex, { stand, seat }) {
    const p = stand ? P.stand : seat ? P.seat : P.kneel;
    const anchor = [0, 2.2, 0.3];
    return { p, keys: keysIn(p, [{ arms: A([0.3, -0.2, 0.9], [-0.3, 0.85, 0.3]), tr: T(10, 8, 10, 8), tilt: 5 }, { arms: A([0.3, -0.2, 0.9], [-0.3, 0.85, 0.3]), tr: T(50, 65, 70, 70), tilt: stand ? 15 : 10 }]), ecc: false, props: ex.eq === 'Cable' ? [line(anchor), { kind: 'stack', to: anchor }] : [] };
  },
  // Holds: planks, hollow body, L-sit, wall sit, dead hang, balance on one leg.
  plank(ex, { side, reverse, forearm = true, hollow, lsit, wall, hangOnly, balance }) {
    if (side) {
      const k = { tilt: 0, roll: 75, hands: 'open', bones: { spine: up(0, 0), chest: up(0, 0), neck: up(0, 0), head: up(0, 0), 'upperarm.R': [0.02, -1, 0.05], 'forearm.R': [-0.1, -0.05, 1], 'hand.R': [0, -0.1, 1], 'upperarm.L': [0.95, 0.25, 0.1], 'forearm.L': [0.85, 0.15, 0.5], 'hand.L': [0.85, 0.15, 0.5], thigh: [0.97, -0.26, 0.05], shin: [0.97, -0.26, 0.05], foot: [0, -0.3, 1] } };
      for (const n of ['spine', 'chest', 'neck', 'head']) k.bones[n] = unit([-0.97, 0.26, 0]);
      bySide([k]);
      k.bones['thigh.R'] = [0.97, -0.26, 0.02];
      k.bones['shin.R'] = [0.97, -0.26, 0.02];
      const k0 = structuredClone(k);
      k0.roll = 90;
      for (const n of ['spine', 'chest', 'neck', 'head']) k0.bones[n] = [-1, 0.02, 0];
      return { ground: 'side', keys: [k0, k], cycle: HOLD, view: 0 };
    }
    if (reverse) {
      const u = up(-75);
      const k = { tilt: -75, hands: 'open', bones: { spine: u, chest: u, neck: up(-80), head: up(-85), ...A([0.15, -1, -0.15], [0.1, -1, -0.12], [0, -0.2, 1]), ...L([0.06, -0.26, 0.97], [0.04, -0.26, 0.97], [0, 0.9, 0.4]) } };
      const k0 = { ...k, tilt: -60, bones: { ...k.bones, ...T(-60, -60, -65, -70), ...L([0.08, 0.02, 1], [0.05, 0.02, 1], [0, 1, 0.3]) } };
      return { ground: 'free', keys: [k0, k], cycle: HOLD };
    }
    if (hollow) return { ground: 'back', keys: [{ tilt: -90, hands: 'open', bones: { ...T(-88, -91, -86, -82), ...tip(OVERHEAD, -90), ...L([0.06, 0.02, 1], [0.04, 0.02, 1], [0, 1, 0.3]) } }, { tilt: -100, hands: 'open', bones: { ...T(-70, -60, -52, -48), ...A([0.1, 0.35, -0.94], [0.08, 0.35, -0.94]), ...L([0.06, 0.35, 0.94], [0.04, 0.35, 0.94], [0, 0.9, 0.4]) } }], cycle: HOLD };
    if (lsit) return { ground: 'free', props: [], keys: [{ tilt: -10, hands: 'open', bones: { ...T(2, 0, 4, 2), ...A([0.15, -1, 0.05], [0.08, -1, 0.05], [0, -0.1, 1]), ...STAND } }, { tilt: -10, hands: 'open', bones: { ...T(2, 0, 4, 2), ...A([0.15, -1, 0.05], [0.08, -1, 0.05], [0, -0.1, 1]), ...L(g(92, 90), g(92, 90), [0, 0.3, 1]) } }], cycle: HOLD };
    if (wall) {
      const p = P.stand;
      return { p, ground: 'free', fix: true, cycle: HOLD, props: [{ kind: 'pad', side: 'back', wall: true }], keys: keysIn(p, [{ arms: HANG }, { arms: HANG, tr: T(0, 0, 4, 3), legs: L([0.1, -0.02, 1], [0.06, -1, 0]) }]) };
    }
    if (hangOnly) return { ...fromMove('pullup'), props: [RACK], keys: [structuredClone(MOVES.find((x) => x.id === 'pullup').keys[0]), structuredClone(MOVES.find((x) => x.id === 'pullup').keys[0])], cycle: HOLD };
    if (balance) {
      const p = P.stand;
      return { p, keys: bySide(keysIn(p, [{ arms: HIPS_HANDS }, { arms: T_ARMS, legs: { ...STAND, 'thigh.R': g(70, 90), 'shin.R': g(5, 90), 'foot.R': [0, -0.4, 0.9] } }])), cycle: HOLD, over: 'feet', view: 0 };
    }
    const h = forearm ? 5 : 13;
    const fa = forearm ? { upperarm: [0.05, -1, 0], forearm: [0.03, -0.05, 1], hand: [0, -0.1, 1] } : { upperarm: [0.06, -1, 0], forearm: [0.02, -1, 0], hand: [0, -0.15, 1] };
    const k = { tilt: 90 - h, hands: forearm ? 'fist' : 'open', bones: { ...plank(h), ...fa } };
    const kneel = { tilt: 90, hands: 'open', bones: { ...T(90, 90, 80, 70), ...A([0.08, -1, 0], [0.04, -1, 0], [0, -0.15, 1]), ...P.fours.legs } };
    return { ground: 'hands', floor: forearm ? [0.12, 1.62] : [0.24, 1.38], keys: [kneel, k], cycle: HOLD };
  },
  // Wrists and grip: curls over the knees (palms up or down), rollers, squeezes.
  wrist(ex, { down, stand, behind, turn }) {
    if (stand) {
      const p = P.stand;
      const arms = behind ? A([0.1, -1, -0.2], [0.06, -1, -0.15]) : A([0.15, -0.6, 0.78], [0.06, -0.1, 1]);
      return { p, keys: keysIn(p, [{ body: { ...arms, hand: behind ? [0.04, -0.5, -0.86] : [0, -0.6, 0.8] } }, { body: { ...arms, hand: behind ? [0.04, -0.6, 0.8] : [0, 0.6, 0.8] } }]), ecc: false, limb: 'arm' };
    }
    const p = P.seatLean;
    const fore = A([0.12, -0.85, 0.5], [0.04, -0.2, 1]);
    const ends = turn ? [[0.6, 0, 0.8], [-0.6, 0, 0.8]] : down ? [[0, 0.6, 0.8], [0, -0.7, 0.7]] : [[0, -0.7, 0.7], [0, 0.6, 0.8]];
    return { p, keys: keysIn(p, [{ body: { ...fore, hand: unit(ends[0]) } }, { body: { ...fore, hand: unit(ends[1]) } }]), ecc: false, limb: 'arm' };
  },
  squeeze(ex) {
    const p = P.stand;
    return { p, keys: keysIn(p, [{ arms: A([0.12, -1, 0.08], [0.06, -1, 0.15]), hands: 'open' }, { arms: A([0.12, -1, 0.08], [0.06, -1, 0.15]), hands: 'fist' }]), cycle: [[0, 0.5], [1, 0.4], [1, 1.5], [0, 0.6]], limb: 'arm' };
  },
  // On the move: running, walking, sprinting, cycling, rowing, climbing stairs, swimming, ropes, crawling.
  run(ex, { pace = 'run', lean = 0 }) {
    // Hip swing forward and back, knee bend of the front and back leg, arm swing, elbow bend, seconds per step, flight (m).
    const [hipF, hipB, kneeF, kneeB, arm, elbow, t, air] = {
      walk: [25, 15, 5, 12, 20, 20, 0.55, 0],
      jog: [38, 18, 25, 70, 28, 90, 0.36, 0.03],
      run: [48, 24, 30, 95, 38, 90, 0.32, 0.06],
      sprint: [62, 30, 35, 120, 52, 90, 0.24, 0.08],
      knees: [88, 4, 90, 10, 32, 90, 0.25, 0.04],
      kicks: [8, 8, 5, 130, 25, 90, 0.25, 0.04],
      step: [55, 8, 70, 15, 22, 60, 0.5, 0],
    }[pace];
    const x = (s, v) => (s === 'L' ? v : -v);
    const leg = (s, th, sh, foot = 'level') => ({ [`thigh.${s}`]: sag(th, x(s, 0.08)), [`shin.${s}`]: sag(sh, x(s, 0.06)), [`foot.${s}`]: foot });
    const arm2 = (s, a) => ({ [`upperarm.${s}`]: sag(a, x(s, 0.12)), [`forearm.${s}`]: sag(a + elbow, x(s, 0.06)), [`hand.${s}`]: sag(a + elbow, x(s, 0.04)) });
    const tr = T(lean + 4, lean + 4, lean, lean - 4);
    const key = (bones, up) => ({ tilt: lean * 0.5, hands: 'relaxed', air: up, bones: { ...tr, ...bones } });
    const swing = Math.max(12, hipF * 0.4);
    const toes = (sh, down) => sag(sh + 90 - down);
    const reach = key({ ...leg('L', hipF, hipF - kneeF), ...leg('R', -hipB, -hipB - kneeB, toes(-hipB - kneeB, 30)), ...arm2('L', -arm), ...arm2('R', arm) }, air);
    const bent = swing - Math.max(40, kneeB * 0.9);
    const pass = key({ ...leg('L', 3, -5), ...leg('R', swing, bent, toes(bent, 20)), ...arm2('L', -arm * 0.2), ...arm2('R', arm * 0.2) }, 0);
    return { ground: 'free', keys: [reach, pass, mirrorKey(reach), mirrorKey(pass)], cycle: loop(4, t / 2), view: 90 };
  },
  cycle(ex, { recumbent }) {
    const seat = recumbent ? -30 : 25;
    const pedal = (a) => {
      // the foot round a crank: knee rises and falls, the other leg half a turn behind
      const leg = (ph) => {
        const k = Math.sin(ph * RAD);
        return [g(60 + 35 * k, 90), g(10 + 30 * Math.sin((ph + 70) * RAD), recumbent ? 90 : -40)];
      };
      const [tl, sl] = leg(a);
      const [tr2, sr] = leg(a + 180);
      return { 'thigh.L': [0.08, tl[1], tl[2]], 'shin.L': [0.05, sl[1], sl[2]], 'thigh.R': [-0.08, tr2[1], tr2[2]], 'shin.R': [-0.05, sr[1], sr[2]], 'foot.L': 'level', 'foot.R': 'level' };
    };
    const arms = recumbent ? A([0.4, -0.9, -0.1], [0.2, -0.4, 0.9]) : A(g(55, 85), g(70, 90), [0, -0.3, 1]);
    const keys = [0, 90, 180, 270].map((a) => ({ tilt: seat * 0.5, hands: 'fist', bones: { ...T(seat, seat, seat - 10, seat - 25), ...tip(arms, 0), ...pedal(a) } }));
    return { ground: 'seat', fix: true, keys, cycle: loop(4, 0.18), props: [SEAT], view: 90 };
  },
  rower() {
    const catchK = { tilt: 25, hands: 'fist', bones: { ...T(28, 25, 15, 5), ...A([0.12, -0.25, 1], [0.08, -0.2, 1]), ...L([0.12, 0.6, 0.79], [0.05, -0.97, 0.25], [0, -0.2, 0.98]) } };
    const finish = { tilt: -15, hands: 'fist', bones: { ...T(-18, -20, -10, -5), ...A([0.25, -0.7, -0.66], [0.04, 0.05, 1]), ...L([0.12, 0.05, 1], [0.06, 0.05, 1], [0, 0.85, 0.5]) } };
    return { ground: 'seat', fix: true, keys: [catchK, finish], cycle: [[0, 0.5], [1, 0.9], [0, 1.4]], props: [{ ...SEAT, size: [0.3, 0.4] }], view: 90 };
  },
  swim() {
    const k = (s) => ({ tilt: 90, hands: 'open', palms: 'free', twist: s * 20, bones: { ...T(90, 90, 80, 70), 'upperarm.L': s > 0 ? [0.15, 0.1, 1] : [0.15, -0.1, -1], 'forearm.L': s > 0 ? [0.1, 0.1, 1] : [0.1, -0.1, -1], 'hand.L': s > 0 ? [0.05, 0, 1] : [0.05, 0, -1], 'upperarm.R': s > 0 ? [-0.15, -0.1, -1] : [-0.15, 0.1, 1], 'forearm.R': s > 0 ? [-0.1, -0.1, -1] : [-0.1, 0.1, 1], 'hand.R': s > 0 ? [-0.05, 0, -1] : [-0.05, 0, 1], 'thigh.L': [0.06, s * 0.15, -1], 'shin.L': [0.04, s * 0.15, -1], 'foot.L': [0, -0.6, -0.8], 'thigh.R': [-0.06, -s * 0.15, -1], 'shin.R': [-0.04, -s * 0.15, -1], 'foot.R': [0, -0.6, -0.8] } });
    return { ground: 'front', keys: [k(1), k(-1)], cycle: [[0, 0.7], [1, 0.7]], view: 90, up: 0.3 };
  },
  ropes() {
    const p = { ...P.stand, legs: HALF, tilt: 15 };
    const k = (s) => ({ tr: T(18, 15, 8, 2), body: { 'upperarm.L': s > 0 ? g(80, 80) : g(35, 85), 'forearm.L': s > 0 ? g(95, 90) : g(55, 90), 'upperarm.R': s > 0 ? flip(g(35, 85)) : flip(g(80, 80)), 'forearm.R': s > 0 ? flip(g(55, 90)) : flip(g(95, 90)), hand: g(80, 90) } });
    return { p, keys: bySide(keysIn(p, [k(1), k(-1)])), cycle: [[0, 0.22], [1, 0.22]], view: 90 };
  },
  crawl(ex, { bear, climber, inch }) {
    if (climber) {
      const legs = plank(20); // the hips a little over the plank's line: room for the knee to swing under them
      const base = { tilt: 77, hands: 'open', bones: { ...plank(13), thigh: legs.thigh, shin: legs.shin, foot: legs.foot, upperarm: [0.06, -1, 0], forearm: [0.02, -1, 0], hand: [0, -0.15, 1] } };
      bySide([base]);
      // The knee drives under the chest, the foot kept off the floor above the other leg's toes: those and the hands carry the body.
      // The standing leg steepens a little while the other swings (the hips rise), so the swinging foot clears the floor under them.
      const up = plank(26);
      const stand = { 'thigh.R': [-up.thigh[0], up.thigh[1], up.thigh[2]], 'shin.R': [-up.shin[0], up.shin[1], up.shin[2]], 'foot.R': up.foot };
      const k1 = { ...base, plant: 'R', bones: { ...base.bones, ...stand, 'thigh.L': [0.06, -0.6, 0.8], 'shin.L': [0.03, 0, -1], 'foot.L': [0, -0.5, -0.86] } }; // the hip flexes to its limit, the shin folds back level
      const swing = { ...base, plant: 'R', bones: { ...base.bones, ...stand, 'thigh.L': [0.05, -0.85, 0.5], 'shin.L': [0.03, 0.1, -0.99], 'foot.L': [0, -0.3, -0.95] } }; // the knee passes under the hips folded, the foot clear of the floor
      const lift = { ...base, plant: 'R', bones: { ...base.bones, ...stand, 'shin.L': [0.02, -0.2, -0.98] } }; // the knee bends a little first: the toes a hand's width off the floor, no kick up behind
      const right = (k) => ({ ...mirrorKey(k), plant: 'L' });
      // Each knee in and back out through the plank, the hands and the other foot planted throughout.
      return {
        // The foot comes back down through the swing straight to the plank: no lift on the way back.
        ground: 'hands', floor: [0.24, 1.38], keys: [k1, base, right(k1), swing, right(swing), lift, right(lift)],
        cycle: [[5, 0.09], [3, 0.1], [0, 0.16], [3, 0.12], [1, 0.12], [6, 0.09], [4, 0.1], [2, 0.16], [4, 0.12], [1, 0.12]],
      };
    }
    if (inch) {
      const fold = { tilt: 95, hands: 'open', bones: { ...T(100, 100, 95, 85), ...A([0.06, -1, 0.15], [0.03, -1, 0.15], [0, -0.15, 1]), ...L([0.08, -1, -0.05], [0.07, -1, -0.05]) } };
      const out = { tilt: 77, hands: 'open', bones: { ...plank(13), upperarm: [0.06, -1, 0], forearm: [0.02, -1, 0], hand: [0, -0.15, 1] } };
      return { ground: 'free', keys: [fold, out], cycle: [[0, 0.6], [1, 1.4], [1, 0.4], [0, 1.4]] };
    }
    const k = { tilt: 80, hands: 'open', bones: { ...T(80, 82, 70, 55), 'upperarm.L': sag(15, 0.08), 'forearm.L': sag(12, 0.05), 'hand.L': [0, -0.15, 1], 'upperarm.R': sag(-12, -0.08), 'forearm.R': sag(-12, -0.05), 'hand.R': [0, -0.15, 1], 'thigh.L': sag(-15, 0.08), 'shin.L': sag(-95, 0.05), 'foot.L': [0, -0.5, -0.86], 'thigh.R': sag(25, -0.08), 'shin.R': sag(-70, -0.05), 'foot.R': [0, -0.5, -0.86] } };
    return { ground: 'free', keys: [k, mirrorKey(k)], cycle: [[0, 0.4], [1, 0.4]], view: 90, bear };
  },
  boxing() {
    const p = { ...P.stand, legs: L([0.12, -1, 0.15], [0.08, -1, -0.1], 15), tilt: 5 };
    const jab = { 'upperarm.L': g(88, 95), 'forearm.L': g(90, 92), 'hand.L': g(90, 90) };
    const keys = keysIn(p, [{ arms: GUARD }, { arms: GUARD, body: jab, twist: -15 }]);
    bySide(keys);
    keys.push(mirrorKey(keys[1]));
    return { p, keys, cycle: [[0, 0.3], [1, 0.18], [0, 0.25], [2, 0.18], [0, 0.25]], view: 90 };
  },
  // Jumps: a dip, then the flight (feet off the floor), then the landing.
  jump(ex, { tuck, split, star, rope, broad, side, box }) {
    const p = P.stand;
    if (rope) return { p, ground: 'free', keys: keysIn(p, [{ arms: A([0.35, -0.9, 0.15], [0.3, -0.3, 0.9]), legs: L([0.08, -1, 0.1], [0.06, -1, -0.08], [0, -0.75, 0.66]) }, { arms: A([0.35, -0.9, 0.15], [0.3, -0.3, 0.9]), legs: L([0.08, -1, 0.1], [0.06, -1, -0.08], [0, -0.85, 0.5]), air: 0.07 }]), cycle: [[0, 0.17], [1, 0.17]], view: 90, props: [] };
    if (star) return { p, ground: 'free', keys: keysIn(p, [{ arms: HANG, legs: STAND }, { arms: A(g(150, 0), g(155, 0)), legs: L(g(28, 0), g(28, 0), [0, -0.5, 0.86]), air: 0.12 }]), cycle: [[0, 0.32], [1, 0.32]], view: 0 };
    const dip = { arms: A(g(30, -90), g(40, -90)), tilt: 30, tr: T(38, 35, 25, 15), legs: L([0.12, -0.25, 0.97], [0.04, -1, -0.5], 10) };
    const go = broad ? [0, 0.5] : side ? [0.45, 0] : box ? [0, 0.45] : undefined;
    const flight = { arms: A(g(160, 90), g(165, 90)), legs: tuck ? L(g(110, 90), g(15, -90), [0, -0.4, 0.9]) : L([0.08, -1, 0.02], [0.06, -1, -0.05], [0, -0.8, 0.6]), air: box ? 0.62 : tuck ? 0.45 : 0.3, move: go };
    if (split) {
      const keys = keysIn(p, [{ arms: HANG, feet: { L: [0.1, 0.08, 0.42], R: [-0.1, 0.12, -0.47] }, drop: 0.38, legs: {} }, { arms: A(g(70, 90), g(80, 90)), air: 0.25, feet: { L: [0.1, 0.08, 0.3], R: [-0.1, 0.1, -0.3] }, drop: 0.05, legs: {} }]);
      for (const k of keys) Object.assign(k.bones, MOVES.find((x) => x.id === 'lunge').keys[1].bones, A(g(10, 90), g(20, 90)));
      const ks = bySide(keys);
      ks.push(mirrorKey(ks[0]));
      return { p, ground: 'free', keys: ks, cycle: [[0, 0.4], [1, 0.3], [2, 0.3], [1, 0.3], [0, 0.3]], view: 90 };
    }
    const land = { ...dip, move: go, air: box ? 0.5 : 0 };
    const keys = keysIn(p, [{ arms: HANG }, dip, flight, land]);
    return { p, ground: 'free', keys, cycle: [[0, 0.5], [1, 0.45], [2, 0.3], [3, 0.3], [3, 0.4], [0, 0.6]], view: side ? 0 : 90, props: box ? [{ kind: 'box', under: 'feet', at: 3, size: [0.6, 0.55] }] : [] };
  },
  jacks() {
    return T_.jump(null, { star: true });
  },
  burpee() {
    const stand = { tilt: 0, hands: 'open', bones: { ...T(0, 0, 4, 3), ...HANG, ...STAND } };
    const squat = { tilt: 60, hands: 'open', bones: { ...T(60, 55, 40, 30), ...A([0.08, -1, 0.3], [0.04, -1, 0.1], [0, -0.15, 1]), ...SQUAT_LOW } };
    const plankK = { tilt: 77, hands: 'open', bones: { ...plank(13), upperarm: [0.06, -1, 0], forearm: [0.02, -1, 0], hand: [0, -0.15, 1] } };
    const leap = { tilt: 0, hands: 'open', air: 0.25, bones: { ...T(-2, -4, 2, 0), ...OVERHEAD, ...L([0.08, -1, 0.02], [0.06, -1, -0.05], [0, -0.8, 0.6]) } };
    return { ground: 'free', keys: [stand, squat, plankK, squat, leap], cycle: [[0, 0.4], [1, 0.4], [2, 0.4], [2, 0.2], [3, 0.4], [4, 0.35], [0, 0.35]], view: 90 };
  },
  carry(ex, { overhead, rack, one, push, drag }) {
    if (push) {
      const lean = 50;
      const k = (s) => ({ tilt: lean * 0.8, hands: 'fist', bones: { ...T(lean, lean, lean - 15, lean - 30), ...tip(A([0.2, -0.1, 1], [0.1, 0.4, 0.9]), lean), 'thigh.L': s > 0 ? [0.08, -0.5, 0.86] : [0.06, -0.85, -0.5], 'shin.L': s > 0 ? [0.05, -1, -0.15] : [0.04, -0.6, -0.8], 'foot.L': s > 0 ? 'level' : [0, -0.8, 0.6], 'thigh.R': s > 0 ? [-0.06, -0.85, -0.5] : [-0.08, -0.5, 0.86], 'shin.R': s > 0 ? [-0.04, -0.6, -0.8] : [-0.05, -1, -0.15], 'foot.R': s > 0 ? [0, -0.8, 0.6] : 'level' } });
      return { ground: 'free', keys: [k(1), k(-1)], cycle: [[0, 0.45], [1, 0.45]], view: 90, props: [{ kind: 'sled' }] };
    }
    const walk = T_.run(ex, { pace: 'walk' });
    const arms = overhead ? OVERHEAD : rack ? FRONT_ARMS : drag ? A([0.1, -1, -0.2], [0.06, -1, -0.15]) : A([0.14, -1, 0.02], [0.12, -1, 0.04], [0.1, -1, 0.04]);
    for (const k of walk.keys) {
      for (const n of ['upperarm', 'forearm', 'hand']) {
        delete k.bones[`${n}.L`];
        delete k.bones[`${n}.R`];
      }
      Object.assign(k.bones, bySide([{ bones: { ...arms } }])[0].bones);
      k.hands = 'fist';
      if (one) Object.assign(k.bones, { 'upperarm.R': [-0.6, -0.75, 0.1], 'forearm.R': [0.3, 0.3, 0.9], 'hand.R': [0.3, 0.3, 0.9] });
    }
    return { ...walk, sides: one ? ['L'] : undefined };
  },
  lift(ex, { tire, overhead }) {
    // Pick up a stone, keg, sandbag or tire from the floor in a squat, stand up with it (and put it up).
    const low = { tilt: 50, hands: 'open', bones: { ...T(55, 50, 35, 20), ...A([0.25, -0.95, 0.3], [-0.3, -0.6, 0.75], [-0.4, -0.3, 0.86]), ...SQUAT_LOW } };
    const lap = { tilt: 5, hands: 'open', bones: { ...T(5, 2, 6, 4), ...A([0.3, -0.8, 0.55], [-0.4, 0.45, 0.8], [-0.4, 0.5, 0.75]), ...STAND } };
    const top = tire ? { tilt: 35, hands: 'open', bones: { ...T(40, 35, 20, 10), ...A(g(110, 85), g(110, 85), [0, 0, 1]), ...L([0.1, -0.85, 0.5], [0.05, -1, -0.3]) } } : overhead ? { tilt: 0, hands: 'open', bones: { ...T(0, -2, 4, 2), ...OVERHEAD, ...STAND } } : lap;
    return { ground: 'free', keys: [low, lap, top], cycle: there(3, 0.7), view: 90, props: tire ? [] : [{ kind: 'ball', r: 0.24 }] };
  },
  throw(ex, { slam, chest, back, supine, scoop }) {
    if (supine) {
      const p = P.floor;
      return { p, keys: keysIn(p, chest ? [{ arms: PRESS_IN }, { arms: PRESS_OUT }] : [{ arms: OVERHEAD }, { arms: PRESS_OUT }]), cycle: [[0, 0.6], [1, 0.35], [1, 0.4], [0, 0.9]], props: [{ kind: 'ball', r: 0.11 }] };
    }
    const p = P.stand;
    if (chest) return { p, keys: keysIn(p, [{ arms: GOBLET, tilt: 10, tr: T(10, 8, 6, 4) }, { arms: REACH, tilt: 15, tr: T(18, 15, 10, 6), legs: L([0.08, -1, 0.15], [0.06, -1, -0.05], [0, -0.75, 0.66]) }]), cycle: [[0, 0.6], [1, 0.3], [1, 0.4], [0, 0.9]], props: [{ kind: 'ball', r: 0.11 }] };
    if (slam) return { p, keys: keysIn(p, [{ arms: OVERHEAD, tr: T(-6, -8, -4, -2), legs: L([0.08, -1, 0.02], [0.06, -1, -0.05], [0, -0.8, 0.6]) }, { arms: A(g(30, 90), g(35, 90)), tilt: 45, tr: T(50, 45, 30, 15), legs: HALF }]), cycle: [[0, 0.6], [1, 0.3], [1, 0.4], [0, 0.8]], props: [{ kind: 'ball', r: 0.11 }] };
    if (back || scoop) return { p, keys: keysIn(p, [{ arms: A(g(15, 90), g(20, 90)), tilt: 45, tr: T(50, 45, 30, 15), legs: HALF }, { arms: A(g(170, 100), g(172, 100)), tr: T(-12, -14, -8, -4), legs: L([0.08, -1, 0.02], [0.06, -1, -0.05], [0, -0.8, 0.6]) }]), cycle: [[0, 0.7], [1, 0.4], [1, 0.4], [0, 0.9]], props: [{ kind: 'ball', r: 0.11 }] };
    return { p, keys: keysIn(p, [{ arms: A([0.2, 0.95, -0.2], [0.1, 0.4, -0.9]), tr: T(-10, -12, -6, -4) }, { arms: A(g(120, 90), g(125, 90)), tr: T(15, 12, 8, 4) }]), cycle: [[0, 0.6], [1, 0.3], [1, 0.4], [0, 0.9]], props: [{ kind: 'ball', r: 0.11 }] };
  },
  neck(ex, { face, side }) {
    if (side) {
      const p = P.seat;
      return { p, keys: keysIn(p, [{ arms: HANG, tr: T(0, 0, 4, 3) }, { arms: HANG, tr: { ...T(0, 0, 0, 0), neck: up(0, 30), head: up(0, 40) } }]), ecc: false, view: 0 };
    }
    if (face === 'down') return { p: P.proneBench, keys: keysIn(P.proneBench, [{ arms: GRAB_FRONT, tr: T(0, 0, 40, 45) }, { arms: GRAB_FRONT, tr: T(0, 0, -25, -30) }]), ecc: false };
    if (face === 'up') return { p: P.bench, keys: keysIn(P.bench, [{ arms: SIDES_DOWN, tr: T(6, -3, -30, -35) }, { arms: SIDES_DOWN, tr: T(6, -3, 35, 40) }]), ecc: false };
    const p = P.seat;
    return { p, keys: keysIn(p, [{ arms: HANG, tr: T(25, 20, -25, -30) }, { arms: HANG, tr: T(25, 20, 30, 35) }]), ecc: false };
  },
  rollerOn(ex, { part }) {
    // Foam rolling: lie with the part on the roller and roll along it.
    const pose = {
      calves: { tilt: -60, bones: { ...T(-60, -60, -65, -70), ...A([0.15, -1, -0.15], [0.1, -1, -0.12], [0, -0.2, 1]), ...LONG } },
      hamstrings: { tilt: -60, bones: { ...T(-60, -60, -65, -70), ...A([0.15, -1, -0.15], [0.1, -1, -0.12], [0, -0.2, 1]), ...LONG } },
      quads: { tilt: 75, bones: { ...T(75, 75, 65, 55), ...A([0.08, -1, 0.1], [0.04, -0.05, 1], [0, -0.1, 1]), ...PRONE } },
      back: { tilt: -70, bones: { ...T(-70, -80, -60, -45), ...HEAD_HANDS, ...KNEES_UP } },
      side: { tilt: 0, roll: 80, bones: { spine: [-0.98, 0.2, 0], chest: [-0.98, 0.2, 0], neck: [-0.98, 0.2, 0], head: [-0.98, 0.25, 0], ...bySide([{ bones: { ...A([0.08, -1, 0], [0.04, -0.05, 1]) } }])[0].bones, 'upperarm.R': [0.02, -1, 0.05], 'forearm.R': [-0.1, -0.05, 1], 'hand.R': [0, -0.1, 1], 'upperarm.L': [0.2, -0.8, 0.5], 'forearm.L': [0, -0.6, 0.8], 'hand.L': [0, -0.6, 0.8], 'thigh.L': [0.97, -0.1, 0.2], 'shin.L': [0.97, -0.1, 0.2], 'foot.L': [0, -0.3, 1], 'thigh.R': [0.97, -0.22, 0.05], 'shin.R': [0.97, -0.22, 0.05], 'foot.R': [0, -0.3, 1] } },
    }[part] ?? null;
    const k0 = structuredClone(pose ?? { tilt: -70, bones: { ...T(-70, -80, -60, -45), ...HEAD_HANDS, ...KNEES_UP } });
    k0.hands = 'open';
    const k1 = { ...structuredClone(k0), move: part === 'side' ? [0.18, 0] : [0, 0.18] };
    k0.move = [0, 0];
    return { ground: 'free', keys: bySide([k0, k1]), cycle: [[0, 1.2], [1, 1.2]], up: 0.12, props: [{ kind: 'roller', under: { calves: 'shin', hamstrings: 'thigh', quads: 'thigh', side: 'thigh' }[part] ?? 'chest', along: part === 'side' ? 'z' : 'x' }], view: part === 'side' ? 0 : 90 };
  },
};

// ---- stretches ----
// As the catalogue describes each one (its instructions), checked against photos: hands
// hold what they hold (rig.js holdTarget), feet rest where they rest, gear stands where
// it stands. Templates name the left side; drill() and mirrorKey give the right.
const SUP = T(-88, -91, -86, -82); // lying face up: the trunk and head on the floor
const SUP_ARMS = tip(SIDES_DOWN, -90); // along the floor by the sides
const PRONE_T = T(90, 90, 80, 72);
const NARROW = { L: [0.1, 0.075, 0], R: [-0.1, 0.075, 0] }; // feet under the hips
const skin = (bone, f, side, gap) => [bone, f, side, gap];
const flr = (joint, dx = 0, dz = 0) => ['floor', joint, dx, dz];
const lying = (bones, k = {}) => ({ tilt: -90, hands: 'open', ...k, bones: { ...SUP, ...SUP_ARMS, ...LONG, ...bones } });
// Lying on the right side (roll 90): the head toward -x, the left side up.
const SIDE_T = { spine: [-1, 0.02, 0.05], chest: [-1, 0.02, 0.05], neck: [-1, 0.06, 0.1], head: [-1, 0.06, 0.12] };
const PILLOW = { 'upperarm.R': [-0.95, -0.15, 0.25], 'forearm.R': [-0.9, -0.1, 0.4], 'hand.R': [-0.9, -0.1, 0.4] }; // the lower arm along the floor past the head
const BELOW = { 'thigh.R': [0.25, -0.08, 0.96], 'shin.R': [0.97, -0.05, -0.2], 'foot.R': [0.2, -0.05, 0.98] }; // the lower knee bent in front, steadying the body
const ARMS4 = A([0.08, -1, 0], [0.04, -1, 0], [0, -0.15, 1]); // on all fours: straight down to the floor (body space, so given as body:)
const STRETCH = {
  fold: () => ({ p: P.stand, keys: keysIn(P.stand, [{ arms: HANG, hands: 'open' }, { arms: HANG, hands: 'open', tilt: 80, d: 0, tr: T(100, 110, 110, 100), body: A([0.05, -1, 0.1], [0.04, -1, 0.1], [0, -1, 0.05]), legs: L([0.08, -1, -0.12], [0.07, -1, -0.02]) }]), cycle: HOLD }),
  /** Sitting, legs long (or one bent: o.bent with its foot down, o.half with its sole on the other thigh), folding from the hips toward the feet; o.strap: a band round a foot instead; o.hug: knees together and a little bent, the chest down on them, the arms round the thighs from underneath. */
  seatedFold: (o = {}) => {
    const p = P.longSit;
    if (o.hug) {
      const legs = L([0.06, 0.42, 0.9], [0.04, -0.5, 0.86], [0, -0.1, 1]);
      const under = { 'hand.L': skin('thigh.L', 0.6, [0.6, 0, -1]), 'hand.R': skin('thigh.R', 0.6, [-0.6, 0, -1]) };
      const keys = keysIn(p, [
        { arms: A([0.15, -1, 0.3], [0.1, -1, 0.3], [0, -0.5, 0.86]), hands: 'open', legs },
        { tilt: 25, tr: T(55, 80, 75, 60), body: A([0.35, -0.85, 0.4], [-0.4, -0.5, 0.75], [-0.5, -0.3, 0.8]), hands: 'open', legs, hold: under },
      ]);
      return { p, keys: bySide(keys), cycle: HOLD, view: 90 };
    }
    const R = { 'thigh.R': [-0.08, 0, 1], 'shin.R': [-0.05, 0, 1], 'foot.R': [0, 1, 0.2] };
    const legs = o.half ? { 'thigh.L': [0.85, -0.12, 0.5], 'shin.L': [-0.97, -0.05, -0.15], 'foot.L': [-0.2, 0.2, 0.96], ...R }
      : o.bent ? { 'thigh.L': [0.12, 0.7, 0.7], 'shin.L': [0.06, -0.75, 0.66], 'foot.L': [0, -0.05, 1], ...R } : undefined;
    const foot = o.half ? { 'foot.L': skin('thigh.R', 0.4, 'left') } : {};
    const one = o.half || o.bent; // reaching for the straight leg only
    const reach = o.bent ? { 'hand.L': skin('foot.R', 0.85, 'up'), 'hand.R': skin('foot.R', 0.85, 'right') } : { 'hand.L': skin(one ? 'shin.R' : 'shin.L', 0.85, one ? [1, 0, 1] : 'front'), 'hand.R': skin('shin.R', 0.85, one ? [-1, 0, 1] : 'front') };
    const strap = o.strap && A([0.25, -0.85, 0.45], [0.05, -0.15, 1], [0, -0.1, 1]); // the band's ends held in front of the belly
    const keys = keysIn(p, [
      { arms: A([0.15, -1, 0.3], [0.1, -1, 0.3], [0, -0.5, 0.86]), hands: 'open', legs, hold: { ...foot } },
      o.strap ? { tilt: -2, tr: T(18, 22, 15, 10), body: strap, hands: 'fist', legs, hold: { ...foot } } : { tilt: o.bent ? 12 : 30, tr: o.bent ? T(45, 58, 50, 40) : T(30, 45, 40, 30), body: A(g(80, 90), g(78, 90), g(70, 90)), hands: 'open', legs, hold: { ...foot, ...reach } },
    ]);
    return { p, keys, cycle: HOLD, props: o.strap ? [{ kind: 'strap', foot: o.strap, hands: 'both' }] : [], view: 90 };
  },
  /** Lying face up, one leg raised straight, the hands behind its calf (or a band round its foot); the other leg bent (o.bent) or long. o.ninety: that hip and knee at a right angle, the hands behind the thigh, the knee straightening up and bending back. */
  legUp: (o = {}) => {
    if (o.ninety) {
      const behind = { 'hand.L': skin('thigh.L', 0.55, [0.7, 0, -1]), 'hand.R': skin('thigh.L', 0.55, [-0.7, 0, -1]) };
      const arms = { 'upperarm.L': [0.3, 0.55, 0.78], 'forearm.L': [-0.1, 0.6, 0.8], 'upperarm.R': [-0.05, 0.6, 0.8], 'forearm.R': [0.25, 0.6, 0.76] };
      const k0 = lying({ ...arms, 'thigh.L': [0.06, 1, 0.04], 'shin.L': [0.03, 0.02, 1], 'foot.L': [0, 1, 0.1] }, { hold: behind });
      const k1 = lying({ ...arms, 'thigh.L': [0.06, 1, 0.04], 'shin.L': [0.04, 0.98, -0.18], 'foot.L': [0, 0.25, -0.97] }, { hold: behind });
      return { ground: 'back', keys: [k0, k1], cycle: [[0, 0.5], [1, 1.2], [1, 1], [0, 1.2]], view: 90 };
    }
    const other = o.bent ? { 'thigh.R': [-0.1, 0.72, 0.68], 'shin.R': [-0.05, -0.72, 0.68], 'foot.R': 'level' } : {};
    const k0 = lying({ 'thigh.L': [0.08, 0.72, 0.68], 'shin.L': [0.05, -0.72, 0.68], 'foot.L': 'level', ...other });
    const up = { 'thigh.L': [0.06, 0.97, -0.2], 'shin.L': [0.04, 0.98, -0.15], 'foot.L': [0, 0.2, -1], 'upperarm.L': [0.2, 0.7, 0.65], 'forearm.L': [0.05, 0.85, 0.5], 'upperarm.R': [-0.1, 0.72, 0.68], 'forearm.R': [0.1, 0.85, 0.5] };
    const k1 = lying({ ...k0.bones, ...up }, { hands: o.strap ? 'fist' : 'open', hold: o.strap ? undefined : { 'hand.L': skin('shin.L', 0.3, [0.7, 0, -1]), 'hand.R': skin('shin.L', 0.3, [-0.7, 0, -1]) } });
    return { ground: 'back', keys: [k0, k1], cycle: HOLD, props: o.strap ? [{ kind: 'strap', foot: 'L', hands: 'both' }] : [], view: 90 };
  },
  /** Standing on one leg, the other heel drawn to the seat by the same-side hand, knees together; the free arm hangs. o.bench: that foot rests on a bench behind instead; o.back: lying on a bench, the leg hanging off its side. */
  quad: (o = {}) => {
    if (o.back) {
      const bent = { 'thigh.L': [0.42, -0.45, 0.79], 'shin.L': [-0.2, 0.15, -0.97], 'foot.L': [0.05, -0.6, -0.8], 'upperarm.L': [0.75, -0.6, 0.25], 'forearm.L': [0.3, -0.6, 0.75] }; // the hip opens back only 35° off the bench
      const k0 = lying({ ...KNEES_UP, 'thigh.L': [0.42, -0.45, 0.79], 'shin.L': [0.15, -0.45, -0.88], 'foot.L': [0.05, -0.95, -0.2], 'upperarm.L': [0.75, -0.6, 0.25], 'forearm.L': [0.4, -0.85, 0.3] });
      const k1 = lying({ ...KNEES_UP, ...bent }, { hold: { 'hand.L': skin('foot.L', 0.45, 'up') } });
      return { ground: 'back', fix: true, up: 0.42, props: [FLAT], keys: [k0, k1], cycle: HOLD, view: 0 }; // on a bench: that leg and arm hang over its side
    }
    const p = P.stand;
    const k0 = { arms: HANG, hands: 'open', feet: NARROW, drop: 0 };
    if (o.bench) {
      const leg = { ...L([-0.08, -1, 0.1], [-0.07, -1, -0.04]), 'thigh.L': [0.04, -0.88, -0.47], 'shin.L': [0.02, 0.3, -0.95], 'foot.L': [0, -0.7, -0.7] };
      const keys = bySide(keysIn(p, [{ ...k0, legs: { ...STAND } }, { arms: HIPS_HANDS, hands: 'open', legs: leg, feet: { L: [0.1, 0.45, -0.62], R: [-0.1, 0.075, 0.04] }, drop: 0.05 }])); // the instep up on the bench behind
      return { p, keys, cycle: HOLD, over: 'feet', props: [{ kind: 'box', under: 'foot.L', at: 1, size: [0.4, 0.36] }], view: 90 };
    }
    const keys = bySide(keysIn(p, [
      { arms: HANG, hands: 'open' },
      { arms: HANG, hands: 'open', tilt: -4, legs: { ...STAND, 'thigh.L': [0.01, -1, -0.12], 'shin.L': [0.02, 0.96, -0.28], 'foot.L': [0, 0.3, -0.95] }, body: { 'upperarm.L': [0.25, -0.7, -0.65], 'forearm.L': [0.1, -0.3, -0.95] }, hold: { 'hand.L': skin('foot.L', 0.4, 'up') } },
    ]));
    return { p, keys, cycle: HOLD, over: 'feet', view: 90 };
  },
  /** Kneeling on one knee, the other foot ahead, the hips pressed forward; o.reach: the arms overhead too. */
  kneelingLunge: (o = {}) => {
    const k0 = { tilt: 0, hands: 'open', bones: { ...T(0, 0, 4, 3), ...HIPS_HANDS, ...KNEEL } };
    const k1 = { tilt: -8, hands: 'open', bones: { ...T(-6, -8, 0, 0), ...(o.reach ? OVERHEAD : HIPS_HANDS), thigh: [0.08, -1, 0], shin: [0.04, -0.05, -1], foot: [0, -0.35, -1] } };
    bySide([k0, k1]);
    Object.assign(k1.bones, { 'thigh.L': [0.1, -0.05, 0.99], 'shin.L': [0.05, -0.85, -0.52], 'foot.L': 'level', 'thigh.R': [-0.06, -0.85, -0.5], 'shin.R': [-0.04, -0.05, -1], 'foot.R': [0, -0.35, -1] }); // hips forward and down: the front knee past the ankle, the back knee stays down
    Object.assign(k0.bones, { 'thigh.L': [0.1, -0.08, 0.99], 'shin.L': [0.05, -1, -0.05], 'foot.L': 'level' });
    return { ground: 'knees', keys: [k0, k1], cycle: HOLD };
  },
  /** A deep lunge, both hands down inside the front foot; the near elbow drops, then the chest turns open and that arm reaches up. */
  worlds: () => {
    const legs = { 'thigh.L': [0.14, -0.32, 0.94], 'shin.L': [0.03, -1, 0.06], 'foot.L': [0, -0.05, 1], 'thigh.R': [-0.05, -0.55, -0.83], 'shin.R': [-0.03, -0.3, -0.95], 'foot.R': [0, -0.8, 0.6] };
    const down = { 'hand.L': flr('ankle.L', -0.14, 0.12), 'hand.R': flr('ankle.L', -0.48, 0.1) };
    const arms = A([0.05, -0.9, 0.45], [0, -0.95, 0.3], [0, -0.2, 1]);
    const k0 = { tilt: 55, hands: 'open', bones: { ...T(62, 66, 55, 40), ...arms, ...legs }, hold: down };
    const k1 = { tilt: 62, hands: 'open', bones: { ...T(72, 78, 66, 50), ...arms, ...legs, 'upperarm.L': [0.1, -0.7, -0.7], 'forearm.L': [0, -0.9, 0.4] }, hold: { ...down, 'hand.L': flr('ankle.L', -0.16, 0.28) } };
    const k2 = { tilt: 55, twist: 55, hands: 'open', bones: { ...T(60, 62, 40, 15), ...arms, ...legs, 'upperarm.L': [0.45, 0.89, 0.05], 'forearm.L': [0.45, 0.89, 0.05], 'hand.L': [0.45, 0.89, 0.05] }, hold: { 'hand.R': down['hand.R'] } };
    bySide([k0, k1, k2]);
    return { ground: 'free', keys: [k0, k1, k2], cycle: [[0, 0.6], [1, 1.2], [1, 1], [2, 1.4], [2, 1.6], [0, 1.4]], view: 30 };
  },
  /** On hands and knees, one knee lifted and bent, its foot held by the same-side hand, the hip pressed toward the floor. */
  foursQuad: () => {
    const p = P.fours;
    const keys = bySide(keysIn(p, [
      { body: ARMS4, hands: 'open' },
      { hands: 'open', body: { ...ARMS4, 'upperarm.R': [-0.25, -0.2, -0.95], 'forearm.R': [-0.1, 0.4, -0.9] }, legs: { ...p.legs, 'thigh.R': [-0.04, 0.05, -1], 'shin.R': [-0.03, 0.85, 0.5], 'foot.R': [0, 0.94, -0.33] }, hold: { 'hand.R': skin('foot.R', 0.4, 'up') } },
    ]));
    return { p, keys, cycle: HOLD, view: 90 };
  },
  /** Face down, one heel drawn to the seat by the same-side hand; the forehead on the other forearm. o.lift: the other hand under the hip, the held foot and the shoulders lifting off the floor. o.strap: a band round the foot, both hands drawing it over the shoulder, the knee lifting. */
  proneQuad: (o = {}) => {
    const pillow = { 'upperarm.R': [-0.7, -0.15, 0.7], 'forearm.R': [0.75, -0.1, 0.65], 'hand.R': [0.75, -0.1, 0.65] };
    const base = { ...PRONE_T, ...PRONE, ...pillow, 'upperarm.L': [0.7, -0.15, 0.7], 'forearm.L': [-0.75, -0.1, 0.65], 'hand.L': [-0.75, -0.1, 0.65] };
    const k0 = { tilt: 90, hands: 'open', bones: base };
    const bent = { 'thigh.L': [0.06, 0.1, -1], 'shin.L': [0.02, 0.85, 0.5], 'foot.L': [0, 0.92, -0.38] };
    let k1;
    if (o.lift) {
      const under = { 'upperarm.R': [-0.2, -0.3, -0.93], 'forearm.R': [0.1, -0.35, -0.93], 'hand.R': [0.15, -0.3, -0.94] };
      k1 = { tilt: 86, hands: 'open', bones: { ...base, ...T(70, 62, 55, 45), ...under, 'thigh.L': [0.06, 0.35, -0.93], 'shin.L': [0.02, 0.95, 0.3], 'foot.L': [0, 0.89, -0.46], 'upperarm.L': [0.35, 0.25, -0.9], 'forearm.L': [0.15, 0.6, -0.78], 'hand.L': [0.1, 0.5, -0.86] }, hold: { 'hand.L': skin('foot.L', 0.4, 'up') } };
    } else if (o.strap) {
      k1 = { tilt: 88, hands: 'fist', bones: { ...base, ...T(78, 70, 60, 50), 'thigh.L': [0.06, 0.25, -0.97], 'shin.L': [0.02, 0.9, 0.42], 'foot.L': [0, 0.94, -0.34], 'upperarm.L': [0.25, 0.1, 0.96], 'forearm.L': [-0.2, 0.6, -0.78], 'hand.L': [-0.1, 0.6, -0.8], 'upperarm.R': [-0.05, 0.1, 0.99], 'forearm.R': [0.35, 0.6, -0.72], 'hand.R': [0.25, 0.6, -0.76] } };
      k0.hands = 'fist';
    } else {
      k1 = { tilt: 90, hands: 'open', bones: { ...base, ...bent, 'upperarm.L': [0.35, 0.1, -0.93], 'forearm.L': [0.15, 0.45, -0.88], 'hand.L': [0.1, 0.4, -0.9] }, hold: { 'hand.L': skin('foot.L', 0.4, 'up') } };
    }
    bySide([k0, k1]);
    return { ground: 'front', keys: [k0, k1], cycle: HOLD, props: o.strap ? [{ kind: 'strap', foot: 'L', hands: 'both' }] : [], view: 90 };
  },
  /** Lying on the right side, the lower knee bent in front; the upper heel drawn behind to the seat by its hand. */
  sideQuad: () => {
    const base = { ...SIDE_T, ...PILLOW, ...BELOW, 'upperarm.L': [1, 0.3, 0.05], 'forearm.L': [1, 0.3, 0.1], 'hand.L': [1, 0.25, 0.1], 'thigh.L': [1, 0.06, 0], 'shin.L': [1, 0.05, 0], 'foot.L': [0.4, 0.05, 0.9] };
    const k0 = { roll: 90, hands: 'open', bones: base };
    const k1 = { roll: 90, hands: 'open', bones: { ...base, 'thigh.L': [0.95, 0.08, -0.3], 'shin.L': [-0.95, 0.1, -0.25], 'foot.L': [-0.3, 0.1, -0.95], 'upperarm.L': [0.5, 0.2, -0.85], 'forearm.L': [0.6, 0.15, -0.78] }, hold: { 'hand.L': skin('foot.L', 0.4, 'up') } };
    return { ground: 'free', keys: [k0, k1], cycle: HOLD, view: 0 };
  },
  /** A lunge with the back knee up, hands either side of the front foot; the hips rise (the front knee straightens) and come back down. */
  runners: () => {
    const low = { 'thigh.L': [0.12, -0.35, 0.93], 'shin.L': [0.03, -1, 0.06], 'foot.L': [0, -0.05, 1], 'thigh.R': [-0.05, -0.5, -0.86], 'shin.R': [-0.03, -0.3, -0.95], 'foot.R': [0, -0.8, 0.6] };
    const high = { 'thigh.L': [0.08, -0.72, 0.69], 'shin.L': [0.04, -0.99, -0.12], 'foot.L': [0, -0.05, 1], 'thigh.R': [-0.05, -0.85, -0.52], 'shin.R': [-0.03, -0.75, -0.66], 'foot.R': [0, -0.8, 0.6] };
    const hands = { 'hand.L': flr('ankle.L', 0.18, 0.1), 'hand.R': flr('ankle.L', -0.18, 0.1) };
    const arms = A([0.05, -0.95, 0.3], [0, -0.98, 0.2], [0, -0.2, 1]);
    const k0 = { tilt: 60, hands: 'open', bones: { ...T(65, 70, 60, 45), ...arms, ...low }, hold: hands };
    const k1 = { tilt: 88, hands: 'open', bones: { ...T(110, 115, 110, 100), ...arms, ...high }, hold: hands };
    bySide([k0, k1]);
    return { ground: 'free', keys: [k0, k1], cycle: [[0, 0.6], [1, 1.6], [1, 1.5], [0, 1.6], [0, 1.5]], view: 90 };
  },
  /** Standing, one foot a little ahead, both knees bent, the back heel up and that hip pressed forward. */
  standLunge: () => {
    const p = P.stand;
    const keys = keysIn(p, [
      { arms: HIPS_HANDS, hands: 'open', feet: NARROW, drop: 0 },
      { arms: HIPS_HANDS, hands: 'open', tilt: -8, tr: T(-2, -2, 4, 3), feet: { L: [0.1, 0.075, 0.18], R: [-0.1, 0.075, -0.32] }, drop: 0.08, legs: { 'thigh.L': [0.08, -1, 0.3], 'shin.L': [0.05, -1, -0.05], 'foot.L': 'level', 'thigh.R': [-0.06, -1, -0.15], 'shin.R': [-0.04, -0.8, -0.6], 'foot.R': [0, -0.75, 0.6] } },
    ]);
    return { p, keys: bySide(keys), cycle: HOLD, over: 'feet', view: 90 };
  },
  /** From all fours: the left knee forward, its shin across toward the right hip on its outer side; the right leg long behind, the top of the foot down; upright on the hands, then folded over the front shin. */
  pigeon: () => {
    const legs = { 'thigh.L': [0.22, -0.25, 0.94], 'shin.L': [-0.9, -0.02, -0.42], 'foot.L': [-0.8, -0.05, 0.57], 'thigh.R': [-0.06, -0.45, -0.89], 'shin.R': [-0.03, -0.04, -1], 'foot.R': [0, -0.12, -0.99] }; // the front shin and the back knee and shin down on the floor; the hip can open back only 25°, so the pelvis tips forward and the back thigh slopes
    const k0 = { tilt: 45, hands: 'open', bones: { ...T(30, 24, 14, 8), ...A([0.15, -0.98, 0.1], [0.1, -1, 0.05], [0, -0.2, 1]), ...legs }, hold: { 'hand.L': flr('hip.L', 0.16, 0.22), 'hand.R': flr('hip.R', -0.16, 0.22) } };
    const k1 = { tilt: 35, hands: 'open', bones: { ...T(72, 94, 98, 95), ...A([0.15, -0.75, 0.65], [0.05, -0.15, 1], [0, -0.1, 1]), ...legs }, hold: { 'hand.L': flr('knee.L', 0.1, 0.5), 'hand.R': flr('knee.L', -0.32, 0.52) } }; // folded over the front shin, the forearms down
    bySide([k0, k1]);
    return { ground: 'free', keys: [k0, k1], cycle: HOLD, view: 60 };
  },
  /** Sitting: the left leg in front, thigh ahead and a little out, the shin across on its outer side; the right thigh out to the side, shin back on its inner side; the thighs at a right angle. Sitting tall, then leaning the chest out over the front shin. */
  ninety: () => {
    const legs = { 'thigh.L': [0.34, -0.12, 0.93], 'shin.L': [-0.94, -0.02, 0.34], 'foot.L': [-0.45, -0.05, 0.89], 'thigh.R': [-0.93, -0.12, 0.34], 'shin.R': [-0.34, -0.02, -0.94], 'foot.R': [-0.75, -0.1, -0.65] };
    const k0 = { tilt: -2, hands: 'open', bones: { ...T(2, 0, 4, 2), ...A([0.35, -0.93, -0.05], [0.3, -0.95, 0], [0.1, -0.3, 0.95]), ...legs }, hold: { 'hand.L': flr('hip.L', 0.2, 0.02), 'hand.R': flr('hip.R', -0.2, -0.05) } };
    const k1 = { tilt: 6, hands: 'open', bones: { ...T(44, 54, 40, 26), ...A([0.15, -0.6, 0.78], [0.05, -0.75, 0.66], [0, -0.2, 1]), ...legs }, hold: { 'hand.L': flr('knee.L', 0.12, 0.25), 'hand.R': flr('knee.L', -0.42, 0.28) } };
    bySide([k0, k1]);
    return { ground: 'free', keys: [k0, k1], cycle: HOLD, view: 20 };
  },
  /** Lying face up, knees bent, the right ankle crossed over the left knee; the hands reach behind the left thigh and draw it to the chest. o.seat: sitting, leaning forward over the crossed leg; o.lying: the left leg long, the right knee and ankle held toward the chest. */
  figure4: (o = {}) => {
    const cross = { 'foot.R': skin('thigh.L', 0.82, 'front') };
    if (o.seat) {
      const legs = { 'thigh.L': [0.1, 0.55, 0.83], 'shin.L': [0.05, -0.85, 0.52], 'foot.L': [0, -0.1, 1], 'thigh.R': [-0.85, 0.3, 0.45], 'shin.R': [1, 0.15, 0.15], 'foot.R': [0.1, 0.4, 0.9] };
      const k0 = { tilt: -10, hands: 'open', bones: { ...T(8, 4, 4, 2), ...A([0.25, -0.9, -0.3], [0.2, -0.95, -0.2], [0.1, -0.3, -0.95]), ...legs }, hold: { ...cross, 'hand.L': flr('hip.L', 0.15, -0.2), 'hand.R': flr('hip.R', -0.15, -0.2) } };
      const k1 = { tilt: 18, hands: 'open', bones: { ...T(35, 40, 30, 20), ...A([0.1, -0.45, 0.89], [0.05, -0.5, 0.86]), ...legs }, hold: { ...cross, 'hand.L': skin('shin.R', 0.75, 'front'), 'hand.R': skin('thigh.R', 0.85, 'front') } };
      bySide([k0, k1]);
      return { ground: 'seat', fix: true, keys: [k0, k1], cycle: HOLD, view: 30 };
    }
    if (o.lying) {
      const k0 = lying({ 'thigh.R': [-0.1, 0.95, 0.25], 'shin.R': [1, 0.05, 0.1], 'foot.R': [0.1, 0.5, 0.86], 'upperarm.L': [0.1, 0.7, 0.7], 'forearm.L': [-0.4, 0.6, 0.7], 'upperarm.R': [-0.2, 0.7, 0.68], 'forearm.R': [0, 0.7, 0.7] }, { hold: { 'hand.L': skin('shin.R', 0.9, 'front'), 'hand.R': skin('thigh.R', 0.92, 'right') } });
      const k1 = lying({ ...k0.bones, 'thigh.R': [0.1, 0.85, -0.5], 'shin.R': [1, 0.1, 0.05], 'foot.R': [0.15, 0.95, -0.25] }, { hold: k0.hold });
      return { ground: 'back', keys: [k0, k1], cycle: HOLD, view: 60 };
    }
    const crossed = { 'thigh.R': [-0.75, 0.55, 0.36], 'shin.R': [1, 0.1, 0.05], 'foot.R': [0.1, 0.45, 0.9] };
    const k0 = lying({ ...KNEES_UP, ...crossed }, { hold: { ...cross } });
    const k1 = lying({ ...KNEES_UP, 'thigh.L': [0.08, 0.94, -0.33], 'shin.L': [0.04, 0.05, 1], 'foot.L': [0, 0.95, 0.3], 'thigh.R': [-0.8, 0.55, -0.2], 'shin.R': [1, 0.15, 0.1], 'foot.R': [0.1, 0.5, 0.86], 'upperarm.L': [0.3, 0.55, 0.78], 'forearm.L': [-0.1, 0.45, 0.88], 'upperarm.R': [-0.05, 0.6, 0.8], 'forearm.R': [0.25, 0.5, 0.83] }, { hands: 'fist', hold: { ...cross, 'hand.L': skin('thigh.L', 0.7, [0.7, 0, -1]), 'hand.R': skin('thigh.L', 0.7, [-0.7, 0, -1]) } });
    return { ground: 'back', keys: [k0, k1], cycle: HOLD, view: 60 };
  },
  /** Lying face up, arms out along the floor; one bent knee crossed over to the other side, the hips turning with it, the other hand on the knee. */
  supineTwist: () => {
    const T_FLOOR = A([1, -0.05, 0.05], [1, -0.05, 0.05], [1, -0.05, 0.1]);
    const k0 = lying({ ...T_FLOOR, 'thigh.L': [0.08, 0.72, 0.68], 'shin.L': [0.05, -0.72, 0.68], 'foot.L': 'level' });
    const k1 = lying({ ...T_FLOOR, 'thigh.L': [-0.75, 0.25, 0.6], 'shin.L': [-0.25, -0.65, 0.72], 'foot.L': [-0.5, -0.3, 0.8], 'upperarm.R': [-0.6, 0.1, 0.8], 'forearm.R': [-0.2, 0.1, 0.97], head: [0.4, 0.2, -0.9] }, { roll: 40, hold: { 'hand.R': skin('thigh.L', 0.92, 'left') } });
    bySide([k0, k1]);
    return { ground: 'back', keys: [k0, k1], cycle: HOLD, view: 0 };
  },
  /** Standing, the right leg crossed behind the left; the trunk leans left over the front leg, the right hip pushed out, the right arm arcing overhead. */
  crossLean: () => {
    const p = P.stand;
    const keys = keysIn(p, [
      { arms: HANG, hands: 'open', feet: NARROW, drop: 0 },
      { hands: 'open', tr: SB(22), feet: { L: [0.06, 0.075, 0.04], R: [0.17, 0.075, -0.12] }, drop: 0.015, legs: { 'thigh.L': [0.03, -1, 0.04], 'shin.L': [0.02, -1, 0.02], 'foot.L': 'level', 'thigh.R': [0.3, -1, -0.12], 'shin.R': [0.25, -1, -0.1], 'foot.R': 'level' }, body: { ...HIPS_HANDS, 'upperarm.R': [0.45, 0.88, 0.05], 'forearm.R': [0.62, 0.78, 0.05], 'hand.R': [0.65, 0.75, 0.05] } },
    ]);
    return { p, keys: bySide(keys), cycle: HOLD, over: 'feet', view: 0 };
  },
  /** Lying face up, both knees (or one: o.one, the other leg long) drawn to the chest, the hands under the knees. */
  kneeHug: (o = {}) => {
    const k0 = lying({});
    const hug = { 'thigh.L': [0.15, 0.85, -0.5], 'shin.L': [0.08, -0.4, 0.9], 'upperarm.L': [0.4, 0.6, 0.7], 'forearm.L': [-0.2, 0.3, 0.93] };
    const k1 = lying({ ...hug, ...(o.one ? { 'upperarm.R': [-0.1, 0.6, 0.8], 'forearm.R': [0.3, 0.3, 0.9] } : mirrorKey({ bones: hug }).bones) }, { hold: o.one ? { 'hand.L': skin('thigh.L', 0.9, [0.7, 0, -1]), 'hand.R': skin('thigh.L', 0.9, [-0.7, 0, -1]) } : { 'hand.L': skin('thigh.L', 0.9, 'back'), 'hand.R': skin('thigh.R', 0.9, 'back') } }); // under the knees, never over them
    bySide([k0, k1]);
    return { ground: 'back', keys: [k0, k1], cycle: HOLD, view: 90 };
  },
  /** Sitting, soles together, knees out, the hands round the feet; leaning a little forward. o.curl: hands behind the head, curling the elbows down inside the knees. o.lying: on the back, soles together, the knees falling open. */
  butterfly: (o = {}) => {
    if (o.lying) {
      const k0 = lying({ ...KNEES_UP, 'thigh.L': [0.1, 0.72, 0.68], 'shin.L': [0.05, -0.72, 0.68] });
      const open = { 'thigh.L': [0.72, 0.35, 0.6], 'shin.L': [-0.84, -0.24, 0.5], 'foot.L': [-0.25, 0.05, 0.97] };
      const k1 = lying({ ...open, ...mirrorKey({ bones: open }).bones });
      return { ground: 'back', keys: [k0, k1], cycle: HOLD, view: 0 };
    }
    const legs = L([0.72, 0, 0.69], [-0.96, -0.25, 0], [0.1, -0.1, 1]);
    const feet = { 'hand.L': skin('foot.L', 0.6, 'up'), 'hand.R': skin('foot.R', 0.6, 'up') };
    const head = { 'hand.L': skin('head', 0.5, 'back'), 'hand.R': skin('head', 0.5, 'back') };
    const arms = o.curl ? A([0.75, 0.3, 0.55], [-0.6, 0.5, -0.6]) : A([0.15, -0.8, 0.55], [0.05, -0.6, 0.8]);
    const k0 = { tilt: -15, hands: 'open', bones: { ...T(5, 0, 4, 2), ...arms, ...legs }, hold: o.curl ? head : feet };
    const k1 = { tilt: o.curl ? 20 : 10, hands: 'open', bones: { ...T(o.curl ? 45 : 25, o.curl ? 70 : 25, o.curl ? 70 : 20, o.curl ? 60 : 10), ...arms, ...legs }, hold: o.curl ? head : feet };
    bySide([k0, k1]);
    return { ground: 'seat', fix: true, keys: [k0, k1], cycle: o.curl ? rep(false) : HOLD, view: 0 };
  },
  /** Lying face up, both legs raised and opened wide, the hands on the inner knees. */
  legsV: () => {
    const both = (b) => ({ ...b, ...mirrorKey({ bones: b }).bones });
    const up = { 'thigh.L': [0.06, 0.98, 0.15], 'shin.L': [0.05, 0.98, 0.15], 'foot.L': [0, 0.1, -1] };
    const wide = { 'thigh.L': [0.6, 0.79, 0.1], 'shin.L': [0.6, 0.79, 0.1], 'foot.L': [0.1, 0.1, -1] };
    const arms = { 'upperarm.L': [0.4, 0.6, 0.7], 'forearm.L': [0.2, 0.8, 0.55] };
    const k0 = lying(both({ ...up, ...arms }));
    const k1 = lying(both({ ...wide, ...arms }), { hold: { 'hand.L': skin('thigh.L', 0.9, 'right'), 'hand.R': skin('thigh.R', 0.9, 'left') } });
    return { ground: 'back', keys: [k0, k1], cycle: HOLD, view: 0 };
  },
  /** Lying face up, legs long; one leg swung out wide along the floor, a band from that hand round its foot. */
  legOut: () => {
    const k0 = lying({ 'upperarm.L': [0.35, 0.1, 0.93], 'forearm.L': [0.3, 0.2, 0.93] }, { hands: 'fist' });
    const k1 = lying({ ...k0.bones, 'thigh.L': [0.7, 0.12, 0.7], 'shin.L': [0.7, 0.12, 0.7], 'foot.L': [0.1, 1, 0.1], 'upperarm.L': [0.5, 0.15, 0.85], 'forearm.L': [0.6, 0.3, 0.75] }, { hands: 'fist' });
    bySide([k0, k1]);
    return { ground: 'back', keys: [k0, k1], cycle: HOLD, props: [{ kind: 'strap', foot: 'L', hands: 'L' }], view: 0 };
  },
  /** Lying on the right side, the lower knee bent in front; the upper leg lifted and held behind the knee, drawn toward the shoulder. */
  sideGroin: () => {
    const base = { ...SIDE_T, ...PILLOW, ...BELOW, 'upperarm.L': [1, 0.3, 0.05], 'forearm.L': [1, 0.3, 0.1], 'hand.L': [1, 0.25, 0.1], 'thigh.L': [1, 0.06, 0], 'shin.L': [1, 0.05, 0], 'foot.L': [0.4, 0.05, 0.9] };
    const k1 = { roll: 90, hands: 'open', bones: { ...base, 'thigh.L': [-0.3, 0.75, 0.6], 'shin.L': [0.55, 0.65, 0.5], 'foot.L': [0.2, 0.3, 0.93], 'upperarm.L': [0.5, 0.3, 0.8], 'forearm.L': [0.7, 0.3, 0.65] }, hold: { 'hand.L': skin('thigh.L', 0.88, 'back') } }; // here +x is toward the feet, +y the ceiling: the top knee up and in toward its shoulder
    return { ground: 'free', keys: [{ roll: 90, hands: 'open', bones: base }, k1], cycle: HOLD, view: 0 };
  },
  straddle: () => {
    const k0 = { tilt: -15, hands: 'open', bones: { ...T(5, 0, 4, 2), ...A([0.15, -1, 0.3], [0.05, -0.3, 1]), ...L([0.6, 0, 0.8], [0.6, 0, 0.8], [0, 1, 0.3]) } };
    const k1 = { ...k0, tilt: 30, bones: { ...k0.bones, ...T(40, 50, 45, 35), ...A(g(70, 90), g(68, 90), g(60, 90)) }, hold: { 'hand.L': flr('hips', 0.1, 0.62), 'hand.R': flr('hips', -0.1, 0.62) } };
    return { ground: 'seat', fix: true, keys: [k0, k1], cycle: HOLD, view: 0 };
  },
  /** Facing a wall, hands on it: one foot stepped back, that heel down and the leg straight, the front knee bending as the body leans in. o.elbows: forearms on the wall, both feet back. */
  wallCalf: (o = {}) => {
    const arms = o.elbows ? A([0.2, 0.35, 0.92], [-0.12, 0.97, 0.2], [-0.05, 0.95, 0.3]) : A(g(98, 82), g(100, 86), [0, 0.7, 0.7]);
    const k0 = { tilt: 4, hands: 'open', bones: { ...T(4, 4, 4, 3), ...arms, ...STAND }, feet: NARROW, drop: 0 };
    const k1 = o.elbows
      ? { tilt: 24, hands: 'open', bones: { ...T(24, 24, 18, 10), ...arms, ...L([0.08, -1, -0.42], [0.07, -1, -0.45], 'level') }, feet: { L: [0.1, 0.075, -0.5], R: [-0.1, 0.075, -0.5] }, drop: 0.02 }
      : { tilt: 14, hands: 'open', bones: { ...T(14, 14, 10, 6), ...arms, 'thigh.L': [0.08, -1, -0.45], 'shin.L': [0.07, -1, -0.45], 'foot.L': 'level', 'thigh.R': [-0.08, -1, 0.35], 'shin.R': [-0.07, -1, -0.12], 'foot.R': 'level' }, feet: { L: [0.1, 0.075, -0.5], R: [-0.1, 0.075, 0.12] }, drop: 0.04 };
    bySide([k0, k1]);
    return { ground: 'free', keys: [k0, k1], cycle: HOLD, props: [{ kind: 'wall', on: o.elbows ? 'forearms' : 'hands', face: [0, 0, 1], at: 1 }], view: 90 };
  },
  /** One heel up on a step, that leg straight; leaning forward, the same-side hand draws the toes back, the other hand on its own thigh. */
  heelStep: () => {
    const p = P.stand;
    const keys = keysIn(p, [
      { arms: HANG, hands: 'open', feet: NARROW, drop: 0 },
      { tilt: 38, tr: T(45, 50, 40, 30), d: 0, hands: 'open', feet: { L: [-0.05, 0.16, 0.42], R: [-0.1, 0.075, -0.05] }, drop: 0.06, legs: { 'thigh.L': [0.05, -0.82, 0.57], 'shin.L': [0.04, -0.85, 0.53], 'foot.L': [0, 0.6, 0.8], 'thigh.R': [-0.08, -1, 0.15], 'shin.R': [-0.06, -1, -0.1], 'foot.R': 'level' }, body: A([0.15, -0.9, 0.4], [0.05, -0.8, 0.6]), hold: { 'hand.L': skin('foot.L', 0.85, 'up'), 'hand.R': skin('thigh.R', 0.7, 'front') } },
    ]);
    return { p, keys: bySide(keys), cycle: HOLD, over: 'feet', props: [{ kind: 'box', under: 'foot.L', at: 1, size: [0.4, 0.4] }], view: 90 };
  },
  /** Feet hip-width, one a little ahead; both knees bend, the back heel stays down. */
  soleus: () => {
    const p = P.stand;
    const keys = keysIn(p, [
      { arms: HIPS_HANDS, hands: 'open', feet: NARROW, drop: 0 },
      { arms: HIPS_HANDS, hands: 'open', feet: { L: [0.1, 0.075, 0.2], R: [-0.1, 0.075, -0.3] }, drop: 0.12, legs: { 'thigh.L': [0.08, -1, 0.45], 'shin.L': [0.05, -1, -0.25], 'foot.L': 'level', 'thigh.R': [-0.06, -1, 0.15], 'shin.R': [-0.03, -0.95, -0.3], 'foot.R': 'level' } },
    ]);
    return { p, keys: bySide(keys), cycle: HOLD, over: 'feet', view: 90 };
  },
  /** Standing, a band round the front foot: that leg straight, toes up, the back knee bent; leaning forward and pulling the band. */
  standStrap: () => {
    const p = P.stand;
    const hold = A([0.15, -0.9, 0.4], [0.05, -0.6, 0.8], [0, -0.3, 0.95]);
    const keys = keysIn(p, [
      { arms: hold, hands: 'fist', feet: NARROW, drop: 0 },
      { arms: hold, hands: 'fist', tilt: 35, tr: T(40, 45, 35, 25), feet: { L: [0.08, 0.075, 0.38], R: [-0.1, 0.075, -0.08] }, drop: 0.1, legs: { 'thigh.L': [0.04, -0.75, 0.66], 'shin.L': [0.03, -0.75, 0.66], 'foot.L': [0, 0.5, 0.86], 'thigh.R': [-0.08, -1, 0.35], 'shin.R': [-0.05, -1, -0.2], 'foot.R': 'level' } },
    ]);
    return { p, keys: bySide(keys), cycle: HOLD, over: 'feet', props: [{ kind: 'strap', foot: 'L', hands: 'both' }], view: 90 };
  },
  /** On a chair, hands on the seat's edges: one leg straightened out in front, ankle flexed, swung out to the side and back. */
  chairLeg: () => {
    const p = P.seat;
    const edge = { 'hand.L': ['@hip.L', 0.14, -0.1, 0.04], 'hand.R': ['@hip.R', -0.14, -0.1, 0.04] };
    const keys = keysIn(p, [
      { arms: A([0.3, -0.95, 0], [0.2, -0.98, 0.05]), hands: 'fist', hold: edge },
      { arms: A([0.3, -0.95, 0], [0.2, -0.98, 0.05]), hands: 'fist', hold: edge, legs: { ...SIT, 'thigh.L': [0.12, -0.02, 1], 'shin.L': [0.1, 0.05, 1], 'foot.L': [0, 1, 0.2] } },
      { arms: A([0.3, -0.95, 0], [0.2, -0.98, 0.05]), hands: 'fist', hold: edge, legs: { ...SIT, 'thigh.L': [0.72, -0.02, 0.7], 'shin.L': [0.72, 0.05, 0.7], 'foot.L': [0, 1, 0.2] } },
    ]);
    return { p, keys: bySide(keys), cycle: [[0, 0.5], [1, 1.2], [2, 1.4], [2, 0.6], [1, 1.4], [0, 1.2]], view: 0 };
  },
  /** Kneeling, sitting back to the heels, folded forward, the forehead down, the arms long on the floor ahead. */
  child: () => {
    const k0 = { tilt: 0, hands: 'open', bones: { ...T(0, 0, 4, 3), ...HANG, ...KNEEL } };
    const k1 = { tilt: 50, hands: 'open', bones: { ...T(95, 120, 135, 145), ...A([0.15, -0.3, 0.94], [0.1, -0.15, 1], [0, -0.15, 1]), thigh: unit([0.15, -0.35, 0.92]), shin: [0.04, -0.05, -1], foot: [0, -0.35, -1] }, hold: { 'hand.L': flr('top', 0.16, 0.3), 'hand.R': flr('top', -0.16, 0.3) } }; // the seat back on the heels: the hip folds 120°, the rest is the spine
    bySide([k0, k1]);
    return { ground: 'knees', keys: [k0, k1], cycle: HOLD, view: 90 };
  },
  /** Kneeling up, the hips pressed forward and the back arched, the hands back on the heels, looking up. */
  camel: () => {
    const k0 = { tilt: 0, hands: 'open', bones: { ...T(0, 0, 4, 3), ...HIPS_HANDS, ...KNEEL } };
    const k1 = { tilt: -18, hands: 'open', bones: { ...T(-30, -48, -62, -55), ...A([0.25, -0.75, -0.6], [0.1, -0.9, -0.4], [0, -0.5, -0.86]), thigh: [0.08, -0.97, -0.18], shin: [0.04, -0.05, -1], foot: [0, -0.35, -1] }, hold: { 'hand.L': skin('foot.L', 0.1, 'down'), 'hand.R': skin('foot.R', 0.1, 'down') } };
    bySide([k0, k1]);
    return { ground: 'knees', keys: [k0, k1], cycle: HOLD, view: 90 };
  },
  /** Face down, hands under the shoulders; the chest lifts, the hips stay down. */
  cobra: () => {
    const k0 = { tilt: 90, hands: 'open', bones: { ...PRONE_T, ...A([0.4, -0.2, -0.9], [0.1, -1, 0.3], [0, -0.15, 1]), ...PRONE }, hold: { 'hand.L': flr('shoulder.L', 0.06, -0.04), 'hand.R': flr('shoulder.R', -0.06, -0.04) } };
    const k1 = { tilt: 85, hands: 'open', bones: { ...T(55, 30, 20, 10), ...A([0.15, -1, -0.25], [0.08, -1, 0.05], [0, -0.15, 1]), ...PRONE }, hold: { 'hand.L': flr('hip.L', 0.12, 0.62), 'hand.R': flr('hip.R', -0.12, 0.62) } };
    bySide([k0, k1]);
    return { ground: 'front', keys: [k0, k1], cycle: HOLD, view: 90 };
  },
  /** Draped face down over a ball at the hips, hands and feet on the floor. */
  ballDrape: () => {
    const k = { tilt: 100, hands: 'open', bones: { ...T(125, 130, 120, 110), ...A([0.15, -0.9, 0.4], [0.1, -0.95, 0.3], [0, -0.2, 1]), ...L([0.08, -0.75, -0.66], [0.05, -0.85, -0.52], [0, -0.75, 0.6]) }, hold: { 'hand.L': flr('shoulder.L', 0.05, 0.25), 'hand.R': flr('shoulder.R', -0.05, 0.25) } };
    const k0 = { ...k, tilt: 92, bones: { ...k.bones, ...T(105, 110, 100, 95) } };
    bySide([k0, k]);
    return { ground: 'free', keys: [k0, k], cycle: HOLD, props: [{ kind: 'swiss', under: 'hips' }], view: 90 };
  },
  /** On all fours: the back hollowed (cow) and rounded (cat) in turn; o.cat: rounded and held. */
  catCow: (o = {}) => {
    const b = P.fours;
    const flat = { tilt: 90, hands: 'open', bones: { ...T(90, 90, 80, 70), ...ARMS4, ...b.legs } };
    const cow = { tilt: 90, hands: 'open', bones: { ...T(75, 110, 120, 125), ...ARMS4, ...b.legs } };
    const cat = { tilt: 90, hands: 'open', bones: { ...T(105, 75, 60, 50), ...ARMS4, ...b.legs } };
    return o.cat ? { ground: 'knees', keys: [flat, cat], cycle: HOLD, view: 90 } : { ground: 'knees', keys: [cow, cat], cycle: [[0, 0.5], [1, 2], [1, 1], [0, 2]], view: 90 };
  },
  /** Standing, straight arms swung up in front to overhead and down, wider each time. */
  armSwing: () => {
    const p = P.stand;
    return { p, keys: keysIn(p, [{ arms: HANG, hands: 'open' }, { arms: OVERHEAD, hands: 'open', tr: T(-3, -6, -6, -4) }]), cycle: [[0, 0.4], [1, 0.7], [0, 0.7]], view: 90 };
  },
  dog: () => ({ ground: 'free', keys: [{ tilt: 77, hands: 'open', bones: { ...plank(13), upperarm: [0.06, -1, 0], forearm: [0.02, -1, 0], hand: [0, -0.15, 1] } }, { tilt: 125, hands: 'open', bones: { ...T(130, 135, 140, 140), ...A([0.12, -0.72, 0.68], [0.08, -0.72, 0.68], [0, -0.15, 1]), ...L([0.08, -0.7, -0.7], [0.06, -0.7, -0.7], 'level') } }], cycle: HOLD }),
  /** Sitting, the right knee up and crossed over the long left leg, the foot down outside the left knee; turning right, the left elbow outside the right knee, the right hand on the floor behind. */
  twistSeat: () => {
    const legs = { 'thigh.L': [0.08, 0, 1], 'shin.L': [0.05, 0, 1], 'foot.L': [0, 1, 0.3], 'thigh.R': [0.38, 0.5, 0.78], 'shin.R': [0.18, -0.8, 0.57], 'foot.R': [0, -0.05, 1] }; // the right foot down outside the left knee
    const k0 = { tilt: -12, hands: 'open', bones: { ...T(5, 0, 4, 2), ...A([0.15, -1, 0.3], [0.05, -0.3, 1]), ...legs } };
    const k1 = { tilt: -12, twist: -45, hands: 'open', bones: { ...T(5, 0, 4, -10), 'upperarm.L': [-0.78, -0.35, 0.52], 'forearm.L': [-0.15, 0.95, 0.27], 'hand.L': [-0.1, 0.97, 0.2], 'upperarm.R': [-0.2, -0.85, -0.5], 'forearm.R': [-0.1, -0.95, -0.3], 'hand.R': [0, -0.2, -1], ...legs }, hold: { 'hand.R': flr('hip.R', -0.1, -0.28) } };
    bySide([k0, k1]);
    return { ground: 'seat', fix: true, keys: [k0, k1], cycle: HOLD, view: 0 };
  },
  /** On a chair, fingers laced behind the head: the trunk turns one way and the other. o.stand: standing, hands on the hips; o.ball: standing, an exercise ball held out in front. */
  chairTwist: (o = {}) => {
    const p = o.stand ? P.stand : P.seat;
    const head = { 'hand.L': skin('head', 0.5, 'back'), 'hand.R': skin('head', 0.5, 'back') };
    const arms = o.ball ? A([0.3, -0.12, 0.95], [0.22, -0.05, 0.97], [-0.3, 0, 0.95]) : o.stand ? HIPS_HANDS : A([0.9, 0.35, -0.1], [-0.5, 0.5, -0.7]);
    const keys = keysIn(p, [0, 45, -45].map((twist) => ({ arms, hands: 'open', twist, hold: o.stand ? undefined : head, tr: T(0, 0, 10, 8), ...(o.stand && { feet: NARROW, drop: 0 }) })));
    return { p, keys: bySide(keys), cycle: [[0, 0.5], [1, 1.2], [1, 0.8], [0, 1.2], [2, 1.2], [2, 0.8], [0, 1.2]], over: o.stand ? 'feet' : undefined, props: o.ball ? [{ kind: 'ball', r: 0.3, swiss: true }] : p.props ?? [], view: 0 };
  },
  /** Fingers laced, arms reaching forward at shoulder height, the upper back rounding and the shoulders drawn forward. */
  roundReach: () => {
    const p = P.stand;
    const arms = A([0.12, 0.05, 1], [-0.12, 0.05, 1], [-0.25, 0, 0.97]);
    const keys = keysIn(p, [
      { arms: HANG, hands: 'open' },
      { arms, hands: 'open', tr: T(0, 22, 28, 18), body: { clavicle: unit([1, -0.1, 0.4]) }, hold: { 'hand.R': skin('hand.L', 0.6, 'right') } },
    ]);
    return { p, keys: bySide(keys), cycle: HOLD, view: 90 };
  },
  /** In a doorway, forearms up on the frame, elbows at shoulder height; one foot steps through and the chest leans forward. */
  doorway: () => {
    const p = P.stand;
    const cactus = A([0.97, 0.05, -0.2], [0.05, 1, -0.08], [0.05, 1, -0.05]);
    const keys = keysIn(p, [
      { arms: cactus, hands: 'open', feet: NARROW, drop: 0 },
      { arms: cactus, hands: 'open', tilt: 8, tr: T(12, 14, 8, 5), feet: { L: [0.1, 0.075, 0.28], R: [-0.1, 0.075, -0.3] }, drop: 0.03, legs: { 'thigh.L': [0.08, -1, 0.3], 'shin.L': [0.06, -1, -0.02], 'foot.L': 'level', 'thigh.R': [-0.08, -1, -0.12], 'shin.R': [-0.06, -1, -0.25], 'foot.R': 'level' } },
    ]);
    return { p, keys: bySide(keys), cycle: HOLD, ground: 'free', props: [{ kind: 'frame', at: 1 }], view: 30 };
  },
  /** Hands behind the head (or on top of it: o.top; on the lower back, fingers down: o.low), elbows pulled back; o.seat: sitting on the floor. */
  elbowsBack: (o = {}) => {
    const p = o.seat ? P.longSit : P.stand;
    const at = o.low ? { 'hand.L': skin('spine', 0.3, [0.6, 0, -1]), 'hand.R': skin('spine', 0.3, [-0.6, 0, -1]) }
      : o.top ? { 'hand.L': ['@top', 0.03, 0.02, 0], 'hand.R': ['@top', -0.03, 0.02, 0] } : { 'hand.L': skin('head', 0.5, 'back'), 'hand.R': skin('head', 0.5, 'back') };
    const legs = o.seat ? L([0.15, 0.5, 0.85], [0.08, -0.6, 0.8], 'level') : undefined;
    const arms = o.low ? [A([0.75, -0.55, -0.35], [-0.35, -0.55, -0.75], [-0.1, -0.95, -0.2]), A([0.58, -0.5, -0.64], [-0.45, -0.5, -0.74], [-0.1, -0.95, -0.2])] : [A([0.7, 0.45, 0.55], [-0.5, 0.6, -0.6]), A([0.95, 0.3, -0.12], [-0.45, 0.6, -0.65])];
    const keys = keysIn(p, [
      { arms: arms[0], hands: 'open', hold: at, legs },
      { arms: arms[1], hands: 'open', hold: at, legs, tr: o.seat ? T(6, 2, 4, 3) : T(-4, -8, 4, 3) }, // sitting: upright, only the elbows go back
    ]);
    return { p, keys: bySide(keys), cycle: HOLD, view: o.low ? 30 : 0 };
  },
  /** On the edge of a chair, hands gripping its back behind; arms straight, the chest drawn forward. */
  chairChest: () => {
    const p = P.seat;
    const keys = keysIn(p, [{ arms: A([0.25, -0.8, -0.55], [0.15, -0.85, -0.5]), hands: 'fist' }, { arms: A([0.25, -0.72, -0.65], [0.18, -0.72, -0.67]), hands: 'fist', tr: T(-6, -14, 0, 0) }]);
    return { p, keys: bySide(keys), cycle: HOLD, props: [SEAT, BACK], view: 90 };
  },
  /** A broomstick held wide in front, lifted overhead and behind (o.half: to behind the head and back). */
  passThrough: (o = {}) => {
    const p = P.stand;
    const grips = [[-0.58, 0.25], [0.3, 0.48], [0.62, -0.02], [0.32, -0.45], [-0.5, -0.32]].slice(0, o.half ? 4 : 5);
    const keys = keysIn(p, grips.map((grip) => ({ arms: HANG, hands: 'fist', grip })));
    // grasp 'none': the stick circles the shoulders, so a set grip asks for a half turn somewhere on the way and flips there.
    return { p, keys, width: 0.55, load: 0, cycle: there(keys.length, 0.9), props: [{ kind: 'bar', len: 1.5, stick: true }], view: 90, grasp: 'none' };
  },
  /** On hands and knees beside a ball, one elbow on it with the arm out to the side; the chest sinks toward the floor. */
  ballChest: () => {
    const p = P.fours;
    const out = { ...ARMS4, 'upperarm.L': [1, -0.05, 0.15], 'forearm.L': [0.7, 0.05, 0.7], 'hand.L': [0.6, 0, 0.8] };
    const keys = bySide(keysIn(p, [{ body: out, hands: 'open' }, { body: out, hands: 'open', tr: T(0, -8, -10, -18), d: 100 }]));
    return { p, keys, cycle: HOLD, props: [{ kind: 'swiss', under: 'forearm.L' }], view: 0 };
  },
  /** Standing, straight arms swung from together in front to wide behind and back, quickly. */
  clap: () => {
    const p = P.stand;
    return { p, keys: keysIn(p, [{ arms: A([0.06, 0, 1], [0.03, 0, 1], [0, 0, 1]), hands: 'open' }, { arms: A([0.85, 0.02, -0.5], [0.85, 0.02, -0.5], [0.85, 0, -0.5]), hands: 'open' }]), cycle: [[0, 0.35], [1, 0.45], [0, 0.45]], view: 0 };
  },
  /** Straight arms out to the sides, palms down, drawn back as far as they go; o.seat: sitting on the floor, knees bent. */
  armsBack: (o = {}) => {
    const p = o.seat ? P.longSit : P.stand;
    const legs = o.seat ? L([0.15, 0.5, 0.85], [0.08, -0.6, 0.8], 'level') : undefined;
    return { p, keys: bySide(keysIn(p, [{ arms: T_ARMS, hands: 'open', legs }, { arms: A([0.8, 0, -0.6], [0.8, 0, -0.6], [0.8, -0.05, -0.6]), hands: 'open', legs }])), cycle: HOLD, view: 0 };
  },
  /** Arms hanging, the shoulders raised to the ears and lowered. */
  shrug: () => {
    const p = P.stand;
    return { p, keys: bySide(keysIn(p, [{ arms: HANG, hands: 'open', body: { clavicle: CLAV } }, { arms: HANG, hands: 'open', body: { clavicle: unit([1, 0.45, -0.05]) } }])), cycle: [[0, 0.5], [1, 0.9], [1, 0.4], [0, 0.9]], view: 0 };
  },
  /** Hands clasped behind the back, arms straight, lifted; o.seat: sitting on the floor, knees bent. */
  armsBehind: (o = {}) => {
    const p = o.seat ? P.longSit : P.stand;
    const legs = o.seat ? L([0.15, 0.5, 0.85], [0.08, -0.6, 0.8], 'level') : undefined;
    const clasp = { 'hand.R': skin('hand.L', 0.55, 'right') };
    const keys = keysIn(p, [
      { arms: A([0.12, -0.95, -0.28], [0.02, -0.95, -0.3], [-0.05, -0.95, -0.3]), hands: 'open', legs, hold: clasp },
      { arms: A([0.1, -0.6, -0.8], [0.02, -0.55, -0.83], [-0.05, -0.55, -0.83]), hands: 'open', legs, hold: clasp, tr: T(6, 8, 4, 3) },
    ]);
    return { p, keys: bySide(keys), cycle: HOLD, view: 90 };
  },
  /** One straight arm across the chest, the other hand holding it above the elbow and drawing it in. o.wrist: the other hand holds its wrist low by the hip, then straightens it and lifts it to shoulder height. */
  crossBody: (o = {}) => {
    const p = P.stand;
    if (o.wrist) {
      const wrist = { 'hand.R': skin('forearm.L', 0.92, 'front') };
      const low = { 'upperarm.L': [-0.3, -0.85, 0.42], 'forearm.L': [-0.75, -0.45, 0.48], 'hand.L': [-0.8, -0.45, 0.4], 'upperarm.R': [-0.1, -0.95, 0.25], 'forearm.R': [0.35, -0.35, 0.87] };
      const high = { 'upperarm.L': [-0.78, 0.02, 0.62], 'forearm.L': [-0.85, 0.02, 0.52], 'hand.L': [-0.85, 0, 0.52], 'upperarm.R': [-0.2, -0.55, 0.81], 'forearm.R': [0.35, 0.25, 0.9] };
      const keys = bySide(keysIn(p, [{ arms: HANG, hands: 'open' }, { arms: HANG, hands: 'open', body: low, hold: wrist }, { arms: HANG, hands: 'open', body: high, hold: wrist }]));
      return { p, keys, cycle: [[0, 0.5], [1, 1], [2, 1.8], [2, 4], [1, 1.5], [0, 1]], view: 0 };
    }
    return { p, keys: bySide(keysIn(p, [{ arms: HANG, hands: 'open' }, { arms: HANG, hands: 'open', body: { 'upperarm.L': [-0.78, 0.02, 0.62], 'forearm.L': [-0.85, 0.02, 0.52], 'hand.L': [-0.85, 0, 0.52], 'upperarm.R': [-0.25, -0.5, 0.82], 'forearm.R': [0.7, 0.4, 0.6] }, hold: { 'hand.R': skin('upperarm.L', 0.85, 'left') } }])), cycle: HOLD, view: 0 };
  },
  /** One arm overhead, elbow bent, the hand down between the shoulder blades; the other hand on that elbow. */
  overheadTri: () => {
    const p = P.stand;
    return { p, keys: bySide(keysIn(p, [{ arms: HANG, hands: 'open' }, { arms: HANG, hands: 'open', body: { 'upperarm.L': [0, 1, 0.07], 'forearm.L': [0.26, -0.64, -0.72], 'hand.L': [0.26, -0.64, -0.72], 'upperarm.R': [0.38, 0.64, 0.66], 'forearm.R': [0.81, 0.34, -0.47] } }])), cycle: HOLD, view: 30 }; // both arms searched within the rig's limits (a hold's reach bends the helper out): the hand drops behind the neck, the helper hand comes up across the face to the raised elbow
  },
  /** One arm across the body and over the other shoulder, the hand down the back; the other hand holds its elbow. */
  triSide: () => {
    const p = P.stand;
    return { p, keys: bySide(keysIn(p, [{ arms: HANG, hands: 'open' }, { arms: HANG, hands: 'open', body: { 'upperarm.R': [0.7, 0.45, 0.55], 'forearm.R': [0.3, 0.3, -0.9], 'hand.R': [0.1, -0.3, -0.95], 'upperarm.L': [0.4, -0.5, 0.77], 'forearm.L': [-0.6, 0.5, 0.62] }, hold: { 'hand.L': skin('upperarm.R', 0.92, 'back') } }])), cycle: HOLD, view: 0 };
  },
  /** Leaning to one side, the top arm overhead. Variants by o: both arms up, the right hand holding the left wrist (standing); head (left hand behind the head, right on the hip, wider stance); seat (on a chair, the other hand on the seat); floor (sitting, soles together, the other hand on the floor); wall (forearm up on a wall beside). */
  sideReach: (o = {}) => {
    const p = o.seat ? P.seat : o.floor ? P.longSit : P.stand;
    const lean = { ...SB(-25) };
    let body = { 'upperarm.L': [-0.4, 0.92, 0], 'forearm.L': [-0.55, 0.83, 0], 'hand.L': [-0.6, 0.8, 0], 'upperarm.R': [-0.25, -0.95, 0.1], 'forearm.R': [-0.2, -0.95, 0.1] };
    let hold;
    let legs;
    if (o.both) {
      body = { 'upperarm.L': [-0.35, 0.93, 0.05], 'forearm.L': [-0.5, 0.86, 0.05], 'hand.L': [-0.55, 0.83, 0.05], 'upperarm.R': [-0.2, 0.96, 0.15], 'forearm.R': [0.3, 0.9, 0.2] };
      hold = { 'hand.R': skin('forearm.L', 0.92, 'right') };
    } else if (o.head || o.floor) {
      body = { 'upperarm.L': [0.75, 0.6, -0.1], 'forearm.L': [-0.4, 0.6, -0.7], 'hand.L': [-0.5, 0.5, -0.7], 'upperarm.R': [-0.4, -0.9, 0.1], 'forearm.R': [-0.2, -0.95, 0.2] };
      hold = { 'hand.L': skin('head', 0.5, [0.6, 0, -1]), 'hand.R': o.floor ? flr('hip.R', -0.3, 0) : skin('hips', 0.5, 'right') };
      if (o.floor) legs = L([0.72, 0, 0.69], [-0.96, -0.25, 0], [0.1, -0.1, 1]);
      if (o.head) legs = WIDE;
    } else if (o.seat) {
      hold = { 'hand.R': ['@hip.R', -0.14, -0.1, 0.04] };
    } else if (o.wall) {
      body = { 'upperarm.L': [0.45, 0.89, 0], 'forearm.L': [0.15, 0.98, 0.1], 'hand.L': [0.1, 0.98, 0.1] };
      Object.assign(lean, SB(10));
    }
    const keys = bySide(keysIn(p, [{ arms: HANG, hands: 'open', legs }, { hands: 'open', tr: lean, body, hold, legs }]));
    return { p, keys, cycle: HOLD, props: o.wall ? [{ kind: 'wall', on: 'forearm.L', face: [1, 0, 0], at: 1 }] : p.props, view: 0 };
  },
  /** Lying on the left side, the lower knee bent in front; the top leg long behind it, the top arm stretched past the head, its wrist drawn by the other hand. */
  sideLie: () => {
    const base = mirrorKey({ roll: 90, bones: { ...SIDE_T, ...PILLOW, ...BELOW, 'upperarm.L': [-0.9, 0.35, 0.1], 'forearm.L': [-0.92, 0.3, 0.1], 'hand.L': [-0.92, 0.3, 0.1], 'thigh.L': [1, 0.04, -0.15], 'shin.L': [1, 0.03, -0.12], 'foot.L': [0.4, 0, 0.9] } });
    const k0 = { ...base, hands: 'open', bones: { ...base.bones, 'upperarm.R': [0.9, 0.35, 0.05], 'forearm.R': [0.92, 0.3, 0.1], 'hand.R': [0.92, 0.3, 0.1] } };
    const k1 = { ...base, hands: 'open', hold: { 'hand.L': skin('forearm.R', 0.9, 'left') } };
    return { ground: 'free', keys: [k0, k1], cycle: HOLD, view: 0 };
  },
  /** One arm straight out in front, palm up; the other hand draws its fingers down and back. */
  wristPull: () => {
    const p = P.stand;
    const k = keysIn(p, [{ arms: HANG, hands: 'open' }, { arms: HANG, hands: 'open', body: { 'upperarm.L': g(88, 90), 'forearm.L': g(90, 90), 'hand.L': [0, -0.85, 0.5], 'upperarm.R': [-0.2, -0.6, 0.78], 'forearm.R': [0.6, 0.35, 0.72], 'hand.R': [0.4, 0.2, 0.9] }, hold: { 'hand.R': ['@middle1.L', 0, -0.01, 0.04] } }]);
    return { p, keys: bySide(k), cycle: HOLD, view: 90 };
  },
  /** On hands and knees, the hands turned round, fingers toward the knees; the seat eases back. */
  kneelWrist: () => {
    const p = P.fours;
    const body = A([0.08, -1, 0], [0.04, -1, 0], [0, -0.15, -1]); // the hands turned round
    const down = (dz) => ({ 'hand.L': flr('hips', 0.17, 0.62 + dz), 'hand.R': flr('hips', -0.17, 0.62 + dz) });
    const keys = bySide(keysIn(p, [{ body, hands: 'open', hold: down(0) }, { body, hands: 'open', move: [0, -0.12], hold: down(0.12), tilt: 70 }]));
    return { p, keys, cycle: HOLD, view: 90 };
  },
  /** The head tilted toward one shoulder, that hand resting over the top of the head; the other shoulder down. o.chin: sitting, fingers laced behind the head, the chin drawn to the chest. */
  neckTilt: (o = {}) => {
    if (o.chin) {
      const p = P.longSit;
      const back = { 'hand.L': skin('head', 0.55, 'back'), 'hand.R': skin('head', 0.55, 'back') };
      const legs = L([0.15, 0.5, 0.85], [0.08, -0.6, 0.8], 'level');
      const arms = A([0.45, 0.2, 0.87], [-0.55, 0.65, -0.5]);
      return { p, keys: bySide(keysIn(p, [{ arms, hands: 'open', legs, hold: back }, { arms, hands: 'open', legs, hold: back, tr: T(4, 8, 40, 62) }])), cycle: HOLD, view: 90 };
    }
    const p = P.stand;
    const tr = { ...T(0, 0, 0, 0), neck: up(0, 28), head: up(0, 38) };
    return { p, keys: bySide(keysIn(p, [{ arms: HANG, hands: 'open' }, { arms: HANG, hands: 'open', tr, body: { 'upperarm.L': [0.6, 0.75, 0.25], 'forearm.L': [-0.7, 0.55, 0.2] }, hold: { 'hand.L': skin('head', 0.62, 'right') } }])), cycle: HOLD, view: 0 };
  },
  /** Fingers laced, palms to the ceiling, arms straight up. */
  reachUp: () => {
    const p = P.stand;
    return { p, keys: bySide(keysIn(p, [{ arms: HANG, hands: 'open' }, { arms: A([0.12, 1, 0.08], [0.02, 1, 0.05], [-0.2, 0.95, 0.05]), hands: 'open', tr: T(-4, -6, -6, -4), hold: { 'hand.R': skin('hand.L', 0.55, 'right') } }])), cycle: HOLD, view: 90 };
  },
  /** Slow circles of one joint: arm, elbow (hands on the shoulders), wrist, shoulder, hips (hands on them), ankle (on one leg), knees (together, bent), hipOpen (a knee raised and opened round), fours (on all fours, one knee lifted and circled). */
  circles: (o = {}) => {
    const p = P.stand;
    const ring = (f) => [0, 90, 180, 270].map((a) => f(Math.cos(a * RAD), Math.sin(a * RAD)));
    if (o.part === 'fours') {
      const legs = [[[0.1, -0.6, 0.8], [0.03, -0.8, -0.6]], [[0.85, -0.45, 0.25], [0.1, -0.1, -1]], [[0.15, 0.15, -0.97], [0.05, 1, 0.15]], [[0.05, -0.75, -0.35], [0.02, 0.42, -0.9]]];
      const keys = keysIn(P.fours, legs.map(([t, s]) => ({ hands: 'open', body: { ...ARMS4, 'thigh.L': t, 'shin.L': s, 'foot.L': s } })));
      return { p: P.fours, keys: bySide(keys), cycle: loop(4, 0.7), view: 30 };
    }
    if (o.part === 'hipOpen') {
      const legs = [[[0.1, 0.02, 1], [0.05, -1, 0.05], [0, -0.2, 1]], [[0.8, 0.02, 0.6], [0.05, -1, 0.05], [0.55, -0.2, 0.8]], [[0.55, -0.7, -0.2], [0.1, -0.6, -0.8], [0, -0.8, 0.5]], [[0.12, -0.85, 0.5], [0.05, -0.95, -0.2], [0, -0.3, 1]]];
      const keys = keysIn(p, legs.map(([t, s, f]) => ({ arms: HIPS_HANDS, hands: 'open', legs: { ...STAND, 'thigh.L': t, 'shin.L': s, 'foot.L': f } }))); // no feet: the stance would put the raised foot back down
      return { p, keys: bySide(keys), cycle: loop(4, 0.7), over: 'feet', view: 30 };
    }
    if (o.part === 'ankle') {
      const keys = keysIn(p, ring((c, s) => ({ arms: HIPS_HANDS, hands: 'open', legs: { ...STAND, 'thigh.L': [0.08, -0.8, 0.6], 'shin.L': [0.04, -0.99, 0.1], 'foot.L': unit([0.45 * c, -0.3 + 0.4 * s, 0.85]) } }))); // the foot a hand's breadth off the floor
      return { p, keys: bySide(keys), cycle: loop(4, 0.45), over: 'feet', view: 30 };
    }
    if (o.part === 'knees') {
      const keys = keysIn(p, ring((c, s) => ({ arms: HIPS_HANDS, hands: 'open', feet: { L: [0.07, 0.075, 0], R: [-0.07, 0.075, 0] }, drop: 0.05, legs: { 'thigh.L': unit([0.04 + 0.16 * c, -1, 0.18 + 0.14 * s]), 'shin.L': unit([0.04 - 0.16 * c, -1, -0.18 - 0.14 * s]), 'foot.L': 'level', 'thigh.R': unit([-0.04 + 0.16 * c, -1, 0.18 + 0.14 * s]), 'shin.R': unit([-0.04 - 0.16 * c, -1, -0.18 - 0.14 * s]), 'foot.R': 'level' } })));
      return { p, keys, cycle: loop(4, 0.5), over: 'feet', view: 30 };
    }
    if (o.part === 'hips') {
      const keys = ring((c, s) => keysIn(p, [{ arms: HIPS_HANDS, tr: { ...T(0, 0, 4, 3), spine: up(10 * c, 10 * s), chest: up(-4 * c, -6 * s) } }])[0]);
      return { p, keys, cycle: loop(4, 0.5), over: 'feet', view: 0 };
    }
    if (o.part === 'elbow') {
      const shoulders = { 'hand.L': ['@shoulder.L', 0, 0.07, 0], 'hand.R': ['@shoulder.R', 0, 0.07, 0] };
      const keys = keysIn(p, ring((c, s) => ({ arms: A(g(90 + 18 * s, 18 * c), [-0.6, 0.75, -0.2]), hands: 'open', hold: shoulders })));
      return { p, keys: bySide(keys), cycle: loop(4, 0.45), view: 0 };
    }
    const keys = ring((c, s) => {
      const arms = o.part === 'wrist' ? A(g(80, 90), g(85, 90), g(85 + 25 * s, 90 + 30 * c)) : o.part === 'shoulder' ? HANG : A(g(90 + 15 * s, 15 * c), g(90 + 15 * s, 15 * c + 4));
      return keysIn(p, [{ arms, hands: 'open', body: o.part === 'shoulder' ? { clavicle: unit([1, 0.3 * s, -0.3 * c]) } : {} }])[0];
    });
    return { p, keys, cycle: loop(4, 0.35), view: o.part === 'shoulder' || o.part === 'arm' ? 0 : 90 };
  },
  legSwing: (o = {}) => {
    const p = P.stand;
    const k = (el, pl) => ({ arms: o.side ? T_ARMS : HIPS_HANDS, hands: 'open', legs: { ...STAND, 'thigh.L': g(el, pl), 'shin.L': g(el, pl) } });
    const keys = bySide(keysIn(p, o.side ? [k(10, 180), k(45, 0)] : [k(25, -90), k(80, 90)]));
    return { p, keys, cycle: [[0, 0.5], [1, 0.5]], over: 'feet', view: o.side ? 0 : 90 };
  },
  /** On all fours, one hand behind the head: that elbow turns down toward the other arm, then up to the ceiling, the eyes following. */
  thoracic: () => {
    const p = P.fours;
    const head = { 'hand.L': skin('head', 0.5, 'back') };
    const keys = bySide(keysIn(p, [
      { hands: 'open', body: { ...ARMS4, 'upperarm.L': [-0.25, -0.9, 0.35], 'forearm.L': [0.4, 0.2, 0.9] }, hold: head, twist: -25 },
      { hands: 'open', body: { ...ARMS4, 'upperarm.L': [0.95, 0.3, 0.05], 'forearm.L': [-0.4, 0.45, 0.8] }, hold: head, twist: 45 },
    ]));
    return { p, keys, cycle: [[0, 0.6], [1, 1.5], [1, 0.6], [0, 1.5]], view: 0 };
  },
  /** Standing, knees soft, hands on the hips: the pelvis tips forward and back, then holds tucked under. */
  pelvicTilt: () => {
    const p = P.stand;
    const soft = L([0.08, -1, 0.12], [0.07, -1, -0.1]);
    const keys = keysIn(p, [
      { arms: HIPS_HANDS, hands: 'open', legs: soft, feet: NARROW, drop: 0.02, tilt: 9, tr: T(-5, -2, 4, 3) },
      { arms: HIPS_HANDS, hands: 'open', legs: soft, feet: NARROW, drop: 0.02, tilt: -12, tr: T(6, 3, 4, 3) },
    ]);
    return { p, keys: bySide(keys), cycle: [[0, 0.5], [1, 1.2], [0, 1.2], [1, 1.2], [1, 4], [0, 1.2]], over: 'feet', view: 90 };
  },
  /** Standing, hands on the hips: a long breath out, the belly drawn in and held. */
  vacuum: () => {
    const p = P.stand;
    const keys = keysIn(p, [{ arms: HIPS_HANDS, hands: 'open', feet: NARROW, drop: 0 }, { arms: HIPS_HANDS, hands: 'open', feet: NARROW, drop: 0, tr: T(2, 5, 6, 4) }]);
    return { p, keys: bySide(keys), cycle: [[0, 0.5], [1, 2.5], [1, 6], [0, 2]], over: 'feet', view: 90 };
  },
  /** Squatting low with the feet flat and the knees over the ankles, an exercise ball between the legs, the arms round it. */
  ballHug: () => {
    const p = P.stand;
    const legs = { 'thigh.L': [0.42, -0.2, 0.88], 'shin.L': [0.08, -0.9, -0.42], 'foot.L': 'level', 'thigh.R': [-0.42, -0.2, 0.88], 'shin.R': [-0.08, -0.9, -0.42], 'foot.R': 'level' };
    const keys = keysIn(p, [
      { tilt: 20, tr: T(25, 30, 20, 10), body: A([0.4, -0.6, 0.7], [-0.5, -0.35, 0.8], [-0.6, -0.2, 0.75]), hands: 'open', feet: { L: [0.2, 0.075, 0], R: [-0.2, 0.075, 0] }, drop: 0.5, legs },
      { tilt: 35, tr: T(40, 45, 30, 15), body: A([0.35, -0.55, 0.76], [-0.55, -0.3, 0.78], [-0.6, -0.2, 0.75]), hands: 'open', feet: { L: [0.2, 0.075, 0], R: [-0.2, 0.075, 0] }, drop: 0.5, legs },
    ]);
    return { p, keys: bySide(keys), cycle: HOLD, over: 'feet', props: [{ kind: 'swiss', under: 'chest' }], view: 30 };
  },
  /** Face down, arms out along the floor; one bent leg swung up across the back toward the other hand, then the other leg. */
  ironCross: () => {
    const arms = A([1, -0.08, 0.1], [1, -0.08, 0.1], [1, -0.1, 0.1]);
    const k0 = { tilt: 90, hands: 'open', bones: { ...PRONE_T, ...arms, ...PRONE } };
    const k1 = { tilt: 90, roll: -35, twist: 35, hands: 'open', bones: { ...PRONE_T, ...arms, ...PRONE, 'thigh.L': [-0.55, 0.45, -0.7], 'shin.L': [-0.75, -0.55, 0.35], 'foot.L': [-0.5, -0.3, 0.8] }, hold: { 'hand.L': flr('shoulder.L', 0.55, 0.05), 'hand.R': flr('shoulder.R', -0.55, 0.05) } }; // the hips turn, the chest and palms stay down
    bySide([k0, k1]);
    return { ground: 'front', keys: [k0, k1, mirrorKey(k1)], cycle: [[0, 0.4], [1, 0.8], [0, 0.8], [2, 0.8], [0, 0.8]], view: 0 };
  },
  /** Face up, arms out along the floor, legs long; one straight leg swung up across toward the other hand, then the other. */
  windmill: () => {
    const arms = A([1, -0.05, 0.05], [1, -0.05, 0.05], [1, -0.05, 0.1]);
    const k0 = lying({ ...arms });
    const k1 = lying({ ...arms, 'thigh.L': [-0.75, 0.25, 0.61], 'shin.L': [-0.75, 0.25, 0.61], 'foot.L': [-0.3, 0.9, 0.3] }, { roll: 45 });
    bySide([k0, k1]);
    return { ground: 'back', keys: [k0, k1, mirrorKey(k1)], cycle: [[0, 0.4], [1, 0.8], [0, 0.8], [2, 0.8], [0, 0.8]], view: 0 };
  },
  /** Face up, one straight leg swung across the body to the other side, foot off the floor, a band from the other hand round it. */
  legAcross: () => {
    const k0 = lying({ 'upperarm.R': [-0.2, 0.15, 0.97], 'forearm.R': [-0.15, 0.2, 0.97] }, { hands: 'fist' });
    const k1 = lying({ ...k0.bones, 'thigh.L': [-0.45, 0.4, 0.8], 'shin.L': [-0.45, 0.4, 0.8], 'foot.L': [-0.1, 0.95, 0.2], 'upperarm.R': [-0.35, 0.3, 0.89], 'forearm.R': [-0.3, 0.45, 0.84] }, { hands: 'fist', roll: 15 });
    bySide([k0, k1]);
    return { ground: 'back', keys: [k0, k1], cycle: HOLD, props: [{ kind: 'strap', foot: 'L', hands: 'R' }], view: 0 };
  },
};

// ---- the rules: pattern, equipment and name to an archetype ----
/** The archetype an exercise moves by: [archetype, options]. */
function choose(ex) {
  const n = ex.en;
  const has = (re) => re.test(n);
  const eq = ex.eq;
  const bar = !!BAR_LEN[eq];
  const at = has(/incline/i) ? 'incline' : has(/decline/i) ? 'decline' : null;
  const seated = has(/seated|sitting/i);
  switch (ex.p) {
    case 'push-h':
      if (has(/push-?up|pushups|body-up|drop push/i) || (has(/plyo/i) && !has(/press/i))) return ['pushUp', { h: has(/incline/i) ? 0.45 : has(/decline|feet on|exercise ball/i) ? -0.45 : 0, close: has(/close|diamond|off of a dumbbell/i), wide: has(/wide/i), air: has(/plyo|clap|depth/i) }];
      if (has(/pec deck/i)) return ['pecDeck', {}];
      if (has(/crossover|iron cross|high fly/i)) return ['crossover', { low: has(/low/i) }];
      if (has(/fly|flye|around the worlds/i)) return eq === 'Cable' && !at && !has(/flat bench/i) ? ['crossover', {}] : ['fly', { at: at ?? 'bench' }];
      if (has(/chest push|chest pass|heavy bag|return push|svend/i)) return ['throw', { chest: true }];
      if (has(/standing cable chest press|standing/i)) return ['press', { at: 'stand' }];
      if (has(/machine|leverage|plate-loaded|cable chest press/i)) return ['press', { at: at === 'incline' ? 'incline' : at === 'decline' ? 'decline' : 'seatBack' }];
      if (has(/floor press/i)) return ['press', { floor: true, bar: bar && !has(/one arm/i) }];
      if (has(/skull|tate/i)) return ['skull', { at: at ?? 'bench' }];
      return ['press', { at: at ?? 'bench', bar: bar && !has(/one arm|one-arm/i), close: has(/close|jm press|reverse triceps|guillotine/i), wide: has(/wide/i) }];
    case 'push-v':
      if (has(/handstand/i)) return ['handstand', {}];
      if (has(/bench dip/i)) return ['benchDip', {}];
      if (has(/dip/i) && !has(/jerk/i)) return ['dip', { chest: has(/chest/i) }]; // a jerk's dip is the bar's
      if (has(/landmine|jammer/i)) return ['landmine', {}];
      if (has(/throw/i)) return ['throw', { scoop: has(/scoop/i), supine: has(/supine/i) }];
      if (has(/clean and|clean &/i)) return ['olympic', { power: true }];
      if (has(/split jerk/i)) return ['dipDrive', { bar, split: true, catchLow: true }];
      if (has(/squat jerk/i)) return ['dipDrive', { bar, catchLow: true }];
      if (has(/jerk|push press|power jerk/i)) return ['dipDrive', { bar, catchLow: has(/jerk/i) && !has(/dip squat|balance/i) }];
      if (has(/arnold/i)) return ['ohPress', { at: seated ? 'seatBack' : 'stand', arnold: true }];
      if (has(/cuban/i)) return ['ohPress', { at: 'stand', arnold: true }];
      if (has(/bradford|rocky/i)) return ['ohPress', { at: 'stand', bar: true, neck: true }];
      if (has(/machine|cable|smith|lever/i) && seated) return ['ohPress', { at: 'seatBack', bar: eq === 'Smith' }];
      return ['ohPress', { at: seated ? 'seatBack' : 'stand', bar: bar && !has(/one-arm|one arm|single-arm/i), neck: has(/behind/i), neutral: has(/palm|kettlebell|log|bell/i) }];
    case 'pull-h':
      if (has(/face pull|rope rear delt row/i)) return ['facePull', {}];
      if (has(/pullover|pull over/i)) return ['pullover', { bent: has(/bent-arm/i) }];
      if (has(/reverse pec deck/i)) return ['reverseDeck', {}];
      if (has(/pull apart/i)) return ['reverseFly', { apart: true }];
      if (has(/fly|flye|reverse fly/i)) return ['reverseFly', { at: seated ? 'seatLean' : 'deep', cable: eq === 'Cable' }];
      if (has(/inverted|suspended|bodyweight mid/i)) return ['invertedRow', {}];
      if (has(/chest-supported|incline|lying|prone/i)) return ['padRow', { bar }];
      if (has(/seated|cable row|machine row|iso-lateral|high row|kneeling|elevated cable/i)) return ['seatedRow', { high: has(/high|kneeling|elevated/i), kneel: has(/kneeling/i), chestPad: has(/machine|lever|iso-lateral/i) }];
      if (has(/one-arm|one arm|single-arm|shotgun/i) && !bar) return ['oneArmRow', {}];
      if (has(/upright/i)) return ['uprightRow', { bar }];
      return ['row', { bar: bar || has(/t-bar|landmine|sled/i), wide: has(/rear delt|wide/i), under: has(/reverse-grip|underhand/i) }];
    case 'pull-v':
      if (has(/shrug/i)) return ['shrug', { behind: has(/behind/i) }];
      if (has(/upright/i)) return ['uprightRow', { bar: bar && !has(/one-arm|one arm/i) }];
      if (has(/straight-arm|straight arm/i)) return ['straightArm', {}];
      if (has(/pulldown|pull-down/i)) return ['pulldown', { width: has(/close|v-bar|underhand/i) ? 0.14 : has(/wide/i) ? 0.42 : 0.36, neck: has(/behind/i), one: has(/one arm|one-arm/i), kneel: has(/kneeling/i) }];
      if (has(/muscle up|muscle-up/i)) return ['pullUp', { muscle: true }];
      if (has(/london bridges|rope climb/i)) return ['pullUp', { width: 0.12 }];
      return ['pullUp', { width: has(/chin|v-bar|close|mixed|gironda|underhand/i) ? 0.2 : has(/wide/i) ? 0.42 : 0.36 }];
    case 'elbow-flexion':
      if (has(/incline/i) && !has(/prone|spider|over incline/i)) return ['curl', { at: 'incline' }];
      if (has(/preacher|machine|over incline|scott/i)) return ['curl', { at: 'preacher' }];
      if (has(/concentration/i)) return ['curl', { at: 'knee' }];
      if (has(/spider|prone/i)) return ['curl', { at: 'chestPad' }];
      if (has(/lying/i)) return ['curl', { at: 'floor' }];
      if (has(/overhead cable|high cable/i)) return ['curl', { overhead: true }];
      return ['curl', { drag: has(/drag/i), behind: has(/bayesian/i) }];
    case 'elbow-extension':
      if (has(/pushdown|push-down/i)) return ['pushdown', { one: has(/one-arm|one arm/i) }];
      if (has(/kickback/i)) return ['kickback', { seated }];
      if (has(/bent-over|bent over/i)) return ['kickback', { seated }];
      if (has(/machine/i)) return ['padExt', {}];
      if (has(/lying|skull|decline|incline barbell|incline triceps|bodyweight triceps|press to chin|tate/i)) return ['skull', { at: has(/decline/i) ? 'decline' : has(/incline/i) ? 'incline' : 'bench' }];
      if (has(/overhead|seated|standing|extension|towel|chain/i)) return ['overheadExt', { at: seated ? 'seatBack' : 'stand', cable: eq === 'Cable' && !has(/lying|incline/i), one: has(/one-arm|one arm/i) }];
      return ['skull', {}];
    case 'shoulder-raise':
      if (has(/rotation/i)) return ['rotation', { inward: has(/internal/i) }];
      if (has(/y-raise|prone y|incline shoulder raise|shoulder raise/i)) return ['raise', { dir: 'y' }];
      if (has(/rear|bent over|lying rear|reverse/i)) return ['reverseFly', { at: has(/lying/i) ? 'proneBench' : seated ? 'seatLean' : 'deep', cable: eq === 'Cable' }];
      if (has(/scaption/i)) return ['raise', { dir: 'scaption' }];
      if (has(/front|car drivers|plate raise|above head|over head|straight raises/i)) return ['raise', { dir: 'front', over: has(/above head|over head/i), at: seated ? 'seat' : has(/incline/i) ? 'incline' : 'stand' }];
      return ['raise', { dir: 'side', at: seated ? 'seat' : 'stand', partial: has(/partial/i) }];
    case 'squat':
      if (has(/leg press|lying machine|45 degree/i)) return ['legPress', {}];
      if (has(/pistol|one leg|single-leg|single leg/i)) return ['pistol', { box: has(/box/i) }];
      if (has(/sissy/i)) return ['sissy', {}];
      if (has(/thruster|wall ball/i)) return ['dipDrive', { bar, squat: true }];
      if (has(/get-up/i)) return ['lift', { overhead: true }];
      if (has(/overhead|snatch balance/i)) return ['squat', { arms: 'overhead' }];
      if (has(/front|zercher|clean grip|front chest/i)) return ['squat', { arms: has(/zercher/i) ? 'zercher' : 'front' }];
      if (has(/goblet|kettlebells|plie|dumbbell squat/i) || eq === 'Dumbbell' || eq === 'Kettlebell') return ['squat', { arms: 'goblet', wide: has(/plie|sumo/i), box: has(/bench/i) }];
      if (has(/bodyweight|chair|frankenstein|half squat|belt|band squat/i) || !bar) return ['squat', { arms: has(/chair|frankenstein/i) ? 'forward' : 'forward', deep: !has(/half/i), box: has(/chair/i) }];
      return ['squat', { arms: 'back', wide: has(/wide|sumo/i), box: has(/box|bench/i) }];
    case 'hinge':
      if (has(/hip thrust|hip raise/i)) return ['hipThrust', { bar: true }];
      if (has(/bridge|butt lift|hip lift|pelvic/i)) return ['hipThrust', { bridge: true, one: has(/single leg|one leg/i), bar: bar && !has(/physioball/i) }];
      if (has(/reverse hyper/i)) return ['backExt', { reverse: true }];
      if (has(/superman|lower back curl/i)) return ['backExt', { floor: true, superman: has(/superman/i) }];
      if (has(/back extension|hyperextension|lever back/i)) return ['backExt', { floor: has(/flat bench/i) }];
      if (has(/glute ham|natural glute/i)) return ['nordic', {}];
      if (has(/kickback|rear leg|leg lift/i)) return ['kickback_leg', { stand: has(/standing|cable/i), straight: has(/raise|lift/i) }];
      if (has(/pull-through|pull through/i)) return ['pullThrough', {}];
      if (has(/swing/i)) return ['swing', { high: has(/vertical|american/i) }];
      if (has(/windmill|bent press/i)) return ['windmill', {}];
      if (has(/good morning/i)) return ['goodMorning', { seated }];
      if (has(/high pull|clean pull|snatch pull|shrug/i)) return ['olympic', { pull: true, snatch: has(/snatch/i) }];
      if (has(/snatch/i) && !has(/deadlift/i)) return ['olympic', { snatch: true, hang: has(/hang/i), power: has(/power|muscle/i), split: has(/split/i) }];
      if (has(/clean/i) && !has(/deadlift/i)) return ['olympic', { hang: has(/hang|blocks/i), power: has(/power|hang|dumbbell|kettlebell/i), split: has(/split/i) }];
      if (has(/single-leg|one-legged|single leg/i)) return ['rdl', { one: true }];
      if (has(/romanian|stiff|rdl|wide stance stiff/i)) return ['rdl', { stiff: has(/stiff/i), legs: bar ? 'bar' : 'db' }];
      if (has(/sumo/i)) return ['deadlift', { sumo: true }];
      if (has(/stone|keg|sandbag/i)) return ['lift', {}];
      if (has(/prone stability/i)) return ['plank', { forearm: false }];
      return ['deadlift', { rack: has(/rack pull|from blocks|off pins/i), deficit: has(/deficit/i), hands: bar ? 'bar' : 'side' }];
    case 'lunge':
      if (has(/step-?up/i)) return ['stepUp', { knee: has(/knee raise/i) }];
      if (has(/bulgarian|elevated|suspended split/i)) return ['lunge', { back: true, bar }];
      if (has(/side split|side lunge|lateral/i)) return ['lunge', { side: true }];
      if (has(/get-up/i)) return ['lift', { overhead: true }];
      return ['lunge', { bar }];
    case 'knee-flexion':
      if (has(/nordic|hamstring slides|manual/i)) return has(/nordic/i) ? ['nordic', {}] : ['legCurl', {}];
      if (has(/ball|slides/i)) return ['legCurl', { at: 'ball' }];
      return ['legCurl', { at: seated ? 'seat' : has(/standing/i) ? 'stand' : 'proneBench' }];
    case 'knee-extension':
      return ['legExt', {}];
    case 'hip-abduction':
      return ['hipOpen', { clam: has(/clam/i), walk: has(/walk/i) }];
    case 'hip-adduction':
      return eq === 'Cable' || eq === 'Band' ? ['cableHip', {}] : ['hipOpen', { inward: true }];
    case 'ankle':
      if (has(/balance board/i)) return ['plank', { balance: true }];
      if (has(/leg press|calf press/i)) return ['legPress', { calf: true }];
      if (has(/seated/i)) return ['calf', { at: 'seat' }];
      return ['calf', { donkey: has(/donkey/i), one: has(/one-leg|single/i), bar }];
    case 'neck':
      return ['neck', { face: has(/face down/i) ? 'down' : has(/face up/i) ? 'up' : null }];
    case 'power-throw':
      return ['throw', { slam: has(/slam/i), chest: has(/chest/i), back: has(/backward/i), supine: has(/supine/i) }];
    case 'carry':
      if (has(/sled push|prowler|forward drag|rickshaw|wheel walk/i)) return ['carry', { push: true }];
      if (has(/backward drag|harness|sled overhead|bear crawl sled/i)) return ['carry', { drag: true }];
      if (has(/stone|keg|sandbag|tire|power stairs/i)) return ['lift', { tire: has(/tire/i) }];
      if (has(/rack delivery/i)) return ['olympic', { power: true, hang: true }];
      return ['carry', { one: has(/suitcase/i), overhead: has(/overhead/i), rack: has(/yoke/i) }];
    case 'rotation':
      if (has(/internal rotation|external rotation/i)) return ['rotation', { inward: has(/internal/i) }];
      if (has(/wood chop|lift|judo|sledgehammer|spell/i)) return ['twist', { chop: true, low: has(/lift|judo/i) && !has(/chop/i) }];
      if (has(/landmine|pirate|full twist/i)) return ['twist', { stand: true }];
      if (has(/pallof/i)) return ['pallof', { rotate: true }];
      if (has(/kneeling cable crunch/i)) return ['cableCrunch', {}];
      return ['twist', {}];
    case 'isometric-hold':
      if (has(/side plank|copenhagen/i)) return ['plank', { side: true }];
      if (has(/reverse plank/i)) return ['plank', { reverse: true }];
      if (has(/hollow/i)) return ['plank', { hollow: true }];
      if (has(/l-sit/i)) return ['plank', { lsit: true }];
      if (has(/wall sit/i)) return ['plank', { wall: true }];
      if (has(/dead hang/i)) return ['plank', { hangOnly: true }];
      if (has(/balance/i)) return ['plank', { balance: true }];
      if (has(/neck/i)) return ['neck', {}];
      if (has(/crucifix/i)) return ['raise', { dir: 'side' }];
      if (has(/squeeze/i)) return ['squeeze', {}];
      if (has(/wipers/i)) return ['legRaise', { knees: true }];
      if (has(/push-up/i)) return ['pushUp', {}];
      return ['plank', { forearm: !has(/chinese/i) }];
    case 'grip-wrist':
      if (has(/pinch|squeeze/i)) return ['squeeze', {}];
      if (has(/roller|rotations/i)) return ['wrist', { stand: true }];
      if (has(/pronation|supination/i)) return ['wrist', { turn: true }];
      if (has(/behind/i)) return ['wrist', { stand: true, behind: true }];
      if (has(/cable/i)) return ['wrist', { stand: true }];
      return ['wrist', { down: has(/palms-down|reverse/i) }];
    case 'jump':
      if (has(/rope|double under/i)) return ['jump', { rope: true }];
      if (has(/jacks|star/i)) return ['jacks', {}];
      if (has(/split|scissors/i)) return ['jump', { split: true }];
      if (has(/box|bench jump|depth/i)) return ['jump', { box: has(/box|bench/i) && !has(/depth/i) }];
      if (has(/long jump|broad|bound|leap|stride/i)) return ['jump', { broad: !has(/side|lateral/i), side: has(/side|lateral/i) }];
      if (has(/lateral|side|skater/i)) return ['jump', { side: true }];
      if (has(/tuck|knee/i)) return ['jump', { tuck: true }];
      if (has(/butt kick/i)) return ['run', { pace: 'kicks' }];
      return ['jump', {}];
    case 'locomotion':
      if (has(/bike|cycling/i)) return ['cycle', { recumbent: has(/recumbent/i) }];
      if (has(/rowing/i)) return ['rower', {}];
      if (has(/swim/i)) return ['swim', {}];
      if (has(/battle rope/i)) return ['ropes', {}];
      if (has(/burpee/i)) return ['burpee', {}];
      if (has(/mountain climber/i)) return ['crawl', { climber: true }];
      if (has(/inchworm/i)) return ['crawl', { inch: true }];
      if (has(/crawl|groiner|claw/i)) return ['crawl', { bear: true }];
      if (has(/boxing/i)) return ['boxing', {}];
      if (has(/swing/i)) return ['swing', {}];
      if (has(/stair|step mill|step-up|stepmill/i)) return ['run', { pace: 'step', lean: 10 }];
      if (has(/high knees|running in place|skipping|carioca|ladder|shuffle/i)) return ['run', { pace: 'knees' }];
      if (has(/walking|elliptical/i)) return ['run', { pace: 'walk', lean: has(/incline/i) ? 6 : 0 }];
      if (has(/sprint|acceleration|start technique|prowler/i)) return ['run', { pace: 'sprint', lean: 12 }];
      if (has(/jog/i)) return ['run', { pace: 'jog' }];
      if (has(/arm drill/i)) return ['run', { pace: 'jog' }];
      return ['run', { pace: 'run', lean: 4 }];
    case 'core':
      if (has(/hanging|knees-to-elbows|parallel bars|hanging pike/i)) return ['legRaise', { hang: true, knees: has(/knee|tuck/i) }];
      if (has(/rollout|wheel|fallout/i)) return ['rollout', { stand: has(/standing/i) }];
      if (has(/side bend/i)) return ['sideBend', { cable: eq === 'Cable' }];
      if (has(/pallof/i)) return ['pallof', {}];
      if (has(/cable crunch|machine|seated crunch|standing cable/i)) return ['cableCrunch', { stand: has(/standing/i), seat: has(/seated|machine/i) }];
      if (has(/bicycle|elbow to knee|cross-body/i)) return ['bicycle', {}];
      if (has(/dead bug/i)) return ['deadBug', {}];
      if (has(/flutter|scissor/i)) return ['legRaise', { flutter: true }];
      if (has(/v-up|jackknife|cocoons|tuck crunch|seated leg tuck|toe touchers/i)) return ['legRaise', { vup: true }];
      if (has(/reverse crunch|leg pull-in|pull-in|butt-ups|hip raise/i)) return ['legRaise', { reverse: true }];
      if (has(/leg raise|lower leg|bench leg/i)) return ['legRaise', { bench: has(/bench/i) }];
      if (has(/heel touch|figure 8|pass between/i)) return ['twist', {}];
      if (has(/sit-up|situp|sit up|janda|otis/i)) return ['crunch', { full: true, arms: has(/press|banded/i) ? 'chest' : 'chest', decline: has(/decline/i) }];
      return ['crunch', { arms: has(/hands-overhead|overhead/i) ? 'up' : has(/weighted/i) ? 'chest' : 'head', oblique: has(/oblique|cross/i), decline: has(/decline/i), ball: has(/ball/i), legsUp: has(/legs on|raised/i) }];
    case 'mobility':
      return stretchFor(ex);
    default:
      return ['squat', { arms: 'forward' }];
  }
}

/** Every stretch and mobility drill in the catalogue, by id: the template its own instructions describe (the names below are only the fallback for new rows). */
const STRETCH_BY_ID = {
  'chest-doorway-stretch': ['$doorway'],
  Behind_Head_Chest_Stretch: ['$elbowsBack', { seat: true }],
  Chair_Upper_Body_Stretch: ['$chairChest'],
  Chest_And_Front_Of_Shoulder_Stretch: ['$passThrough', { half: true }],
  Chest_Stretch_on_Stability_Ball: ['$ballChest'],
  Chin_To_Chest_Stretch: ['$neckTilt', { chin: true }],
  Dynamic_Chest_Stretch: ['$clap'],
  Round_The_World_Shoulder_Stretch: ['$passThrough'],
  Seated_Front_Deltoid: ['$armsBack', { seat: true }],
  Shoulder_Raise: ['$shrug'],
  stretching_above_head_chest_stretch: ['$elbowsBack', { top: true }],
  'kneeling-hip-flexor-stretch': ['$kneelingLunge'],
  'worlds-greatest-stretch': ['$worlds'],
  All_Fours_Quad_Stretch: ['$foursQuad'],
  Dancers_Stretch: ['$twistSeat'],
  Intermediate_Hip_Flexor_and_Quad_Stretch: ['$proneQuad', { strap: true }],
  Lying_Prone_Quadriceps: ['$proneQuad'],
  On_Your_Side_Quad_Stretch: ['$sideQuad'],
  Runners_Stretch: ['$runners'],
  Standing_Hip_Flexors: ['$standLunge'],
  'standing-calf-stretch-wall': ['$wallCalf'],
  Calf_Stretch_Elbows_Against_Wall: ['$wallCalf', { elbows: true }],
  Peroneals_Stretch: ['$seatedFold', { strap: 'L' }],
  Posterior_Tibialis_Stretch: ['$seatedFold', { strap: 'L' }],
  Standing_Gastrocnemius_Calf_Stretch: ['$heelStep'],
  Standing_Hamstring_and_Calf_Stretch: ['$standStrap'],
  Standing_Soleus_And_Achilles_Stretch: ['$soleus'],
  'seated-hamstring-stretch': ['$seatedFold'],
  Chair_Leg_Extended_Stretch: ['$chairLeg'],
  Seated_Calf_Stretch: ['$seatedFold', { bent: true }],
  Seated_Floor_Hamstring_Stretch: ['$seatedFold', { half: true }],
  Seated_Hamstring_and_Calf_Stretch: ['$seatedFold', { strap: 'L' }],
  'butterfly-stretch': ['$butterfly'],
  Adductor_Groin: ['$legsV'],
  Groin_and_Back_Stretch: ['$butterfly', { curl: true }],
  Intermediate_Groin_Stretch: ['$legOut'],
  Side_Lying_Groin_Stretch: ['$sideGroin'],
  'figure-4-stretch': ['$figure4'],
  'it-band-stretch': ['$crossLean'],
  Lying_Glute: ['$figure4', { lying: true }],
  Seated_Glute: ['$figure4', { seat: true }],
  'childs-pose': ['$child'],
  Chair_Lower_Back_Stretch: ['$sideReach', { seat: true }],
  Spinal_Stretch: ['$chairTwist'],
  Upper_Back_Stretch: ['$roundReach'],
  'lat-stretch-overhead': ['$sideReach', { both: true }],
  One_Arm_Against_Wall: ['$sideReach', { wall: true }],
  'Side-Lying_Floor_Stretch': ['$sideLie'],
  Standing_Lateral_Stretch: ['$sideReach', { head: true }],
  'wrist-forearm-stretch': ['$wristPull'],
  Kneeling_Forearm_Stretch: ['$kneelWrist'],
  Seated_Biceps: ['$armsBehind', { seat: true }],
  Standing_Biceps_Stretch: ['$armsBehind'],
  'standing-quad-stretch': ['$quad'],
  'On-Your-Back_Quad_Stretch': ['$quad', { back: true }],
  Standing_Elevated_Quad_Stretch: ['$quad', { bench: true }],
  'pigeon-pose': ['$pigeon'],
  'ninety-ninety-hip-stretch': ['$ninety'],
  IT_Band_and_Glute_Stretch: ['$legAcross'],
  'cat-cow-stretch': ['$catCow'],
  Cat_Stretch: ['$catCow', { cat: true }],
  Dynamic_Back_Stretch: ['$armSwing'],
  'cobra-stretch': ['$cobra'],
  Looking_At_Ceiling: ['$camel'],
  Pyramid: ['$ballDrape'],
  'standing-hamstring-stretch': ['$fold'],
  Hamstring_Stretch: ['$legUp', { strap: true }],
  'overhead-triceps-stretch': ['$overheadTri'],
  Tricep_Side_Stretch: ['$triSide'],
  Iron_Crosses_stretch: ['$ironCross'],
  Windmills: ['$windmill'],
  'Leg-Up_Hamstring_Stretch': ['$legUp', { bent: true }],
  Lying_Hamstring: ['$legUp'],
  Overhead_Stretch: ['$reachUp'],
  Seated_Overhead_Stretch: ['$sideReach', { floor: true }],
  'cross-body-shoulder-stretch': ['$crossBody'],
  'neck-stretch-lateral': ['$neckTilt'],
  // mobility drills
  'downward-dog': ['$dog'],
  'spinal-twist-seated': ['$twistSeat'],
  'thoracic-rotation-stretch': ['$thoracic'],
  'ankle-circles': ['$circles', { part: 'ankle' }],
  '90_90_Hamstring': ['$legUp', { ninety: true }],
  Arm_Circles: ['$circles', { part: 'arm' }],
  Elbow_Circles: ['$circles', { part: 'elbow' }],
  Elbows_Back: ['$elbowsBack', { low: true }],
  Front_Leg_Raises: ['$legSwing', {}],
  Hip_Circles_prone: ['$circles', { part: 'fours' }],
  Hug_A_Ball: ['$ballHug'],
  Hug_Knees_To_Chest: ['$kneeHug'],
  Knee_Across_The_Body: ['$supineTwist'],
  Knee_Circles: ['$circles', { part: 'knees' }],
  Lying_Bent_Leg_Groin: ['$butterfly', { lying: true }],
  Lying_Crossover: ['$supineTwist'],
  Middle_Back_Stretch: ['$chairTwist', { stand: true }],
  One_Half_Locust: ['$proneQuad', { lift: true }],
  One_Handed_Hang: ['plank', { hangOnly: true }],
  One_Knee_To_Chest: ['$kneeHug', { one: true }],
  Pelvic_Tilt_Into_Bridge: ['hipThrust', { bridge: true }],
  Shoulder_Circles: ['$circles', { part: 'shoulder' }],
  Side_Leg_Raises: ['$legSwing', { side: true }],
  Side_Wrist_Pull: ['$crossBody', { wrist: true }],
  Standing_Hip_Circles: ['$circles', { part: 'hipOpen' }],
  Standing_Pelvic_Tilt: ['$pelvicTilt'],
  Stomach_Vacuum: ['$vacuum'],
  The_Straddle: ['$straddle'],
  Torso_Rotation: ['$chairTwist', { stand: true, ball: true }],
  'Upper_Back-Leg_Grab': ['$seatedFold', { hug: true }],
  Wrist_Circles: ['$circles', { part: 'wrist' }],
};

/** Stretches and mobility drills by name, then by the muscle stretched. */
function stretchFor(ex) {
  const has = (re) => re.test(ex.en);
  const [kind, o = {}] = STRETCH_BY_ID[ex.id] ?? [];
  if (kind) return [kind, { ...o }];
  if (has(/foam roll/i)) return ['rollerOn', { part: has(/calf|tibialis|peroneal|foot/i) ? 'calves' : has(/quad/i) ? 'quads' : has(/it band|adductor|piriformis/i) ? 'side' : has(/hamstring/i) ? 'hamstrings' : 'back' }];
  if (has(/circles/i)) return ['$circles', { part: has(/arm/i) ? 'arm' : has(/elbow/i) ? 'elbow' : has(/wrist/i) ? 'wrist' : has(/hip|knee/i) ? 'hips' : 'shoulder' }];
  if (has(/leg raises|front leg|side leg|iron cross|windmill stretch/i)) return ['$legSwing', { side: has(/side|iron|windmill/i) }];
  if (has(/cat-cow|cat stretch|dynamic back/i)) return ['$catCow', {}];
  if (has(/child|chair lower back|upper back stretch|spinal stretch/i)) return ['$child', {}];
  if (has(/cobra|camel|overhead stretch|one half locust|prone exercise ball/i)) return has(/overhead stretch/i) ? ['$reachUp', {}] : ['$cobra', {}];
  if (has(/downward dog/i)) return ['$dog', {}];
  if (has(/world's greatest|hip flexor|runner|dancer|intermediate hip/i)) return ['$kneelingLunge', { reach: has(/world/i) }];
  if (has(/pigeon|90\/90|it band and glute/i)) return ['$pigeon', {}];
  if (has(/figure-4|knee across|lying glute|partner lying glute|lying crossover|piriformis/i)) return ['$figure4', {}];
  if (has(/knee to chest|knees to chest|hug a ball|hug knees|pelvic tilt into/i)) return ['$kneeHug', { one: has(/one knee/i) }];
  if (has(/butterfly|groin|lying bent leg/i)) return ['$butterfly', {}];
  if (has(/straddle/i)) return ['$straddle', {}];
  if (has(/spinal twist|torso rotation|thoracic|torso twist/i)) return has(/quadruped|thoracic/i) ? ['$thoracic', {}] : has(/seated/i) ? ['$twistSeat', {}] : ['twist', { stand: true }];
  if (has(/doorway|chest stretch|elbows back|behind head chest|above head chest|chest and front|dynamic chest|front deltoid|chair upper body|shoulder raise stretch|round the world/i)) return ['$doorway', { both: !has(/doorway/i) }];
  if (has(/cross-body|cross body|side wrist pull/i)) return ['$crossBody', {}];
  if (has(/tricep/i)) return ['$overheadTri', {}];
  if (has(/lat stretch|lateral stretch|side-lying floor|one handed hang|standing lateral|seated overhead/i)) return has(/one handed hang/i) ? ['plank', { hangOnly: true }] : ['$sideReach', { seat: has(/seated/i) }];
  if (has(/wrist|forearm|biceps stretch/i)) return ['$wristPull', {}];
  if (has(/neck|chin-to-chest/i)) return ['$neckTilt', { chin: has(/chin/i) }];
  if (has(/quad/i)) return has(/lying|on your|prone|all fours|side/i) ? ['$kneelingLunge', {}] : ['$quad', {}];
  if (has(/calf|soleus|achilles|gastrocnemius|peroneal|tibialis/i)) return has(/seated/i) ? ['$seatedFold', {}] : ['$wallCalf', {}];
  if (has(/hamstring|toe touch|leg-grab|chair leg/i)) return has(/seated|floor|chair/i) ? ['$seatedFold', {}] : has(/lying|leg-up|90\/90|partner/i) ? ['$legUp', {}] : ['$fold', {}];
  if (has(/stomach vacuum|pelvic tilt/i)) return ['$reachUp', {}];
  const by = { hamstrings: '$fold', quads: '$quad', glutes: '$figure4', adductors: '$butterfly', calves: '$wallCalf', abs: '$cobra', lats: '$sideReach', chest: '$doorway', triceps: '$overheadTri', front_delts: '$doorway', rear_delts: '$crossBody', traps: '$neckTilt', obliques: '$twistSeat', forearms: '$wristPull', biceps: '$wristPull', lower_back: '$kneeHug' };
  return [by[ex.pri[0]] ?? '$reachUp', {}];
}

const BG_EQ = { Barbell: 'щанга', Dumbbell: 'дъмбели', Cable: 'скрипец', Machine: 'машина', Kettlebell: 'пудовка', Band: 'ластик', Smith: 'Смит машина', 'Medicine Ball': 'медицинска топка', 'Foam Roller': 'фоумролер', 'Exercise Ball': 'фитнес топка', Sled: 'шейна', 'EZ Bar': 'EZ лост', Lever: 'лостова машина', Other: 'уред', Bodyweight: 'собствено тегло' };

/** Hands hanging along the arm's bones from the shoulders, as a bar grip in the trunk's frame [up, forward] (m at scale 1): fills the keys of a lift that holds a bar in some keys only. */
function armGrip(k) {
  const b = k.bones;
  const u = unit(b.chest ?? [0, 1, 0]);
  const f = [0, -u[2], u[1]];
  const a = b['upperarm.L'] ?? b.upperarm ?? [0, -1, 0];
  const c = b['forearm.L'] ?? b.forearm ?? a;
  const d = [0, 1, 2].map((i) => unit(a)[i] * 0.3 + unit(c)[i] * 0.28);
  const dot = (v, w) => v[0] * w[0] + v[1] * w[1] + v[2] * w[2];
  return [dot(d, u), dot(d, f)].map((x) => Math.round(x * 1000) / 1000);
}
const STANCE = { L: [0.17, 0.075, 0], R: [-0.17, 0.075, 0] };

/** What each hand holds (rig.js grasp): a bar (or a cable's bar, a pull-up bar), a dumbbell, a kettlebell, a handle, or one weight in both hands. */
function heldBy(props) {
  const h = {};
  for (const q of props) {
    if (q.kind === 'bar' || q.kind === 'rack') h.L = h.R = 'bar';
    else if (q.kind === 'bell' || q.kind === 'kb') {
      if (q.side === 'mid') h.L = h.R = 'mid';
      else h[q.side] = q.kind;
    } else if (q.kind === 'ball' || q.kind === 'landmine') h.L = h.R = q.kind === 'ball' ? 'ball' : 'mid';
    else if (q.kind === 'line') {
      if (q.from === 'mid') { h.L ??= 'bar'; h.R ??= 'bar'; } else if (q.from === 'L' || q.from === 'R') h[q.from] ??= 'handle';
    } else if (q.kind === 'strap') for (const s of q.hands === 'both' ? ['L', 'R'] : [q.hands]) h[s] = 'strap';
    else if (q.kind === 'bars' || q.kind === 'sled') h.L = h.R = 'handle';
  }
  return Object.keys(h).length ? h : undefined;
}
/**
 * How the hands hold: 'over' (pronated), 'under' (supinated), 'neutral' (palms
 * facing), 'mixed'. The name says so where it does; otherwise what the lift is
 * done with (NSCA): curls supinated, everything else on a bar pronated, a
 * dumbbell or handle neutral unless the lift turns it (presses and raises
 * pronated).
 */
function graspOf(ex, kind) {
  const n = `${ex.en} ${ex.id}`.toLowerCase().replace(/[_-]/g, ' ');
  if (/mixed grip|alternat\w* grip/.test(n)) return 'mixed';
  if (/hammer|neutral|parallel grip|rope|v bar|v handle|farmer|suitcase|trap bar|hex bar|football bar|swiss bar/.test(n)) return 'neutral';
  if (/reverse\b.*\bcurl|reverse wrist|zottman/.test(n)) return /zottman/.test(n) ? 'under' : 'over';
  if (/reverse grip|underhand|supinat|chin ?up|yates/.test(n)) return 'under';
  if (/overhand|pronat/.test(n)) return 'over';
  if (kind === 'curl') return 'under';
  if (kind === 'wrist') return 'under';
  if (['press', 'ohPress', 'raise', 'uprightRow', 'skull'].includes(kind)) return 'over';
  return undefined; // a bar over, a handle neutral (rig.js)
}
/** Lifts that press the weight up or away: the bar sits low in the palm over the forearm, the wrist bent back a little, never curled forward under it. */
const PRESSED = new Set(['press', 'ohPress', 'skull', 'pushdown']);

/** The move for one catalogue exercise: moves.js format plus props, muscles, equipment and which archetype it came from. */
export function drill(ex) {
  const [kind, o] = choose(ex);
  const stretch = kind.startsWith('$');
  const m = stretch ? STRETCH[kind.slice(1)](o) : T_[kind](ex, o);
  const p = m.p ?? {};
  const keys = m.keys;
  let cycle = m.cycle;
  let sides = m.sides ?? (m.one ? ['L'] : undefined);
  if (!cycle && keys.length === 2) {
    // The catalogue's tempo says which phase comes first: a template that starts the other way round is turned.
    let ecc = !!m.ecc;
    const start = ex.tempo?.start;
    if (start && !ex.iso && (start === 'ecc') !== ecc) { keys.reverse(); ecc = !ecc; }
    // One arm or leg, or the two in turn, as the catalogue has it (a template that chose a side stays as it is).
    const turn = ex.lat === 'alternating' || (ex.lat === 'unilateral' && ex.limbs?.mode === 'alt');
    if (m.limb && !m.one && !keys[0].grip && !ex.iso) {
      if (turn) {
        const a = alternate(keys, m.limb);
        keys.splice(0, 2, ...a.keys);
        cycle = a.cycle;
        sides = ['L', 'R'];
      } else if (ex.lat === 'unilateral') {
        oneSide(keys, m.limb);
        sides = ['L'];
      }
    }
    cycle ??= ex.iso ? HOLD : rep(ecc);
  }
  cycle ??= ex.iso ? HOLD : rep(!!m.ecc);
  // Every key names the same bones (a side's own where any key has one), and holds the bar, stands and drops alike.
  bySide(keys, SIDE_BONES.filter((n) => keys.some((k) => k.bones[`${n}.L`] || k.bones[`${n}.R`])));
  const names = new Set(keys.flatMap((k) => Object.keys(k.bones)));
  for (const k of keys) for (const n of names) k.bones[n] ??= keys.find((q) => q.bones[n] !== undefined).bones[n];
  if (keys.some((k) => k.grip)) for (const k of keys) k.grip ??= armGrip(k);
  if (keys.some((k) => k.feet)) for (const k of keys) k.feet ??= STANCE;
  if (keys.some((k) => k.drop !== undefined)) for (const k of keys) k.drop ??= 0;
  const props = [...(p.props ?? []), ...(m.props ?? [])];
  // A bar between the hands, a weight in each (or the one) hand; nothing extra where the template drew the gear.
  if (!props.some((q) => ['bar', 'bell', 'kb', 'ball'].includes(q.kind))) props.push(...held(ex, { mid: m.mid, sides, bar: m.bar }));
  const cable = ex.eq === 'Cable' || ex.eq === 'Band';
  if (!cable) for (let i = props.length - 1; i >= 0; i--) if (props[i].kind === 'line' || props[i].kind === 'stack') props.splice(i, 1);
  if (cable && !props.some((q) => q.kind === 'line')) props.push(ex.eq === 'Band' ? line([0, 0.02, 0.08], 'mid', true) : line([0, 0.12, 0.9]));
  if (ex.eq === 'Cable') for (const q of props.filter((q) => q.kind === 'line' && !props.some((s) => s.kind === 'stack' && s.to === q.to))) props.push({ kind: 'stack', to: q.to }); // every cable runs from a weight stack
  const bar = props.some((q) => q.kind === 'bar');
  const bells = props.some((q) => q.kind === 'bell' || q.kind === 'kb');
  const holds = heldBy(props);
  return {
    id: ex.id, name: ex.bg, en: ex.en, kind: stretch ? kind.slice(1) : kind,
    view: props.some((q) => q.kind === 'stack' && q.to[2] > 0.3) ? 90 : m.view ?? 90, // a weight stack in front would hide the body
    ground: m.ground ?? p.ground ?? 'feet',
    over: m.over, load: m.load ?? (bar ? 0.5 : bells ? 0.2 : 0),
    width: m.width ?? 0.27, shelf: m.shelf, floor: m.floor, rests: m.rests, fix: m.fix ?? p.fix, up: m.up ?? p.up,
    held: holds, grasp: holds && (m.grasp ?? graspOf(ex, kind)), stack: !!holds && PRESSED.has(kind),
    behind: !!holds && /behind the back/.test(`${ex.en} ${ex.id}`.toLowerCase().replace(/[_-]/g, ' ')),
    props, keys, cycle,
    cues: ex.cues, eq: BG_EQ[ex.eq] ?? '', muscles: { main: ex.pri, help: ex.sec.filter((x) => !ex.pri.includes(x)) },
  };
}
