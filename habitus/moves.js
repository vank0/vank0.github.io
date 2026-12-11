// Ten basic gym exercises, each a loop through two or three key poses with the
// tempo a coach would ask for. Poses are rig.perform() input: bone directions in
// body space (+x the body's left, +y up, +z forward; a bare name is both sides,
// the right mirrored), the pelvis tilt, and where the hands hold the bar.
// Technique: NSCA's Essentials of Strength Training and Conditioning (4th ed.).

const RAD = Math.PI / 180;
/** Straight up, pitched forward by d degrees (back for negative). */
const up = (d) => [0, Math.cos(d * RAD), Math.sin(d * RAD)];
/** Direction v turned forward about the body's left-right axis by d degrees: a limb carried along with a leaning trunk. */
const lean = ([x, y, z], d) => [x, y * Math.cos(d * RAD) - z * Math.sin(d * RAD), y * Math.sin(d * RAD) + z * Math.cos(d * RAD)];
const trunk = (spine, chest, neck, head) => ({ spine: up(spine), chest: up(chest), neck: up(neck), head: up(head) });
const STAND = { thigh: [0.08, -1, 0], shin: [0.07, -1, 0], foot: 'level' };
const TOES_OUT = 20; // flat, turned out 20°

// Squat: high bar on the upper back, hands just outside the shoulders, elbows down.
const SQ_ARMS = { upperarm: [0.62, -0.65, -0.42], forearm: [-0.3, 1, 0.15], hand: [-0.2, 1, 0.1] };
const tilted = (arms, d) => Object.fromEntries(Object.entries(arms).map(([k, v]) => [k, lean(v, d)]));
// Push-up: the body a straight line at angle a off the floor, pivoting on the toes.
const plank = (a) => {
  const u = up(90 - a);
  const f = [0, -u[2], u[1]]; // the feet stand on their toes, square to the shins
  return { spine: u, chest: u, neck: u, head: u, thigh: [0.04, -u[1], -u[2]], shin: [0.02, -u[1], -u[2]], foot: f };
};

export const MOVES = [
  {
    id: 'squat', name: 'Клек с щанга', view: 90, gear: 'bar', ground: 'feet', over: 'bar', load: 1, width: 0.44, shelf: true,
    cues: [
      'Щангата лежи на трапеца, не на врата; хватът е по-широк от раменете, лактите сочат надолу.',
      'Стъпалата на ширината на раменете, пръстите леко навън; коленете вървят над пръстите.',
      'Тазът слиза назад и надолу, докато бедрата минат успоредно на пода; гърбът остава прав, петите на земята.',
      'Щангата се движи отвесно над средата на стъпалото.',
    ],
    keys: [
      { tilt: 8, hands: 'fist', grip: [0.06, -0.07], bones: { ...trunk(12, 10, 12, 6), thigh: [0.1, -1, 0.02], shin: [0.08, -1, 0], foot: TOES_OUT, ...SQ_ARMS } },
      { tilt: 15, hands: 'fist', grip: [0.06, -0.07], bones: { ...trunk(36, 40, 32, 26), thigh: [0.34, 0.04, 0.94], shin: [-0.2, -1, -0.54], foot: TOES_OUT, ...tilted(SQ_ARMS, 40) } },
    ],
    cycle: [[0, 0.8], [1, 2], [1, 0.3], [0, 1.2]],
  },
  {
    id: 'deadlift', name: 'Мъртва тяга', view: 90, gear: 'bar', ground: 'feet', over: 'bar', load: 1.25, rests: true,
    cues: [
      'Щангата е над средата на стъпалото и опира пищялите; хватът е точно извън коленете.',
      'Гърбът е прав, раменете малко пред щангата, ръцете изпънати.',
      'Избутай пода с краката: щангата се плъзга по пищялите и бедрата, тазът и раменете се вдигат заедно.',
      'Горе застани изправен, без да се извиваш назад; надолу първо тазът назад, после коленете.',
    ],
    keys: [
      { tilt: 62, hands: 'fist', bones: { ...trunk(65, 66, 62, 55), thigh: [0.12, -0.2, 0.97], shin: [-0.03, -1, -0.18], foot: 'level', upperarm: [0.04, -1, 0], forearm: [0.02, -1, 0], hand: [0.02, -1, 0] } },
      { tilt: 45, hands: 'fist', bones: { ...trunk(47, 48, 45, 38), thigh: [0.1, -0.82, 0.58], shin: [0, -1, -0.02], foot: 'level', upperarm: [0.04, -1, 0], forearm: [0.02, -1, 0], hand: [0.02, -1, 0] } },
      { tilt: 0, hands: 'fist', bones: { ...trunk(0, -2, 5, 3), thigh: [0.07, -1, 0], shin: [0.06, -1, 0], foot: 'level', upperarm: [0.05, -1, 0.08], forearm: [0.02, -1, 0.12], hand: [0.02, -1, 0.1] } },
    ],
    cycle: [[0, 0.7], [1, 0.7], [2, 0.6], [2, 0.6], [1, 0.8], [0, 0.7]],
  },
  {
    id: 'bench', name: 'Лежанка', view: 90, gear: 'bench', ground: 'back', width: 0.4,
    cues: [
      'Лопатките са събрани и свалени, стъпалата здраво на пода, кръстът с лек естествен свод.',
      'Хватът е малко по-широк от раменете; китките са изправени над лактите.',
      'Спускай до долната част на гърдите, лактите на около 45–70° от тялото.',
      'Избутай нагоре и леко назад, докато щангата застане над раменете.',
    ],
    keys: [
      { tilt: -90, hands: 'fist', grip: [0, 0.8], bones: { spine: [0, 0.12, -1], chest: [0, -0.06, -1], neck: [0, 0.05, -1], head: [0, 0.1, -1], thigh: [0.25, -0.07, 0.97], shin: [0.02, -1, -0.15], foot: 'level', upperarm: [0.35, 1, 0], forearm: [0.2, 1, 0], hand: [0.1, 1, 0] } },
      { tilt: -90, hands: 'fist', grip: [-0.12, 0.15], bones: { spine: [0, 0.12, -1], chest: [0, -0.06, -1], neck: [0, 0.05, -1], head: [0, 0.1, -1], thigh: [0.25, -0.07, 0.97], shin: [0.02, -1, -0.15], foot: 'level', upperarm: [0.8, -0.3, 0.45], forearm: [0, 1, 0.05], hand: [0, 1, 0.05] } },
    ],
    cycle: [[0, 0.6], [1, 2], [1, 0.4], [0, 1.2]],
  },
  {
    id: 'press', name: 'Раменна преса', view: 90, gear: 'bar', ground: 'feet', over: 'bar', load: 0.5, width: 0.27,
    cues: [
      'Щангата лежи на предната част на раменете, лактите са малко пред нея.',
      'Седалището и коремът са стегнати: тялото е колона, без извиване назад.',
      'Бутай отвесно нагоре: главата се отмества назад, после минава под щангата.',
      'Горе ръцете са изпънати, щангата е над средата на стъпалото.',
    ],
    keys: [
      { tilt: 0, hands: 'fist', grip: [0.03, 0.1], bones: { ...trunk(0, -2, 4, 2), ...STAND, upperarm: [0.25, -0.9, 0.35], forearm: [0, 1, 0.05], hand: [0, 1, 0] } },
      { tilt: 0, hands: 'fist', grip: [0.3, 0.1], bones: { ...trunk(-2, -4, -10, -8), ...STAND, upperarm: [0.7, 0.05, 0.6], forearm: [-0.1, 1, 0], hand: [0, 1, 0] } },
      { tilt: 0, hands: 'fist', grip: [0.8, 0], bones: { ...trunk(0, -1, 6, 4), ...STAND, upperarm: [0.2, 1, 0], forearm: [0.08, 1, 0], hand: [0.04, 1, 0] } },
    ],
    cycle: [[0, 0.7], [1, 0.6], [2, 0.6], [2, 0.5], [1, 0.9], [0, 0.8]],
  },
  {
    id: 'row', name: 'Гребане с щанга', view: 90, gear: 'bar', ground: 'feet', over: 'bar', load: 0.6, width: 0.26,
    cues: [
      'Наведи се от таза до около 45°, коленете леко сгънати, гърбът прав.',
      'Ръцете висят изпънати под раменете, хватът е на ширината на раменете.',
      'Дърпай щангата към долните ребра, лактите назад покрай тялото.',
      'Тялото не се люлее: ъгълът на гърба остава същият.',
    ],
    keys: [
      { tilt: 45, hands: 'fist', grip: [-0.5, 0.56], bones: { ...trunk(48, 48, 45, 38), thigh: [0.1, -1, 0.8], shin: [-0.02, -1, -0.05], foot: 'level', upperarm: [0.05, -1, 0], forearm: [0.03, -1, 0], hand: [0.02, -1, 0] } },
      { tilt: 45, hands: 'fist', grip: [-0.27, 0.16], bones: { ...trunk(48, 48, 45, 38), thigh: [0.1, -1, 0.8], shin: [-0.02, -1, -0.05], foot: 'level', upperarm: [0.3, 0.1, -0.95], forearm: [0, -1, 0.1], hand: [0, -1, 0.1] } },
    ],
    cycle: [[0, 0.6], [1, 0.9], [1, 0.4], [0, 1.3]],
  },
  {
    id: 'pullup', name: 'Набиране', view: 0, gear: 'pullup', ground: 'hang', width: 0.36,
    cues: [
      'Хватът е малко по-широк от раменете; започни от пълно провисване.',
      'Първо свали раменете надолу, после дърпай лактите към тялото.',
      'Брадичката минава над лоста, без люлеене и ритане.',
      'Спускай се бавно до изпънати ръце.',
    ],
    keys: [
      { tilt: 0, hands: 'fist', grip: [0.8, 0.02], bones: { ...trunk(-2, -3, 2, 0), thigh: [0.05, -1, 0.12], shin: [0.04, -1, 0.05], foot: [0, -0.6, 0.8], upperarm: [0.3, 1, 0.05], forearm: [0.1, 1, 0], hand: [0.05, 1, 0] } },
      { tilt: 0, hands: 'fist', grip: [0.24, 0.13], bones: { ...trunk(-4, -6, -6, -10), thigh: [0.05, -1, 0.15], shin: [0.04, -1, 0.06], foot: [0, -0.6, 0.8], upperarm: [0.6, -0.7, 0.35], forearm: [-0.2, 1, 0.1], hand: [0, 1, 0] } },
    ],
    cycle: [[0, 0.7], [1, 1], [1, 0.4], [0, 1.5]],
  },
  {
    id: 'pushup', name: 'Лицеви опори', view: 90, ground: 'hands', floor: [0.24, 1.38],
    cues: [
      'Дланите са под раменете, малко по-широко; тялото е права линия от главата до петите.',
      'Коремът и седалището са стегнати: тазът нито провисва, нито стърчи.',
      'Слизай, докато гърдите почти докоснат пода, лактите на около 45° от тялото.',
      'Избутай се до изпънати ръце.',
    ],
    keys: [
      { tilt: 77, hands: 'open', bones: { ...plank(13), upperarm: [0.06, -1, 0], forearm: [0.02, -1, 0], hand: [0, -0.15, 1] } },
      { tilt: 89, hands: 'open', bones: { ...plank(1), upperarm: [0.64, 0.43, -0.64], forearm: [-0.15, -0.8, 0.55], hand: [0, -0.15, 1] } },
    ],
    cycle: [[0, 0.6], [1, 1.5], [1, 0.3], [0, 1]],
  },
  {
    id: 'lunge', name: 'Напади', view: 90, gear: 'dumbbells', ground: 'feet', over: 'feet', load: 0.3,
    cues: [
      'Голяма крачка: в долната точка двете колена са сгънати на около 90°.',
      'Предното коляно стои над глезена и не бяга навътре; задното слиза почти до пода.',
      'Тялото е изправено, тежестта е на предния крак.',
      'Избутай се нагоре през петата на предния крак.',
    ],
    keys: [
      { tilt: 3, drop: 0.17, feet: { L: [0.1, 0.08, 0.42], R: [-0.1, 0.12, -0.47] }, hands: 'fist', bones: { ...trunk(5, 3, 5, 3), 'thigh.L': [0.07, -1, 0.6], 'shin.L': [0.05, -1, 0.55], 'foot.L': 'level', 'thigh.R': [-0.06, -1, -0.38], 'shin.R': [-0.05, -1, -0.9], 'foot.R': [0, -0.7, 0.7], upperarm: [0.12, -1, 0], forearm: [0.08, -1, 0.02], hand: [0.06, -1, 0.02] } },
      { tilt: 3, drop: 0.4, feet: { L: [0.1, 0.08, 0.42], R: [-0.1, 0.18, -0.47] }, hands: 'fist', bones: { ...trunk(5, 3, 5, 3), 'thigh.L': [0.08, 0.02, 1], 'shin.L': [0.02, -1, -0.08], 'foot.L': 'level', 'thigh.R': [-0.06, -1, -0.12], 'shin.R': [-0.02, 0.15, -1], 'foot.R': [0, -0.95, 0.3], upperarm: [0.12, -1, 0], forearm: [0.08, -1, 0.02], hand: [0.06, -1, 0.02] } },
    ],
    cycle: [[0, 0.6], [1, 1.6], [1, 0.3], [0, 1.2]],
  },
  {
    id: 'curl', name: 'Сгъване за бицепс', view: 90, gear: 'dumbbells', ground: 'feet', load: 0.2,
    cues: [
      'Лактите са до тялото и не мърдат.',
      'Сгъвай само в лакътя, без да люлееш тялото.',
      'Спускай бавно, до почти изпънати ръце.',
      'Тук с хват „чук“: моделът не завърта предмишницата.',
    ],
    keys: [
      { tilt: 0, hands: 'fist', bones: { ...trunk(0, 0, 4, 3), ...STAND, upperarm: [0.1, -1, 0.04], forearm: [0.07, -1, 0.06], hand: [0.05, -1, 0.06] } },
      { tilt: 0, hands: 'fist', bones: { ...trunk(0, 0, 4, 3), ...STAND, upperarm: [0.1, -1, 0.04], forearm: [0.02, 0.75, 0.66], hand: [0, 0.75, 0.66] } },
    ],
    cycle: [[0, 0.5], [1, 1], [1, 0.3], [0, 2]],
  },
  {
    id: 'raise', name: 'Странично повдигане', view: 0, gear: 'dumbbells', ground: 'feet', load: 0.12,
    cues: [
      'Леко наведен напред, лактите малко сгънати и неподвижни.',
      'Вдигай встрани до височината на раменете, малко пред тялото.',
      'Раменете не се качват към ушите.',
      'Спускай бавно.',
    ],
    keys: [
      { tilt: 5, hands: 'fist', bones: { ...trunk(8, 8, 8, 5), thigh: [0.08, -1, 0.06], shin: [0.07, -1, -0.03], foot: 'level', upperarm: [0.25, -1, 0.12], forearm: [0.25, -1, 0.25], hand: [0.2, -1, 0.2] } },
      { tilt: 5, hands: 'fist', bones: { ...trunk(8, 8, 8, 5), thigh: [0.08, -1, 0.06], shin: [0.07, -1, -0.03], foot: 'level', upperarm: [0.94, 0, 0.34], forearm: [0.88, -0.05, 0.48], hand: [0.85, -0.1, 0.5] } },
    ],
    cycle: [[0, 0.5], [1, 1], [1, 0.2], [0, 1.8]],
  },
];

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => {
  const n = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / n, v[1] / n, v[2] / n];
};
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
function slerp(a, b, f) {
  const w = angle(a, b);
  if (w < 1e-5) return a;
  const s = Math.sin(w);
  const p = Math.sin((1 - f) * w) / s;
  const q = Math.sin(f * w) / s;
  return [a[0] * p + b[0] * q, a[1] * p + b[1] * q, a[2] * p + b[2] * q];
}
/**
 * From direction a to b along the arc a joint takes: the shorter one, at an even
 * pace; ends nearly opposite (over 150°) go round through the front, as an arm
 * swings past the body from behind it to overhead. (A straight blend of nearly
 * opposite directions passes near zero and flips at once: the limb jumps.)
 */
function turnDir(a, b, f) {
  if (dot(a, b) > -0.87) return slerp(a, b, f);
  let p = [0, 0, 1];
  if (Math.abs(dot(p, a)) > 0.95) p = [0, -1, 0]; // already pointing forward or back: round through down
  const d = dot(p, a);
  const m = unit([p[0] - d * a[0], p[1] - d * a[1], p[2] - d * a[2]]);
  const w1 = angle(a, m);
  const w2 = angle(m, b);
  const s = f * (w1 + w2);
  return s < w1 ? slerp(a, m, s / w1) : slerp(m, b, (s - w1) / w2);
}
// ponytail: a flat foot's heel-to-toe line at rest, the same on MakeHuman bodies of 165–195 cm (rig.tail of foot);
// a flat foot (a turn-out in degrees, 'level' = 0) blends with a pointed one through it.
const FOOT_FLAT = [0, -0.29, 0.957];
const footDir = (d) => [Math.sin(d * RAD) * FOOT_FLAT[2], FOOT_FLAT[1], Math.cos(d * RAD) * FOOT_FLAT[2]];
const mixDir = (a, b, f) => {
  if (a === 'level' && b === 'level') return a;
  const fa = a === 'level' ? 0 : a;
  const fb = b === 'level' ? 0 : b;
  if (typeof fa === 'number' && typeof fb === 'number') return fa + (fb - fa) * f; // a flat foot's turn-out, degrees
  if (typeof fa === 'number' && f <= 0) return a;
  if (typeof fb === 'number' && f >= 1) return b;
  return turnDir(unit(typeof fa === 'number' ? footDir(fa) : fa), unit(typeof fb === 'number' ? footDir(fb) : fb), f);
};
/** Speeding up and slowing down as a practised movement does (minimum jerk, Flash and Hogan 1985). */
const jerk = (u) => u * u * u * (10 - 15 * u + 6 * u * u);
const mix = (a = 0, b = a, f) => a + (b - a) * f;
const mixAll = (a, b, f) => a && b && a.map((x, i) => x + (b[i] - x) * f);
/** Each held hand or foot's targets in both keys, weighted by how far from one to the other the moment is. */
function holdAt(A, B, f) {
  if (!A && !B) return undefined;
  const out = {};
  for (const [h, w] of [[A, 1 - f], [B, f]]) for (const [end, t] of Object.entries(h ?? {})) (out[end] ??= []).push([t, w]);
  return out;
}
/** The pose t seconds into move m, looping. Keys may also carry roll (the pelvis turned onto its side), twist (the trunk turned over the pelvis), air (m off the floor), move ([sideways, forward] m) and hold (hands and feet on the body or the floor: rig.js holdTarget), degrees and metres at this body's scale. */
export function moveAt(m, t) {
  const total = m.cycle.reduce((s, [, d]) => s + d, 0);
  let u = ((t % total) + total) % total;
  let k = 0;
  while (u > m.cycle[k][1] && k < m.cycle.length - 1) u -= m.cycle[k++][1];
  const A = m.keys[m.cycle[(k + m.cycle.length - 1) % m.cycle.length][0]];
  const B = m.keys[m.cycle[k][0]];
  const f = jerk(Math.min(1, u / m.cycle[k][1]));
  return {
    tilt: mix(A.tilt, B.tilt, f),
    roll: mix(A.roll, B.roll, f),
    twist: mix(A.twist, B.twist, f),
    air: mix(A.air, B.air, f),
    move: (A.move || B.move) && mixAll(A.move ?? [0, 0], B.move ?? [0, 0], f),
    hands: f < 0.5 ? A.hands : B.hands,
    plant: A.plant ?? B.plant, // the foot a body on its hands rests on while the other moves (rig.js onFloor)
    palms: A.palms ?? B.palms, // 'down': free hands flat on what they press on (rig.js palmDown)
    grip: mixAll(A.grip, B.grip, f),
    plumb: (A.plumb || B.plumb) && mix(A.plumb ?? 0, B.plumb ?? 0, f), // how far a bar's grip stands straight over the shoulders instead of out from the chest (rig.js hold)
    hold: holdAt(A.hold, B.hold, f),
    width: m.width,
    shelf: m.shelf, // a bar lying on the upper back (rig.js hold)
    floor: m.floor,
    feet: A.feet && B.feet && { L: mixAll(A.feet.L, B.feet.L, f), R: mixAll(A.feet.R, B.feet.R, f) },
    drop: A.drop === undefined ? undefined : mix(A.drop, B.drop, f),
    ground: m.ground,
    over: m.over,
    load: m.load,
    held: m.held, // what each hand holds ({ L: 'bar' | 'bell' | 'kb' | 'handle' | 'mid' | 'ball' | 'strap' }), how (grasp) and whether a bar is pressed (stack): rig.js grasp
    grasp: m.grasp,
    stack: m.stack,
    behind: m.behind, // a bar held behind the body (rig.js clearGear)
    bones: Object.fromEntries(Object.keys(A.bones).map((n) => [n, mixDir(A.bones[n], B.bones[n] ?? A.bones[n], f)])),
  };
}
