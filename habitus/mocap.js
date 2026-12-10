// Webcam motion capture. MediaPipe's pose and gesture models run in the
// browser (WebAssembly, on the GPU when it can); the video never leaves the
// device. Landmarks come in metres on camera axes. They are smoothed
// (one-euro filter), mirrored like a mirror image (your right hand moves the
// body's left, the one on your right on screen), and turned into bone
// directions for rig.track().
const VER = '1.3.0';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODELS = 'https://storage.googleapis.com/mediapipe-models';

let tasks = null;
let stream = null;
let video = null;
let run = 0; // each start() its own run: a stop, or a newer start, ends an older one mid-way

/** Camera into the video element; every new frame calls onFrame(track or null when nobody is in view, time). */
export async function start(el, onFrame, onStatus) {
  const me = ++run;
  video = el;
  onStatus('Пускам камерата…');
  const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
  if (me !== run) return s.getTracks().forEach((t) => t.stop());
  stream = s;
  video.srcObject = s;
  await video.play();
  if (!tasks) {
    onStatus('Зареждам разпознаването…');
    tasks = await load();
  }
  if (me !== run) return;
  onStatus('');
  let shown = -1;
  const tick = () => {
    if (me !== run) return;
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(tick); // first, so one bad frame cannot end the loop
    else requestAnimationFrame(tick);
    if (video.readyState < 2 || video.currentTime === shown) return;
    shown = video.currentTime;
    const t = performance.now();
    onFrame(read(tasks.pose.detectForVideo(video, t), tasks.hands.recognizeForVideo(video, t), t), t);
  };
  tick();
}
export function stop() {
  run++;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  if (video) video.srcObject = null;
  reset();
}
async function load() {
  const mp = await import(`${CDN}/vision_bundle.mjs`);
  const files = await mp.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
  const make = (delegate) => Promise.all([
    mp.PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: `${MODELS}/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task`, delegate }, runningMode: 'VIDEO', numPoses: 1 }),
    mp.GestureRecognizer.createFromOptions(files, { baseOptions: { modelAssetPath: `${MODELS}/gesture_recognizer/gesture_recognizer/float16/latest/gesture_recognizer.task`, delegate }, runningMode: 'VIDEO', numHands: 2 }),
  ]);
  const [pose, hands] = await make('GPU').catch(() => make('CPU'));
  return { pose, hands };
}

// MediaPipe pose landmarks by side: shoulder, elbow, wrist, index and little
// knuckles, hip, knee, ankle, heel, toe, ear, eye.
const LM = {
  L: { sh: 11, el: 13, wr: 15, ix: 19, pk: 17, hip: 23, kn: 25, an: 27, heel: 29, toe: 31, ear: 7, eye: 2 },
  R: { sh: 12, el: 14, wr: 16, ix: 20, pk: 18, hip: 24, kn: 26, an: 28, heel: 30, toe: 32, ear: 8, eye: 5 },
};
const NOSE = 0;
/** Hand landmarks per finger, base to tip (0 is the wrist). */
const DIGITS = { thumb: [1, 2, 3, 4], index: [5, 6, 7, 8], middle: [9, 10, 11, 12], ring: [13, 14, 15, 16], pinky: [17, 18, 19, 20] };
const GESTURES = { Closed_Fist: 'юмрук', Open_Palm: 'отворена длан', Pointing_Up: 'сочи нагоре', Thumb_Down: 'палец надолу', Thumb_Up: 'палец нагоре', Victory: 'победа', ILoveYou: 'обичам те' };
const HOLD = 500; // ms a limb keeps its last direction after it leaves the view

const DEG = 180 / Math.PI;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (Math.hypot(...a) * Math.hypot(...b) || 1))));
const clamp01 = (x) => Math.max(0, Math.min(1, x));
/** Mirror image in body axes (+x the body's left, +y up, +z toward you): MediaPipe has x right, y down, z away. */
const body = (l) => [-l.x, -l.y, -l.z];

/** One-euro filter (Casiez et al. 2012): steady when still, little lag when moving. */
function euro(min = 1.2, beta = 1.5) {
  let x = null;
  let dx = 0;
  let t0 = 0;
  const a = (cut, dt) => 1 / (1 + 1 / (2 * Math.PI * cut * dt));
  return (v, t) => {
    if (x === null) { x = v; t0 = t; return v; }
    const dt = Math.max(1e-3, (t - t0) / 1000);
    t0 = t;
    dx += a(1, dt) * ((v - x) / dt - dx);
    x += a(min + beta * Math.abs(dx), dt) * (v - x);
    return x;
  };
}
let filters = new Map();
let held = {};
const smooth = (key, v, t) => {
  let f = filters.get(key);
  if (!f) filters.set(key, (f = [euro(), euro(), euro()]));
  return v.map((x, k) => f[k](x, t));
};
export function reset() {
  filters = new Map();
  held = {};
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a, k = 1) => { const l = Math.hypot(...a) / k || 1; return a.map((x) => x / l); };
/**
 * Finger joints of one hand (body side s): per finger the knuckle's flexion
 * toward the palm and the middle joint's bend, in degrees; the thumb as how
 * folded it is, 0 to 1.
 */
function fingers(H, s) {
  const d = unit(sub(H[9], H[0])); // along the palm, wrist to middle knuckle
  const n = unit(cross(d, sub(H[17], H[5])), s === 'L' ? -1 : 1); // out of the palm (a left hand's cross product points out of its back)
  const out = {};
  for (const [f, [a, b, c, tip]] of Object.entries(DIGITS)) {
    if (f === 'thumb') {
      out.thumb = clamp01(((angle(sub(H[b], H[a]), sub(H[c], H[b])) + angle(sub(H[c], H[b]), sub(H[tip], H[c]))) * DEG - 20) / 80);
      continue;
    }
    const ph = sub(H[b], H[a]);
    out[f] = [Math.atan2(dot(ph, n), dot(ph, d)) * DEG, angle(ph, sub(H[c], H[b])) * DEG];
  }
  return out;
}

/** Landmarks of one frame to { trunk, dirs, frames, turn, hands, gestures } for rig.track(), or null. */
export function read(pose, hands, t) {
  const W = pose.worldLandmarks?.[0];
  if (!W) return null;
  const N = pose.landmarks?.[0] ?? W;
  const P = { nose: smooth('p0', body(W[NOSE]), t) };
  const see = {};
  for (const s of ['L', 'R']) {
    const you = LM[s === 'L' ? 'R' : 'L']; // the mirror: the body's left is your right
    for (const [k, i] of Object.entries(you)) {
      P[k + s] = smooth(`p${i}`, body(W[i]), t);
      see[k + s] = N[i].visibility > 0.5;
    }
  }
  const dirs = {};
  const keep = (n, v, ok) => {
    if (ok) held[n] = { v, t };
    else if (held[n] && t - held[n].t < HOLD) v = held[n].v;
    else return;
    dirs[n] = v;
  };
  // Hips out of the picture (at a desk): MediaPipe still guesses them, too
  // loosely to go by; the trunk then keeps its own line and turns only with
  // the shoulders.
  const hipsSeen = see.hipL && see.hipR;
  const shoulders = mid(P.shL, P.shR);
  const trunk = { x: sub(P.shL, P.shR), y: hipsSeen ? sub(shoulders, mid(P.hipL, P.hipR)) : null };
  const ears = mid(P.earL, P.earR);
  dirs.neck = sub(ears, shoulders);
  const frames = {
    // ponytail: no per-person calibration; halfway between the eyes and the nose tip is about level with the ears when looking ahead
    head: { z: sub(mid(mid(P.eyeL, P.eyeR), P.nose), ears), x: sub(P.earL, P.earR) },
  };
  const hipLine = sub(P.hipL, P.hipR);
  const turn = hipsSeen ? Math.atan2(-hipLine[2], hipLine[0]) : 0;
  for (const s of ['L', 'R']) {
    const arm = see['el' + s] && see['wr' + s];
    keep(`upperarm.${s}`, sub(P['el' + s], P['sh' + s]), arm);
    keep(`forearm.${s}`, sub(P['wr' + s], P['el' + s]), arm);
    keep(`hand.${s}`, sub(mid(P['ix' + s], P['pk' + s]), P['wr' + s]), arm);
    const leg = see['kn' + s] && see['an' + s];
    keep(`thigh.${s}`, sub(P['kn' + s], P['hip' + s]), leg);
    keep(`shin.${s}`, sub(P['an' + s], P['kn' + s]), leg);
    keep(`foot.${s}`, sub(P['toe' + s], P['heel' + s]), leg && see['heel' + s] && see['toe' + s]);
  }
  // Hands: each goes to the side whose wrist it is at in the picture.
  const gestures = [];
  (hands.worldLandmarks || []).forEach((HW, k) => {
    const w = hands.landmarks[k][0];
    const yours = Math.hypot(N[15].x - w.x, N[15].y - w.y) < Math.hypot(N[16].x - w.x, N[16].y - w.y) ? 'L' : 'R';
    const s = yours === 'L' ? 'R' : 'L';
    const H = HW.map((l, i) => smooth(`h${s}${i}`, body(l), t));
    dirs[`hand.${s}`] = sub(H[9], H[0]); // wrist to the middle knuckle
    held[`fingers.${s}`] = { v: fingers(H, s), t };
    const g = hands.gestures?.[k]?.[0];
    if (g && GESTURES[g.categoryName] && g.score > 0.6) gestures.push(`${yours === 'L' ? 'лява' : 'дясна'}: ${GESTURES[g.categoryName]}`);
  });
  const shapes = {};
  for (const s of ['L', 'R']) {
    const h = held[`fingers.${s}`];
    if (h && t - h.t < HOLD) shapes[s] = h.v;
  }
  return { trunk, dirs, frames, turn, hands: shapes, gestures };
}
