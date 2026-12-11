import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { decode, makeModel, solve, measure, tapeRing, tapeBF, fit, vertexNormals, LIMITS, REGIONS, JOINTS, BONES } from './shape.js';
import { MUSCLES, muscleLabels, neighbours, tint } from './muscles.js';
import { makeRig, setRest, getPose, setPose, tweenPose, jointWorld, dragStart, dragTo, applyPose, perform, grip, setHand, track, finish, settle, turnJoint, jointAngle, jointRange, JOINT_MOVES, HANDLES, SEGMENTS, FINGER_JOINT, JI, BI } from './rig.js';
import * as mocap from './mocap.js';
import { moveAt } from './moves.js';
import { drill } from './drills.js';

const $ = (id) => document.getElementById(id);
const f0 = new Intl.NumberFormat('bg-BG', { maximumFractionDigits: 0 });
const f1 = new Intl.NumberFormat('bg-BG', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fN = new Intl.NumberFormat('bg-BG', { maximumFractionDigits: 1 });
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const SEXES = ['male', 'female'];
const KEY = { male: 'm', female: 'f' };
const DEFAULTS = { male: { h: 178, w: 78, bf: 19 }, female: { h: 165, w: 62, bf: 30 } }; // ≈ population-typical at 30 (Gallagher 2000)
const BODY = new THREE.Color('#bab6b0'); // one neutral clay grey for both: no skin, no sex colours
const HOT = '#22d3ee'; // the joint under the pointer or in the sliders
// ACE categories: [upper bound (exclusive), label].
const ACE = {
  male: [[6, 'есенциални'], [14, 'атлетично'], [18, 'във форма'], [25, 'средно'], [Infinity, 'затлъстяване']],
  female: [[14, 'есенциални'], [21, 'атлетично'], [25, 'във форма'], [32, 'средно'], [Infinity, 'затлъстяване']],
};
const HEAT_MAX = 4; // cm at the crimson end of the scale
const HEAT = ['#ffe066', '#ffa21f', '#f2542d', '#b0173a'].map((c) => new THREE.Color(c));
const STORE = 'habitus:v1';
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- state (remembered per viewer) ----
let saved = {};
try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { /* private mode */ }
const vals = {};
for (const s of SEXES) vals[s] = fit(s, { ...DEFAULTS[s], ...(saved[s] || {}) }, 'w');
const why = { male: '', female: '' }; // why the last edit moved another value
/** The girths the tape formulas take (US Navy: neck and waist, and hips for women; RFM: waist). */
const NAVY = { male: ['neck', 'waist'], female: ['neck', 'waist', 'hip'] };
const cms = Object.fromEntries(SEXES.map((s) => [s, Object.fromEntries(NAVY[s].filter((k) => saved.cm?.[s]?.[k]).map((k) => [k, saved.cm[s][k]]))])); // girths typed in, cm by site
const view = { yaw: 0, yawTo: null, pitch: 0.06, zoom: 1, pan: { x: 0, y: 0 }, focus: null, fat: !!saved.fat, skel: !!saved.skel, tape: !!saved.tape, link: saved.link !== false, drag: null };
const bodies = {};
const save = () => {
  try {
    localStorage.setItem(STORE, JSON.stringify({ ...vals, cm: cms, fat: view.fat, skel: view.skel, tape: view.tape, link: view.link, pose: Object.fromEntries(SEXES.map((s) => [s, bodies[s]?.pose ?? null])) }));
  } catch { /* ignore */ }
};

// ---- load the shape data (base64 of gzip) with real progress ----
const status = $('status');
async function load(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const total = +r.headers.get('content-length') || 0;
  const reader = r.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    status.textContent = total ? `Зареждане на моделите… ${Math.min(99, Math.round((got / total) * 100))} %` : `Зареждане на моделите… ${f1.format(got / 1e6)} MB`;
  }
  const text = await new Blob(parts).text();
  let bytes = Uint8Array.from(atob(text.trim()), (c) => c.charCodeAt(0));
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  }
  return bytes.buffer;
}

// ---- three.js scene ----
const canvas = $('c');
const ov = $('ov');
const ink = ov.getContext('2d');
const bar = document.querySelector('.bar');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
} catch {
  status.textContent = 'Браузърът не поддържа WebGL, затова моделите не могат да се покажат.';
  throw new Error('no webgl');
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.VSMShadowMap; // blurred, so the key reads as a big softbox, not a bare bulb
// A photo studio: the room lights everything softly, one big key above front-left
// casts soft shadows (the bodies onto themselves too), a cool rim from behind
// draws the silhouette, and ambient occlusion darkens creases and contacts.
const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.3; // fill well under the key (about 3 : 1), so the forms model
const key = new THREE.DirectionalLight('#fff4e8', 3.6);
key.position.set(-2.6, 4, 2.4);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -2.5, right: 2.5, top: 3, bottom: -1, near: 0.5, far: 12 });
key.shadow.radius = 10;
key.shadow.blurSamples = 16;
key.shadow.bias = -0.0005;
key.shadow.normalBias = 0.01;
scene.add(key);
const rim = new THREE.DirectionalLight('#e8efff', 1.8);
rim.position.set(2.4, 3, -3.6);
scene.add(rim);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0.28 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const cam = new THREE.PerspectiveCamera(26, 1, 0.05, 60);
const camNow = { tx: 0, ty: 0.9, dist: 6 };
const material = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.62, metalness: 0, specularIntensity: 0.6, sheen: 0.2, sheenRoughness: 0.7, sheenColor: new THREE.Color('#ffffff') });
// Multisampled, since the canvas's own antialiasing is lost once frames go through passes.
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, cam));
const ao = new GTAOPass(scene, cam);
ao.updateGtaoMaterial({ radius: 0.3, scale: 1.6, distanceFallOff: 0.5, samples: 16 }); // metres; armpits, crotch, chin, feet on the floor
composer.addPass(ao);
composer.addPass(new OutputPass());
const pickMat = new THREE.MeshBasicMaterial();

let raf = 0;
const request = () => { if (!raf) raf = requestAnimationFrame(frame); };const dirty = new Set(SEXES);
let D;

try {
  D = decode(await load('bodies.txt'));
} catch (e) {
  status.textContent = 'Моделите не се заредиха. Презареди страницата.';
  throw e;
}
for (const sex of SEXES) {
  const g = new THREE.BufferGeometry();
  const index = new THREE.BufferAttribute(D.tris, 1);
  g.setIndex(index);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(D.n * 3), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(D.n * 3), 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(D.skin.index, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(D.skin.weight, 4, true));
  const mesh = new THREE.SkinnedMesh(g, material);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false; // a pose moves it past its rest bounds
  const rig = makeRig(mesh, D.n);
  // Clicks hit-test the posed shape, which settle() keeps in rig.posed.
  const pg = new THREE.BufferGeometry();
  pg.setIndex(index);
  pg.setAttribute('position', new THREE.BufferAttribute(rig.posed, 3));
  const pick = new THREE.Mesh(pg, pickMat);
  pick.visible = false;
  const pivot = new THREE.Group();
  pivot.add(mesh, pick);
  scene.add(pivot);
  bodies[sex] = { sex, g, mesh, pivot, rig, pick, pose: saved.pose?.[sex] ?? null, model: makeModel(D, sex), thick: null, rest: null, reach: 0.6, height: 1.7 };
}
status.hidden = true;

// ---- per-body rebuild ----
function rebuild(b) {
  if (moving) moving.set[b.sex] = null; // a new body: the exercise measures it again
  const v = vals[b.sex];
  const r = solve(b.model, v.h, v.w, v.bf);
  tape(b, r);
  const pos = b.g.attributes.position;
  pos.array.set(r.pos);
  pos.needsUpdate = true;
  b.g.computeVertexNormals();
  b.thick = r.thick;
  b.rest = r.pos;
  b.labels = muscleLabels(r.pos, vertexNormals(r.pos, D.tris), r.joints, D.skin);
  b.worked = null; // re-tinted for these labels on the next paint
  setRest(b.rig, r.joints, r.pos, D.skin.index, D.skin.weight);
  setPose(b.rig, b.pose, v.h / 100);
  settleBody(b);
  paint(b);
  readout(b, r);
  fatFromTape(b);
}

function settleBody(b) {
  const e = finish(b.rig, b.rest, D.skin.index, D.skin.weight); // joint limits, balance, floor
  b.reach = e.reach;
  b.height = e.height;
  b.pickDirty = true;
}

/** After a pose change on b: settle it, remember it, and copy it to the other body if poses are shared. */
let last = 'male'; // the body posed last: its pose wins when poses get linked
function posed(b) {
  last = b.sex;
  settleBody(b);
  b.pose = getPose(b.rig, vals[b.sex].h / 100);
  if (view.link) {
    const o = bodies[b.sex === 'male' ? 'female' : 'male'];
    setPose(o.rig, b.pose, vals[o.sex].h / 100);
    settleBody(o);
    o.pose = getPose(o.rig, vals[o.sex].h / 100);
  }
  request();
}

const tmp = new THREE.Color();
// The muscles an exercise works: its main ones red, those that help amber.
const WORK = { main: new THREE.Color('#e5484d'), help: new THREE.Color('#f5a524') };
let NB = null; // vertex neighbours, for the muscles' soft edges
function paint(b) {
  const c = b.g.attributes.color.array;
  const { r, g, b: bl } = BODY;
  const ex = b.labels && moving?.m.muscles; // labels come with the first rebuild
  if (ex && !b.worked) {
    NB ??= neighbours(D.tris, D.n);
    b.worked = { main: tint(b.labels, NB, Object.fromEntries(ex.main.map((m) => [m, 1]))), help: tint(b.labels, NB, Object.fromEntries(ex.help.map((m) => [m, 1]))) };
  }
  for (let i = 0; i < D.n; i++) {
    let cr = r, cg = g, cb = bl;
    if (ex) {
      const h = b.worked.help[i] * 0.7;
      const m = b.worked.main[i] * 0.85;
      cr += (WORK.help.r - cr) * h; cg += (WORK.help.g - cg) * h; cb += (WORK.help.b - cb) * h;
      cr += (WORK.main.r - cr) * m; cg += (WORK.main.g - cg) * m; cb += (WORK.main.b - cb) * m;
    } else if (view.fat) {
      const cm = b.thick[i];
      const a = smooth(0.25, 1.5, cm); // a thin layer (a few mm) keeps the body's tint
      const x = Math.min(0.999, cm / HEAT_MAX) * (HEAT.length - 1);
      const k = Math.floor(x);
      tmp.copy(HEAT[k]).lerp(HEAT[k + 1], x - k);
      cr += (tmp.r - r) * a;
      cg += (tmp.g - g) * a;
      cb += (tmp.b - bl) * a;
    }
    c[i * 3] = cr; c[i * 3 + 1] = cg; c[i * 3 + 2] = cb;
  }
  b.g.attributes.color.needsUpdate = true;
}

function readout(b, r) {
  const k = KEY[b.sex];
  const v = vals[b.sex];
  const hM = v.h / 100;
  const fm = (v.w * v.bf) / 100;
  const ffmi = (v.w - fm) / hM / hM;
  $(`${k}-bmi`).textContent = f1.format(v.w / hM / hM);
  $(`${k}-mass`).textContent = `${f1.format(fm)} / ${f1.format(v.w - fm)} kg`;
  $(`${k}-ffmi`).textContent = f1.format(ffmi);
  $(`${k}-cat`).textContent = ACE[b.sex].find(([t]) => v.bf < t)[1];
  const t = b.tape;
  $(`${k}-tape`).textContent = `${f0.format(t.waist)} / ${f0.format(t.hip)} cm`;
  const top = [...r.regionCm].map((cm, i) => [cm, i]).sort((x, y) => y[0] - x[0]).slice(0, 3);
  $(`${k}-dep`).textContent = top[0][0] < 0.05 ? 'няма запасни мазнини' : top.map(([cm, i]) => `${REGIONS[i]} ${f1.format(cm)} cm`).join(', ');
  const notes = why[b.sex] ? [why[b.sex]] : [];
  if (r.info.outside > 1.5) notes.push('Тази комбинация е извън изваяните форми: тялото е разтеглено до точния обем, формата е приближена.');
  if (b.sex === 'male' && ffmi > 25) notes.push(`FFMI ${f1.format(ffmi)} е над около 25, горната граница при естествено трениращи мъже (Kouri 1995).`);
  const note = $(`${k}-note`);
  note.textContent = notes.join(' ');
  note.hidden = !notes.length;
}

// ---- layout + camera ----
function spacing() {
  const m = bodies.male;
  const f = bodies.female;
  const d = m.reach + f.reach + 0.1;
  const shift = (m.reach - f.reach) / 2; // centre the pair's outer edges
  return { male: -d / 2 + shift, female: d / 2 + shift };
}

function camTarget(x) {
  const w = canvas.clientWidth || 1;
  const h = canvas.clientHeight || 1;
  const tan = Math.tan((cam.fov * Math.PI) / 360);
  let cx, left, right, height;
  if (view.focus) {
    const b = bodies[view.focus];
    cx = x[view.focus];
    left = cx - b.reach;
    right = cx + b.reach;
    height = b.height;
  } else {
    left = x.male - bodies.male.reach;
    right = x.female + bodies.female.reach;
    cx = (left + right) / 2;
    height = Math.max(bodies.male.height, bodies.female.height);
  }
  // Keep the bodies clear of the control bar (top) and legend (bottom), and of
  // the technique card (bottom left): beside it or above it, whichever leaves them bigger.
  const top = bar.offsetHeight + 20; // the bar wraps to two rows on the narrowest phones
  const bottom = view.fat ? 96 : 28;
  const tags = view.tape ? Math.min(104, w * 0.14) : 0; // girth labels either side
  const fit = (side, under) => Math.max((height * h) / (2 * tan * Math.max(80, h - top - bottom - under)), ((right - left) * 1.04) / (2 * tan * (Math.max(80, w - side - 2 * tags) / h)));
  const cw = cues.hidden ? 0 : cues.offsetWidth + 24;
  const ch = cues.hidden ? 0 : cues.offsetHeight + 10;
  const beside = fit(cw, 0) < fit(0, ch);
  const side = beside ? cw : 0;
  const under = beside ? 0 : ch;
  const dist = fit(side, under) / view.zoom;
  const px = (2 * dist * tan) / h; // world metres per pixel at the bodies' plane
  return { tx: cx + view.pan.x - (side / 2) * px, ty: height / 2 + ((top - bottom - under) / 2) * px + view.pan.y, dist };
}

const ease = (o, k, to) => {
  const d = to - o[k];
  if (reduce || Math.abs(d) < 1e-4) { o[k] = to; return false; }
  o[k] += d * 0.2;
  return true;
};

function frame() {
  raf = 0;
  if (dirty.size) {
    const now = [...dirty];
    dirty.clear();
    for (const s of now) rebuild(bodies[s]);
  }
  let more = false;
  if (tweens.size) {
    const now = performance.now();
    for (const [s, g] of tweens) {
      const b = bodies[s];
      const u = Math.min(1, (now - g.t0) / g.ms);
      if (u < 1) {
        tweenPose(b.rig, g.from, b.pose, jerk(u), vals[s].h / 100);
        const e = settle(b.rig, b.rest, D.skin.index, D.skin.weight, g.hang, 1 - jerk(u));
        b.reach = e.reach;
        b.height = e.height;
        b.pickDirty = true;
        more = true;
      } else {
        tweens.delete(s);
        setPose(b.rig, b.pose, vals[s].h / 100);
        settleBody(b);
      }
    }
  }
  if (view.yawTo !== null) {
    const d = view.yawTo - view.yaw;
    if (reduce || Math.abs(d) < 0.002) { view.yaw = view.yawTo; view.yawTo = null; } else { view.yaw += d * 0.14; more = true; }
  }
  for (const s of SEXES) bodies[s].pivot.rotation.y = view.yaw;
  // While a joint is dragged the bodies and camera hold still, so the joint stays under the pointer.
  if (!view.drag) {
    const x = spacing();
    for (const s of SEXES) more = ease(bodies[s].pivot.position, 'x', x[s]) || more;
    const tg = camTarget(x);
    for (const k of ['tx', 'ty', 'dist']) more = ease(camNow, k, tg[k]) || more;
  }
  cam.position.set(camNow.tx, camNow.ty + camNow.dist * Math.sin(view.pitch), camNow.dist * Math.cos(view.pitch));
  cam.lookAt(camNow.tx, camNow.ty, 0);
  if (view.tape) for (const s of SEXES) placeRings(bodies[s]);
  composer.render();
  if (view.tape) placeTags();
  drawSkeleton();
  syncViews();
  if (!jointbar.hidden) syncTurns();
  if (more) request();
}

// ---- skeleton overlay: crisp 2D lines and joints over the 3D view ----
const screen = {}; // sex → joint positions in CSS px
const shown = {}; // sex → [left hand, right hand] showing its fingers
const SIDE_OF = JOINTS.map(([j]) => (j.endsWith('.R') ? 1 : 0));
const MID = ['L', 'R'].map((s) => [JI[`middle0.${s}`], JI[`middle3.${s}`]]);
const _v = new THREE.Vector3();
let hover = null;
function drawSkeleton() {
  const w = ov.clientWidth;
  const h = ov.clientHeight;
  const dpr = ov.width / (w || 1);
  ink.setTransform(dpr, 0, 0, dpr, 0, 0);
  ink.clearRect(0, 0, w, h);
  if (!view.skel) return;
  for (const s of SEXES) {
    const P = (screen[s] ??= new Float32Array(JOINTS.length * 2));
    for (let j = 0; j < JOINTS.length; j++) {
      jointWorld(bodies[s].rig, j, _v).project(cam);
      P[j * 2] = ((_v.x + 1) / 2) * w;
      P[j * 2 + 1] = ((1 - _v.y) / 2) * h;
    }
    // A hand shows its finger joints once its middle finger is long enough on screen to pick a fingertip.
    const on = (shown[s] = MID.map(([a, c]) => Math.hypot(P[c * 2] - P[a * 2], P[c * 2 + 1] - P[a * 2 + 1]) > 42));
    const hide = (j) => FINGER_JOINT[j] && !on[SIDE_OF[j]];
    ink.lineCap = 'round';
    for (const [lw, color] of [[5, 'rgba(12,13,15,.5)'], [2.2, '#ffffff']]) {
      ink.beginPath();
      for (const [a, c, finger] of SEGMENTS) {
        if (hide(c) || (finger && !on[SIDE_OF[c]])) continue;
        ink.moveTo(P[a * 2], P[a * 2 + 1]);
        ink.lineTo(P[c * 2], P[c * 2 + 1]);
      }
      ink.lineWidth = lw;
      ink.strokeStyle = color;
      ink.stroke();
    }
    for (let j = 0; j < JOINTS.length; j++) {
      if (hide(j)) continue;
      const hot = (hover && hover.sex === s && hover.j === j) || (view.drag && view.drag.sex === s && view.drag.j === j);
      const handle = HANDLES.has(j);
      const small = FINGER_JOINT[j];
      ink.beginPath();
      ink.arc(P[j * 2], P[j * 2 + 1], hot ? (small ? 6 : 8) : handle ? (small ? 4 : 5.5) : small ? 2.2 : 3, 0, Math.PI * 2);
      ink.fillStyle = hot ? HOT : '#ffffff';
      ink.fill();
      ink.lineWidth = 2;
      ink.strokeStyle = 'rgba(12,13,15,.7)';
      ink.stroke();
    }
    if (sel?.sex === s && !hide(sel.j) && !jointbar.hidden) { // the joint the sliders turn
      ink.beginPath();
      ink.arc(P[sel.j * 2], P[sel.j * 2 + 1], 11, 0, Math.PI * 2);
      ink.lineWidth = 2.5;
      ink.strokeStyle = HOT;
      ink.stroke();
    }
  }
}

/** The draggable joint under the pointer (or one of set), if the skeleton is showing. */
function jointAt(e, set = HANDLES) {
  if (!view.skel || live()) return null; // the camera or a take has the pose
  const r = canvas.getBoundingClientRect();
  const x = e.clientX - r.left;
  const y = e.clientY - r.top;
  const mouse = e.pointerType === 'mouse';
  let best = null;
  let bd = Infinity;
  for (const s of SEXES) {
    const P = screen[s];
    if (P) for (const j of set) {
      if (FINGER_JOINT[j] && !shown[s]?.[SIDE_OF[j]]) continue;
      const d = (P[j * 2] - x) ** 2 + (P[j * 2 + 1] - y) ** 2;
      const r = FINGER_JOINT[j] ? (mouse ? 9 : 16) : mouse ? 14 : 26; // fingertips sit close together
      if (d < r * r && d < bd) { bd = d; best = { sex: s, j }; }
    }
  }
  return best;
}

const viewBtns = [...document.querySelectorAll('[data-yaw]')];
function syncViews() {
  const a = ((((view.yawTo ?? view.yaw) * 180) / Math.PI) % 360 + 360) % 360;
  for (const btn of viewBtns) btn.setAttribute('aria-pressed', String(Math.abs(a - +btn.dataset.yaw) < 1));
}
for (const btn of viewBtns) {
  btn.addEventListener('click', () => {
    const want = (+btn.dataset.yaw * Math.PI) / 180;
    const d = Math.atan2(Math.sin(want - view.yaw), Math.cos(want - view.yaw)); // the short way round
    view.yawTo = view.yaw + d;
    request();
  });
}

new ResizeObserver(() => {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  ao.setSize(w, h); // ponytail: occlusion at CSS pixels (a quarter of the work on a 2× screen); it is soft anyway
  const dpr = Math.min(devicePixelRatio, 2);
  ov.width = Math.round(w * dpr);
  ov.height = Math.round(h * dpr);
  cam.aspect = w / h;
  cam.updateProjectionMatrix();
  request();
}).observe(canvas);

// ---- interaction: drag a joint to pose, drag elsewhere to turn, click a body to focus,
// wheel or pinch to zoom toward the pointer (close enough, the fingers show) ----
const ray = new THREE.Raycaster();
const plane = new THREE.Plane();
function pointerRay(e) {
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam);
  return ray.ray;
}
const tanHalf = () => Math.tan((cam.fov * Math.PI) / 360);
/** Zooms by f keeping the point under (cx, cy) where it is on screen. */
function zoomAt(cx, cy, f) {
  const z = clamp(view.zoom * f, 1, 4);
  if (z === view.zoom) return;
  const r = canvas.getBoundingClientRect();
  const nx = ((cx - r.left) / r.width) * 2 - 1;
  const ny = 1 - ((cy - r.top) / r.height) * 2;
  const x = spacing();
  const t0 = camTarget(x);
  const px = t0.tx + nx * t0.dist * tanHalf() * cam.aspect;
  const py = t0.ty + ny * t0.dist * tanHalf();
  view.zoom = z;
  if (z === 1) view.pan = { x: 0, y: 0 };
  else {
    const t1 = camTarget(x);
    view.pan.x = clamp(view.pan.x + px - nx * t1.dist * tanHalf() * cam.aspect - t1.tx, -1.5, 1.5);
    view.pan.y = clamp(view.pan.y + py - ny * t1.dist * tanHalf() - t1.ty, -1.2, 1.2);
  }
  request();
}
function panBy(dx, dy) {
  if (view.zoom <= 1) return;
  const m = (2 * camTarget(spacing()).dist * tanHalf()) / (canvas.clientHeight || 1); // metres per pixel
  view.pan.x = clamp(view.pan.x - dx * m, -1.5, 1.5);
  view.pan.y = clamp(view.pan.y + dy * m, -1.2, 1.2);
  request();
}
const touches = new Map();
let pinch = null;
const pinchNow = () => {
  const [[ax, ay], [bx, by]] = [...touches.values()];
  return { x: (ax + bx) / 2, y: (ay + by) / 2, d: Math.hypot(ax - bx, ay - by) || 1 };
};
let turn = null;
canvas.addEventListener('pointerdown', (e) => {
  try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size === 2) { // a second finger turns whatever the first was doing into a pinch
    if (view.drag) { view.drag = null; save(); }
    turn = null;
    pinch = pinchNow();
    return;
  }
  const hit = jointAt(e);
  if (hit) {
    const b = bodies[hit.sex];
    pushUndo();
    const at = jointWorld(b.rig, hit.j, new THREE.Vector3());
    plane.setFromNormalAndCoplanarPoint(cam.getWorldDirection(new THREE.Vector3()), at);
    const grab = pointerRay(e).intersectPlane(plane, new THREE.Vector3()) ?? at.clone();
    view.drag = { ...hit, b, off: at.sub(grab), ctx: dragStart(b.rig) };
    pick(hit.sex, TURN_AT[JOINTS[hit.j][0]], hit.j);
    request();
    return;
  }
  const dot = jointAt(e, PICKS);
  if (dot) { pick(dot.sex, TURN_AT[JOINTS[dot.j][0]], dot.j); return; }
  turn = { x: e.clientX, y: e.clientY, moved: 0 };
});
canvas.addEventListener('pointermove', (e) => {
  if (touches.has(e.pointerId)) touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (pinch) {
    if (touches.size < 2) return;
    const p = pinchNow();
    zoomAt(p.x, p.y, p.d / pinch.d);
    panBy(p.x - pinch.x, p.y - pinch.y);
    pinch = p;
    return;
  }
  const d = view.drag;
  if (d) {
    const T = pointerRay(e).intersectPlane(plane, new THREE.Vector3());
    if (!T) return;
    T.add(d.off);
    const local = d.b.mesh.worldToLocal(T.clone());
    if (local.y < 0.02) T.copy(d.b.mesh.localToWorld(local.setY(0.02))); // nothing is pulled through the floor
    dragTo(d.b.rig, d.j, T, d.ctx);
    posed(d.b);
    return;
  }
  if (!turn) {
    const h = jointAt(e) || jointAt(e, PICKS);
    if ((h && h.sex + h.j) !== (hover && hover.sex + hover.j)) {
      hover = h;
      canvas.style.cursor = h ? (HANDLES.has(h.j) ? 'grab' : 'pointer') : '';
      request();
    }
    return;
  }
  const dx = e.clientX - turn.x;
  const dy = e.clientY - turn.y;
  turn.x = e.clientX;
  turn.y = e.clientY;
  turn.moved += Math.abs(dx) + Math.abs(dy);
  view.yaw += dx * 0.012;
  view.yawTo = null;
  if (e.pointerType === 'mouse') view.pitch = clamp(view.pitch + dy * 0.004, -0.15, 0.7);
  request();
});
canvas.addEventListener('pointerup', (e) => {
  touches.delete(e.pointerId);
  if (pinch) {
    if (!touches.size) pinch = null;
    return;
  }
  if (view.drag) {
    view.drag = null;
    save();
    request();
    return;
  }
  if (turn && turn.moved < 6) {
    pointerRay(e);
    for (const s of SEXES) {
      const b = bodies[s];
      if (b.pickDirty) { b.pick.geometry.computeBoundingSphere(); b.pickDirty = false; }
    }
    const hit = ray.intersectObjects(SEXES.map((s) => bodies[s].pick))[0];
    const sex = hit && SEXES.find((s) => bodies[s].pick === hit.object);
    focus(sex && sex !== view.focus ? sex : null);
  }
  turn = null;
});
canvas.addEventListener('pointercancel', (e) => {
  touches.delete(e.pointerId);
  if (!touches.size) pinch = null;
  turn = null;
  if (view.drag) { view.drag = null; save(); request(); }
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
}, { passive: false });
const zoomMid = (f) => { const r = canvas.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, f); };
canvas.addEventListener('keydown', (e) => {
  const t = { ArrowLeft: -0.2, ArrowRight: 0.2 }[e.key];
  if (t) { view.yawTo = (view.yawTo ?? view.yaw) + t; request(); e.preventDefault(); }
  if (e.key === '+' || e.key === '=') zoomMid(1.25);
  if (e.key === '-') zoomMid(0.8);
  if (e.key === 'Escape') focus(null);
});
const bothBtn = $('both');
bothBtn.addEventListener('click', () => focus(null));
function focus(sex) {
  view.focus = sex || null;
  view.zoom = 1;
  view.pan = { x: 0, y: 0 };
  bothBtn.hidden = !view.focus;
  request();
}

// ---- fat map toggle ----
const fatBox = $('fat');
fatBox.checked = view.fat;
$('legend').hidden = !view.fat;
fatBox.addEventListener('change', () => {
  view.fat = fatBox.checked;
  $('legend').hidden = !view.fat;
  for (const s of SEXES) paint(bodies[s]);
  save();
  request();
});

// ---- tape: girths on the bodies, typed in or as height, weight and fat make them ----
const TAPE = [['neck', 'Врат', 25, 65], ['chest', 'Гърди', 60, 170], ['waist', 'Талия', 45, 170], ['hip', 'Ханш', 60, 180], ['thigh', 'Бедро', 30, 100]];
const RING = new THREE.MeshBasicMaterial({ color: '#22d3ee', side: THREE.DoubleSide });
const tagsBox = $('tags');
const leads = $('leads');
const tapeBox = $('tapebox');
/** Measure the solved body and lay a tape ring at each site (both thighs). */
function tape(b, r) {
  const auto = measure(r.pos, D.tris, b.sex, r.joints);
  b.auto = auto;
  b.tape = {};
  const rings = [];
  for (const [k] of TAPE) {
    const at = auto.at[k];
    if (!at) continue;
    const g = tapeRing(r.pos, D.tris, at);
    b.tape[k] = g.per * 100;
    rings.push({ k, edges: g.edges });
    if (at[1]) rings.push({ k, edges: tapeRing(r.pos, D.tris, [at[0], -at[1]]).edges });
  }
  for (const { mesh } of b.rings ?? []) { b.pivot.remove(mesh); mesh.geometry.dispose(); }
  b.rings = rings.map(({ k, edges }) => {
    const n = edges.length;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
    const idx = [];
    for (let i = 0; i < n; i++) { const a = i * 2, c = ((i + 1) % n) * 2; idx.push(a, a + 1, c, c, a + 1, c + 1); }
    g.setIndex(idx);
    const mesh = new THREE.Mesh(g, RING);
    mesh.frustumCulled = false;
    mesh.visible = view.tape;
    b.pivot.add(mesh);
    return { k, edges, mesh };
  });
  showTape(b);
}
/**
 * Girths typed in set the body fat: the US Navy and RFM formulas on them, the
 * sites not typed in as this body has them. The body made at that fat has
 * those sites a little different, so it goes round again until the fat holds
 * (a few rounds: a site moves well under a centimetre per point of fat).
 */
function fatFromTape(b) {
  const s = b.sex;
  if (!NAVY[s].some((k) => cms[s][k])) return;
  const g = { ...b.auto, ...cms[s] };
  g.navel = (b.auto.navel * g.waist) / b.auto.waist; // RFM measures at the navel: as much wider as the typed waist
  const bf = tapeBF(s, vals[s].h, g);
  // Settled: within the 0.5 step fat snaps to (or a step either side of it would flip back and forth), or held at the edge of the window.
  if (!Number.isFinite(bf) || Math.abs(bf - vals[s].bf) < 0.5 || fit(s, { ...vals[s], bf }, 'bf').bf === vals[s].bf || ++b.rounds > 8) { b.rounds = 0; return; }
  edit(s, 'bf', bf, 'tape');
}
const _c = new THREE.Vector3();
const _o = new THREE.Vector3();
const _t = new THREE.Vector3();
const _u = new THREE.Vector3();
/** Each ring as a 6 mm band just off the skin, wherever the pose has taken it. */
function placeRings(b) {
  const P = b.rig.posed;
  for (const { edges, mesh } of b.rings) {
    const n = edges.length;
    const p = new Float32Array(n * 3);
    _c.set(0, 0, 0);
    edges.forEach(([i, j, s], k) => {
      for (let a = 0; a < 3; a++) p[k * 3 + a] = P[i * 3 + a] + s * (P[j * 3 + a] - P[i * 3 + a]);
      _c.x += p[k * 3] / n;
      _c.y += p[k * 3 + 1] / n;
      _c.z += p[k * 3 + 2] / n;
    });
    const out = mesh.geometry.attributes.position.array;
    for (let k = 0; k < n; k++) {
      const q = _u.fromArray(p, k * 3);
      _o.copy(q).sub(_c).normalize();
      _t.fromArray(p, ((k + 1) % n) * 3).sub(_v.fromArray(p, ((k + n - 1) % n) * 3)).cross(_o).normalize().multiplyScalar(0.003);
      q.addScaledVector(_o, 0.004);
      out[k * 6] = q.x + _t.x; out[k * 6 + 1] = q.y + _t.y; out[k * 6 + 2] = q.z + _t.z;
      out[k * 6 + 3] = q.x - _t.x; out[k * 6 + 4] = q.y - _t.y; out[k * 6 + 5] = q.z - _t.z;
    }
    mesh.geometry.attributes.position.needsUpdate = true;
  }
}
/** Labels in a column beside each body (left of the man, right of the woman), a lead to where each ring sits furthest out. */
function placeTags() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  let svg = '';
  for (const s of SEXES) {
    const b = bodies[s];
    const out = s === 'male' ? -1 : 1;
    const P = b.rig.posed;
    const items = [];
    for (const t of b.tags) {
      let best = null;
      const look = (v) => {
        v.project(cam);
        const q = [((v.x + 1) * w) / 2, ((1 - v.y) * h) / 2];
        if (!best || q[0] * out > best[0] * out) best = q;
      };
      if (t.k === 'h') look(jointWorld(b.rig, JI.top, _u));
      for (const { k, edges } of b.rings) if (k === t.k) for (const [i, j, f] of edges) look(_u.set(P[i * 3] + f * (P[j * 3] - P[i * 3]), P[i * 3 + 1] + f * (P[j * 3 + 1] - P[i * 3 + 1]), P[i * 3 + 2] + f * (P[j * 3 + 2] - P[i * 3 + 2])).applyMatrix4(b.pivot.matrixWorld));
      t.el.hidden = !best;
      if (best) items.push({ t, a: best });
    }
    if (!items.length) continue;
    const side = _u.set(b.pivot.position.x + out * b.reach, b.height / 2, 0).project(cam); // clear of the arms
    const lw = Math.max(...items.map((i) => i.t.el.offsetWidth)) + 4; // and inside the view
    const x = out < 0 ? Math.max(lw, Math.min(((side.x + 1) * w) / 2, ...items.map((i) => i.a[0] - 24))) : Math.min(w - lw, Math.max(((side.x + 1) * w) / 2, ...items.map((i) => i.a[0] + 24)));
    items.sort((p, q) => p.a[1] - q.a[1]);
    let y = -Infinity;
    for (const it of items) it.y = y = Math.max(it.a[1], y + 24);
    const over = y - (h - 16);
    for (const it of items) {
      if (over > 0) it.y -= over;
      it.t.el.style.transform = `translate(${x}px, ${it.y}px) translate(${out < 0 ? '-100%' : '0'}, -50%)`;
      svg += `<line x1="${x}" y1="${it.y}" x2="${it.a[0]}" y2="${it.a[1]}"/><circle cx="${it.a[0]}" cy="${it.a[1]}" r="2.5"/>`;
    }
  }
  leads.innerHTML = svg;
}
/** The labels and the panel fields of body b: a girth typed in, else what the body measures. */
function showTape(b) {
  const s = b.sex;
  const own = (k) => `Тялото при тези ръст, тегло и мазнини: ${f0.format(b.tape[k])} cm`;
  for (const t of b.tags) {
    const v = t.k === 'h' ? vals[s].h : cms[s][t.k] || b.tape[t.k];
    t.el.textContent = v ? `${t.name} ${f0.format(v)} cm` : `${t.name} —`;
    t.el.classList.toggle('set', t.k === 'h' || !!cms[s][t.k]);
    if (cms[s][t.k]) t.el.title = own(t.k);
  }
  for (const [k] of TAPE) {
    const el = $(`${KEY[s]}-${k}`);
    if (el.tagName !== 'INPUT') { el.textContent = b.tape[k] ? f0.format(b.tape[k]) : '—'; continue; }
    el.placeholder = b.auto[k] ? fmtIn(Math.round(b.auto[k] * 2) / 2) : '';
    if (document.activeElement !== el) el.value = cms[s][k] ? fmtIn(cms[s][k]) : '';
    el.title = cms[s][k] ? own(k) : '';
  }
  $(`${KEY[s]}-tapenote`).textContent = NAVY[s].some((k) => cms[s][k])
    ? 'Процентът мазнини идва от тези обиколки: средното от формулите US Navy и RFM. Тялото се прави по него.'
    : `Въведи ${s === 'male' ? 'врат и талия' : 'врат, талия и ханш'}, и процентът мазнини ще се сметне от тях (US Navy и RFM). Останалите обиколки са на тялото.`;
}
for (const s of SEXES) {
  const b = bodies[s];
  b.rounds = 0;
  const typed = (k) => k === 'h' || NAVY[s].includes(k);
  b.tags = [['h', 'Ръст'], ...TAPE].map(([k, name]) => {
    const el = typed(k)
      ? Object.assign(document.createElement('button'), { type: 'button', className: 'tag', title: k === 'h' ? 'Ръстът се въвежда в полето' : 'Въведи своята обиколка' })
      : Object.assign(document.createElement('span'), { className: 'tag', title: 'Мярка на тялото: не влиза във формулите за мазнини' });
    if (typed(k)) el.addEventListener('click', () => $(`${KEY[s]}-${k}`).focus());
    tagsBox.append(el);
    return { k, name, el };
  });
  const who = s === 'male' ? 'мъжа' : 'жената';
  const box = Object.assign(document.createElement('fieldset'), { className: 'tape' });
  box.innerHTML = `<legend>Обиколки</legend>${TAPE.map(([k, name]) => typed(k)
    ? `<label>${name}<span class="num"><input id="${KEY[s]}-${k}" inputmode="decimal" autocomplete="off" aria-label="${name} на ${who}, cm"><span>cm</span></span></label>`
    : `<p class="ro">${name}<span><output id="${KEY[s]}-${k}" aria-label="${name} на ${who}"></output> cm</span></p>`).join('')}<p class="tapenote" id="${KEY[s]}-tapenote"></p>`;
  $(`p-${s}`).querySelector('.read').before(box);
  for (const [k, , lo, hi] of TAPE) {
    if (!typed(k)) continue;
    const input = $(`${KEY[s]}-${k}`);
    input.addEventListener('change', () => {
      const x = parseFloat(input.value.replace(',', '.'));
      if (Number.isFinite(x)) cms[s][k] = Math.min(hi, Math.max(lo, Math.round(x * 2) / 2));
      else delete cms[s][k];
      input.value = cms[s][k] ? fmtIn(cms[s][k]) : '';
      b.rounds = 0;
      fatFromTape(b); // the fat at once; the body made at it measures again and goes round (rebuild)
      showTape(b);
      save();
      request();
    });
  }
}
function showTapeView() {
  tagsBox.hidden = !view.tape;
  for (const s of SEXES) for (const { mesh } of bodies[s].rings ?? []) mesh.visible = view.tape;
  request();
}
tapeBox.checked = view.tape;
tapeBox.addEventListener('change', () => {
  view.tape = tapeBox.checked;
  showTapeView();
  save();
});
showTapeView();

// ---- posing: skeleton switch, presets, shared pose, undo ----
const hint = $('hint');
const skelBox = $('skel');
const linkBtn = $('link');
const posebar = $('posebar');
const undoBtn = $('undo');
const jsel = $('jsel');
const jointbar = $('jointbar');
let sel = null; // { sex, key, j }: the joint the sliders turn, on that body
let sliding = false; // a slider gesture under way: one undo step for all of it
const camSw = $('camera');
camSw.checked = false; // a reload may restore the box ticked; the camera starts only when asked
let playing = 0; // animation frame of a take being played
let moving = null; // the exercise shown: { m, t0, raf, set: sex → setUp(), from: the poses it started from }
const tweens = new Map(); // sex → a glide to its pose: { from, t0, ms, hang }
/** The camera, a take or an exercise has the pose: joints cannot be dragged meanwhile. */
const live = () => camSw.checked || !!playing || !!moving;
const undo = [];
/** Before any pose change: an exercise stops, a glide lands where it was going. */
function pushUndo() {
  stopMove(false);
  landGlides();
  undo.push(SEXES.map((s) => bodies[s].pose));
  if (undo.length > 40) undo.shift();
  undoBtn.disabled = false;
}
function showSkel() {
  canvas.classList.toggle('posing', view.skel && !live());
  posebar.hidden = !view.skel;
  hint.textContent = live() ? `Позата идва от ${moving ? 'упражнението' : playing ? 'записа' : 'камерата'} · влачи за завъртане` : view.skel ? 'Влачи става · клик на става: завъртания · празно място върти · приближи ръка за пръстите' : 'Влачи за завъртане · клик върху тяло за отблизо';
  jointbar.hidden = !view.skel || live();
  request();
}
skelBox.checked = view.skel;
linkBtn.setAttribute('aria-pressed', String(view.link));
showSkel();
skelBox.addEventListener('change', () => { view.skel = skelBox.checked; hover = null; showCam(); save(); });
linkBtn.addEventListener('click', () => {
  view.link = !view.link;
  linkBtn.setAttribute('aria-pressed', String(view.link));
  if (view.link) {
    const was = posesNow();
    pushUndo();
    posed(bodies[last]);
    glideFrom(was);
  }
  save();
});
for (const btn of document.querySelectorAll('[data-hands]')) {
  btn.addEventListener('click', () => {
    const was = posesNow();
    pushUndo();
    for (const s of view.focus ? [view.focus] : SEXES) {
      for (const side of ['L', 'R']) setHand(bodies[s].rig, side, btn.dataset.hands);
      posed(bodies[s]);
    }
    glideFrom(was);
    save();
  });
}
for (const btn of document.querySelectorAll('[data-pose]')) {
  btn.addEventListener('click', () => {
    const was = posesNow();
    pushUndo();
    // A focused body takes the pose alone (and shares it if linked); otherwise both do.
    for (const s of view.focus ? [view.focus] : SEXES) {
      applyPose(bodies[s].rig, btn.dataset.pose);
      posed(bodies[s]);
    }
    glideFrom(was);
    save();
  });
}
function undoPose() {
  const snap = undo.pop();
  if (!snap) return;
  const was = posesNow();
  stopMove(false);
  landGlides();
  SEXES.forEach((s, i) => {
    const b = bodies[s];
    b.pose = snap[i];
    setPose(b.rig, b.pose, vals[s].h / 100);
    settleBody(b);
  });
  glideFrom(was);
  undoBtn.disabled = !undo.length;
  save();
  request();
}
undoBtn.addEventListener('click', undoPose);

// ---- a joint turned by hand: click it (or pick it from the list), its movements as sliders ----
// By joint: [title (left, right for a limb), movements: [movement, label, the − end, the + end]].
const TURNS = {
  head: ['Глава и врат', [['flex', 'Кимане', 'назад', 'напред'], ['side', 'Наклон', 'надясно', 'наляво'], ['twist', 'Завъртане', 'надясно', 'наляво']]],
  back: ['Гръб', [['flex', 'Навеждане', 'назад', 'напред'], ['side', 'Наклон', 'надясно', 'наляво'], ['twist', 'Завъртане', 'надясно', 'наляво']]],
  shoulder: [['Ляво рамо', 'Дясно рамо'], [['flex', 'Вдигане', 'назад', 'напред'], ['side', 'Отвеждане', 'навътре', 'встрани'], ['twist', 'Ротация', 'навън', 'навътре']]],
  elbow: [['Ляв лакът', 'Десен лакът'], [['bend', 'Сгъване', 'изпънат', 'свит']]],
  wrist: [['Лява китка', 'Дясна китка'], [['flex', 'Сгъване', 'назад', 'към дланта'], ['side', 'Наклон', 'към кутрето', 'към палеца'], ['turn', 'Завъртане', 'супинация', 'пронация']]],
  hip: [['Лява тазобедрена става', 'Дясна тазобедрена става'], [['flex', 'Вдигане', 'назад', 'напред'], ['side', 'Отвеждане', 'навътре', 'встрани'], ['twist', 'Ротация', 'навън', 'навътре']]],
  knee: [['Ляво коляно', 'Дясно коляно'], [['bend', 'Сгъване', 'изпънато', 'свито']]],
  ankle: [['Ляв глезен', 'Десен глезен'], [['flex', 'Сгъване', 'надолу', 'нагоре'], ['side', 'Отвеждане', 'навътре', 'навън'], ['twist', 'Наклон', 'навътре', 'навън']]],
};
/** The joint whose movements a click on each skeleton joint shows: the back from its joints, the wrist from the fingers. */
const TURN_AT = { top: 'head', head: 'head', neck: 'back', chest: 'back', waist: 'back' };
for (const s of ['L', 'R']) {
  for (const j of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle']) TURN_AT[`${j}.${s}`] = `${j}.${s}`;
  Object.assign(TURN_AT, { [`clav.${s}`]: `shoulder.${s}`, [`toes.${s}`]: `ankle.${s}` });
  for (const [j] of JOINTS) if (j.endsWith(`.${s}`) && /^(thumb|index|middle|ring|pinky)\d/.test(j)) TURN_AT[j] = `wrist.${s}`;
}
/** Joints a click selects that are not handles to drag. */
const PICKS = new Set(JOINTS.flatMap(([j], i) => (TURN_AT[j] && !HANDLES.has(i) ? [i] : [])));
const turnTitle = (key) => { const [base, s] = key.split('.'); const t = TURNS[base][0]; return s ? t[s === 'L' ? 0 : 1] : t; };
const ORDER = ['head', 'back', ...['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'].flatMap((j) => [`${j}.L`, `${j}.R`])];
jsel.innerHTML = `<option value="">Става…</option>${ORDER.map((k) => `<option value="${k}">${turnTitle(k)}</option>`).join('')}`;
jsel.addEventListener('change', () => pick(view.focus || sel?.sex || last, jsel.value));
function pick(sex, key, j) {
  const same = sel && key && sel.sex === sex && sel.key === key;
  sel = key ? { sex, key, j: j ?? JI[key === 'back' ? 'chest' : key] } : null;
  jsel.value = key || '';
  if (!same) buildTurns();
  request();
}
const deg = (x) => `${Math.round(x) < 0 ? '−' : ''}${Math.abs(Math.round(x))}°`;
function buildTurns() {
  jointbar.classList.toggle('f', sel?.sex === 'female');
  if (!sel) {
    jointbar.innerHTML = '<p>Кликни става върху тялото или я избери от списъка, за да я завърташ.</p>';
    return;
  }
  jointbar.innerHTML = '';
  for (const [m, label, lo, hi] of TURNS[sel.key.split('.')[0]][1]) {
    const el = document.createElement('label');
    el.className = 'jm';
    el.innerHTML = `<span>${label}</span><output></output><input type="range" step="1"><span class="ends" aria-hidden="true"><span>${lo}</span><span>${hi}</span></span>`;
    const input = el.querySelector('input');
    input.dataset.m = m;
    input.dataset.ends = `${lo}|${hi}`;
    input.addEventListener('input', () => {
      if (!sliding) { pushUndo(); sliding = true; }
      const b = bodies[sel.sex];
      turnJoint(b.rig, sel.key, m, +input.value);
      posed(b);
    });
    input.addEventListener('change', () => { sliding = false; save(); request(); });
    jointbar.append(el);
  }
  syncTurns();
}
/** Sliders onto the pose: its angles, the joint's range, the stretch from straight filled in. */
function syncTurns() {
  if (!sel) return;
  const rig = bodies[sel.sex].rig;
  for (const input of jointbar.querySelectorAll('input')) {
    const m = input.dataset.m;
    const [lo, hi] = jointRange(rig, sel.key, m);
    const v = jointAngle(rig, sel.key, m);
    input.min = Math.floor(lo);
    input.max = Math.ceil(hi);
    if (!(sliding && document.activeElement === input)) input.value = Math.round(v);
    const box = [+input.min, +input.max];
    const z = clamp(0, ...box);
    input.style.setProperty('--a', pct(clamp(Math.min(z, v), ...box), box));
    input.style.setProperty('--p', pct(clamp(Math.max(z, v), ...box), box));
    const [neg, pos] = input.dataset.ends.split('|');
    input.setAttribute('aria-valuetext', Math.round(v) ? `${Math.abs(Math.round(v))}° ${v < 0 ? neg : pos}` : '0°');
    input.parentElement.querySelector('output').textContent = deg(v);
  }
}
buildTurns();
addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !e.target.closest?.('input')) {
    e.preventDefault();
    undoPose();
  }
});

// ---- camera: the bodies copy whoever is in front of it; a take replays the same way ----
const mocapBox = $('mocap');
const feed = $('feed');
const video = $('video');
const say = $('say');
const recBtn = $('rec');
const playBtn = $('play');
const saveBtn = $('save');
const loadBtn = $('load');
const takeFile = $('takefile');
const clock = $('clock');
const MAX_TAKE = 60000; // ms
let take = null; // { frames: [{ t, raw }], ms }: what the camera saw (mocap.pack), read afresh on every replay
let recAt = 0; // when the take being recorded started
const mmss = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
/** One frame of movement onto the body in focus (and the other if poses are shared), or both. */
function drive(d) {
  for (const s of view.focus && !view.link ? [view.focus] : SEXES) {
    const b = bodies[s];
    track(b.rig, d);
    settleBody(b);
    b.pose = getPose(b.rig, vals[s].h / 100);
  }
  request();
}
function showCam() {
  mocapBox.hidden = !(camSw.checked || take || view.skel || say.textContent);
  feed.hidden = !camSw.checked && !say.textContent;
  recBtn.disabled = !camSw.checked || !!playing;
  playBtn.disabled = saveBtn.disabled = !take || !!recAt;
  loadBtn.disabled = !!recAt;
  recBtn.setAttribute('aria-pressed', String(!!recAt));
  recBtn.title = recAt ? 'Спри записването' : 'Запис';
  recBtn.setAttribute('aria-label', recBtn.title);
  playBtn.setAttribute('aria-pressed', String(!!playing));
  playBtn.setAttribute('aria-label', playing ? 'Спри записа' : 'Пусни записа');
  if (!recAt && !playing) clock.textContent = take ? mmss(take.ms) : '';
  showSkel();
}
function onFrame(d, t, raw) {
  if (!camSw.checked) return;
  say.textContent = d ? d.gestures.join(' · ') : 'Застани пред камерата';
  if (playing || !d) return;
  drive(d);
  if (!recAt) return;
  const ms = t - recAt;
  take.frames.push({ t: ms, raw });
  take.ms = ms;
  clock.textContent = mmss(ms);
  if (ms >= MAX_TAKE) stopRec();
}
const CAM_ERR = { NotAllowedError: 'Камерата не е разрешена.', NotFoundError: 'Няма камера.', NotReadableError: 'Камерата е заета от друга програма.', OverconstrainedError: 'Камерата не става.', SecurityError: 'Камерата иска защитена връзка (https).' };
camSw.addEventListener('change', async () => {
  if (!camSw.checked) {
    stopRec();
    mocap.stop();
    say.textContent = '';
    showCam();
    save();
    return;
  }
  stopPlay();
  pushUndo();
  say.textContent = '';
  showCam();
  try {
    await mocap.start(video, onFrame, (m) => { say.textContent = m; });
  } catch (e) {
    mocap.stop();
    camSw.checked = false;
    say.textContent = CAM_ERR[e?.name] || (navigator.mediaDevices ? 'Разпознаването не се зареди.' : 'Камерата иска защитена връзка (https).');
  }
  showCam();
});
function stopRec() {
  if (!recAt) return;
  recAt = 0;
  if (take.frames.length < 2) take = null;
  showCam();
}
recBtn.addEventListener('click', () => {
  if (recAt) return stopRec();
  take = { frames: [], ms: 0 };
  recAt = performance.now();
  clock.textContent = mmss(0);
  showCam();
});
function stopPlay() {
  if (!playing) return;
  cancelAnimationFrame(playing);
  playing = 0;
  save();
  showCam();
}
playBtn.addEventListener('click', () => {
  if (playing) return stopPlay();
  pushUndo();
  const read = mocap.reader();
  const t0 = performance.now();
  let k = 0;
  const step = () => {
    const t = performance.now() - t0;
    let d = null;
    for (; k < take.frames.length && take.frames[k].t <= t; k++) d = read(take.frames[k].raw, take.frames[k].t) ?? d;
    if (d) drive(d);
    clock.textContent = `${mmss(Math.min(t, take.ms))} / ${mmss(take.ms)}`;
    if (t < take.ms) playing = requestAnimationFrame(step);
    else { playing = 1; stopPlay(); }
  };
  playing = requestAnimationFrame(step);
  showCam();
});
showCam();
// A take as a file: to replay it later, or the same movement again after a change.
saveBtn.addEventListener('click', () => {
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ habitus: 1, frames: take.frames })], { type: 'application/json' }));
  a.download = `habitus-take-${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
const nums = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);
const isTake = (x) =>
  x?.habitus === 1 && Array.isArray(x.frames) && x.frames.length > 1 &&
  x.frames.every((f) => Number.isFinite(f?.t) && Array.isArray(f.raw?.body) && f.raw.body.length === 33 && f.raw.body.every((l) => nums(l, 6)) &&
    Array.isArray(f.raw.hands) && f.raw.hands.every((h) => nums(h?.at, 2) && Array.isArray(h.points) && h.points.length === 21 && h.points.every((q) => nums(q, 3))));
loadBtn.addEventListener('click', () => takeFile.click());
takeFile.addEventListener('change', async () => {
  const file = takeFile.files[0];
  takeFile.value = '';
  if (!file) return;
  stopPlay();
  let x = null;
  try { if (file.size < 50e6) x = JSON.parse(await file.text()); } catch { /* not JSON: said below */ }
  if (isTake(x)) {
    const frames = x.frames.sort((a, b) => a.t - b.t);
    take = { frames, ms: frames.at(-1).t };
    if (!camSw.checked) say.textContent = '';
  } else say.textContent = 'Файлът не е запис от тази страница.';
  showCam();
});

// ---- inputs: the edited value wins, fit() moves the others into the realistic window ----
// ---- smooth changes: a new pose is reached joint by joint, not jumped to ----
/** Speeding up and slowing down as a practised movement does (minimum jerk, Flash and Hogan 1985). */
function jerk(u) { return u * u * u * (10 - 15 * u + 6 * u * u); }
const posesNow = () => Object.fromEntries(SEXES.map((s) => [s, getPose(bodies[s].rig, vals[s].h / 100)]));
const I4 = [0, 0, 0, 1];
/** The largest turn of any joint between two poses, radians. */
const gap = (A, B) => Math.max(...BONES.map(([n]) => {
  const a = A?.q?.[n] ?? I4;
  const c = B?.q?.[n] ?? I4;
  return 2 * Math.acos(Math.min(1, Math.abs(a[0] * c[0] + a[1] * c[1] + a[2] * c[2] + a[3] * c[3])));
}));
/** Each body glides from the pose it showed (was) to its pose now; hang: sex → bar height it is coming down from. */
function glideFrom(was, hang) {
  if (reduce) return;
  const t0 = performance.now();
  for (const s of SEXES) {
    const turn = gap(was[s], bodies[s].pose);
    if (turn > 0.02) tweens.set(s, { from: was[s], t0, ms: 350 + 350 * Math.min(1, turn / Math.PI), hang: hang?.[s] });
  }
  request();
}
function landGlides() {
  for (const s of tweens.keys()) {
    const b = bodies[s];
    setPose(b.rig, b.pose, vals[s].h / 100);
    settleBody(b);
  }
  tweens.clear();
}

// ---- exercises: FORTIVS Gladiator's catalogue, looped on both bodies, with the muscles they work and what to watch for ----
const cues = $('cues');
cues.open = matchMedia('(min-width: 600px)').matches; // on a phone the card opens on request
cues.addEventListener('toggle', request);
const BLEND = 0.6; // s from the pose before into the exercise
const METAL = new THREE.MeshStandardMaterial({ color: '#9ba1a9', metalness: 0.8, roughness: 0.32 });
const RUBBER = new THREE.MeshStandardMaterial({ color: '#25272c', roughness: 0.85 });
const PAD = new THREE.MeshStandardMaterial({ color: '#34373e', roughness: 0.7 });
const FRAME = new THREE.MeshStandardMaterial({ color: '#5d636c', metalness: 0.5, roughness: 0.5 });
const BAND = new THREE.MeshStandardMaterial({ color: '#4f8f5a', roughness: 0.6 });
const CABLE = new THREE.MeshStandardMaterial({ color: '#2b2d31', roughness: 0.5 });
const BALL = new THREE.MeshStandardMaterial({ color: '#7a5a43', roughness: 0.75 });
const SWISS = new THREE.MeshStandardMaterial({ color: '#6f8fb3', roughness: 0.55 });
const WALL = new THREE.MeshStandardMaterial({ color: '#c9c8c2', roughness: 0.9 });
const UP = new THREE.Vector3(0, 1, 0);
const BOX = new THREE.BoxGeometry(1, 1, 1);
const ROD = new THREE.CylinderGeometry(1, 1, 1, 20); // radius 1, height 1, along y
const BALLG = new THREE.SphereGeometry(1, 24, 16);
const part = (geo, mat, sx = 1, sy = 1, sz = 1) => {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.castShadow = m.receiveShadow = true;
  return m;
};
const cyl = (r, h, mat, y = 0) => {
  const m = part(ROD, mat, r, h, r);
  m.position.y = y;
  return m;
};
/** A rod from a to b (body space) of radius r. */
function span(o, a, b, r) {
  const d = b.clone().sub(a);
  o.position.copy(a).addScaledVector(d, 0.5);
  o.scale.set(r, Math.max(d.length(), 1e-4), r);
  o.quaternion.setFromUnitVectors(UP, d.normalize());
}
// Vertices by the bone that moves them most: the parts props are placed under.
const DOM = new Uint8Array(D.n);
for (let v = 0; v < D.n; v++) {
  let k = v * 4;
  for (let j = k + 1; j < v * 4 + 4; j++) if (D.skin.weight[j] > D.skin.weight[k]) k = j;
  DOM[v] = D.skin.index[k];
}
const PARTS = { hips: ['hips'], chest: ['chest', 'spine'], spine: ['spine', 'chest'], torso: ['hips', 'spine', 'chest'], feet: ['foot.L', 'foot.R'], 'foot.L': ['foot.L'], 'foot.R': ['foot.R'], hands: ['hand.L', 'hand.R'], 'hand.R': ['hand.R'], upperarm: ['upperarm.L', 'upperarm.R'], shin: ['shin.L', 'shin.R'], thigh: ['thigh.L', 'thigh.R'] };
const partVerts = {};
const vertsOf = (name) => (partVerts[name] ??= (() => {
  const want = new Set(PARTS[name].map((n) => BI[n]));
  const out = [];
  for (let v = 0; v < D.n; v++) if (want.has(DOM[v])) out.push(v);
  return out;
})());
/** Bounds of a part on the posed body (body space). */
function bounds(b, name) {
  const P = b.rig.posed;
  const o = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const v of vertsOf(name)) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    if (x < o.x0) o.x0 = x; if (x > o.x1) o.x1 = x;
    if (y < o.y0) o.y0 = y; if (y > o.y1) o.y1 = y;
    if (z < o.z0) o.z0 = z; if (z > o.z1) o.z1 = z;
  }
  return o;
}
const at = (b, j) => b.mesh.worldToLocal(jointWorld(b.rig, JI[j], new THREE.Vector3()));
const mid = (rig, out) => grip(rig, 'L', out).add(grip(rig, 'R', new THREE.Vector3())).multiplyScalar(0.5);
const from = (b, side) => (side === 'mid' ? mid(b.rig, new THREE.Vector3()) : side.startsWith('foot') ? at(b, `ankle.${side.slice(-1)}`) : grip(b.rig, side, new THREE.Vector3()));

// What an exercise is done with and on. make() builds it; static ones are placed once from key q.at (setUp), the rest every frame.
const PROPS = {
  bar: {
    make: (q) => {
      const L = q.len ?? 2.2;
      const sl = Math.min(0.44, L * 0.2);
      const plates = q.plates ? [cyl(0.225, 0.11, RUBBER, L / 2 - sl + 0.07), cyl(0.225, 0.11, RUBBER, -(L / 2 - sl + 0.07))] : [];
      const g = new THREE.Group().add(cyl(0.014, L - 2 * sl, METAL), cyl(0.025, sl, METAL, L / 2 - sl / 2), cyl(0.025, sl, METAL, -(L / 2 - sl / 2)), ...plates);
      g.userData.plates = plates;
      return g;
    },
    place: (o, b, m, set) => {
      const L = grip(b.rig, 'L', new THREE.Vector3());
      const R = grip(b.rig, 'R', new THREE.Vector3());
      o.position.copy(L).add(R).multiplyScalar(0.5);
      o.quaternion.setFromUnitVectors(UP, L.sub(R).normalize());
      const r = m.rests ? Math.max(0.1, set.low) : 0.225; // a bar put down on the floor between reps: plates as tall as it lies low
      for (const p of o.userData.plates) p.scale.set(r, 0.11, r);
    },
  },
  bell: {
    make: () => new THREE.Group().add(cyl(0.016, 0.2, METAL), cyl(0.055, 0.06, RUBBER, 0.12), cyl(0.055, 0.06, RUBBER, -0.12)),
    place: (o, b, m, set, q) => {
      o.position.copy(from(b, q.side));
      if (q.side === 'mid') { o.quaternion.identity(); return; } // one weight held upright in both hands
      const a = (j) => at(b, `${j}.${q.side}`);
      o.quaternion.setFromUnitVectors(UP, a('index0').sub(a('pinky0')).normalize()); // across the palm
    },
  },
  kb: {
    make: () => {
      const g = new THREE.Group().add(part(BALLG, RUBBER, 0.085, 0.085, 0.085), cyl(0.01, 0.1, METAL, 0.06));
      g.children[0].position.y = -0.11;
      return g;
    },
    place: (o, b, m, set, q) => o.position.copy(from(b, q.side)),
  },
  ball: {
    make: (q) => part(BALLG, BALL, q.r ?? 0.11, q.r ?? 0.11, q.r ?? 0.11),
    place: (o, b) => o.position.copy(mid(b.rig, new THREE.Vector3())),
  },
  line: {
    make: (q) => part(ROD, q.band ? BAND : CABLE),
    place: (o, b, m, set, q) => span(o, from(b, q.from ?? 'mid'), new THREE.Vector3(...q.to).multiplyScalar(b.rig.scale).add(set.base), q.band ? 0.01 : 0.008), // thicker than life, to be seen
  },
  landmine: {
    make: () => part(ROD, METAL),
    place: (o, b, m, set) => span(o, new THREE.Vector3(0, 0.03, 1.75 * b.rig.scale).add(set.base), mid(b.rig, new THREE.Vector3()), 0.025),
  },
  platform: {
    make: () => part(BOX, PAD, 0.6, 0.04, 0.5),
    place: (o, b) => {
      const n = new THREE.Vector3(0, 0.66, 0.74).normalize(); // the sled's travel
      o.position.copy(at(b, 'ankle.L')).add(at(b, 'ankle.R')).multiplyScalar(0.5).addScaledVector(n, 0.08 * b.rig.scale);
      o.quaternion.setFromUnitVectors(UP, n);
    },
  },
  swiss: {
    make: () => part(BALLG, SWISS),
    place: (o, b, m, set, q) => {
      const p = bounds(b, q.under);
      const r = Math.max(0.2, p.y0 / 2);
      o.scale.setScalar(r);
      o.position.set((p.x0 + p.x1) / 2, r, (p.z0 + p.z1) / 2);
    },
  },
  // Static: placed under or beside the body as it is at key q.at.
  box: {
    make: () => part(BOX, PAD),
    fit: (o, b, m, set, q) => {
      const p = bounds(b, q.under);
      const h = Math.max(0.02, p.y0);
      const [w, d] = q.size ?? [0.4, 0.4];
      o.scale.set(Math.max(w, p.x1 - p.x0 + 0.06), h, Math.max(d, q.under === 'hips' ? 0 : p.z1 - p.z0 + 0.06));
      o.position.set((p.x0 + p.x1) / 2, h / 2, (p.z0 + p.z1) / 2);
    },
  },
  bench: {
    make: () => part(BOX, PAD),
    fit: (o, b) => {
      const p = bounds(b, 'torso');
      o.scale.set(0.3, Math.max(0.02, p.y0), 1.2);
      o.position.set(b.rig.bones[0].position.x, p.y0 / 2, (p.z0 + p.z1) / 2 - 0.1);
    },
  },
  pad: {
    make: (q) => new THREE.Group().add(part(BOX, q.wall ? WALL : PAD), cyl(0.03, 1, FRAME)),
    fit: (o, b, m, set, q) => {
      const arm = q.under === 'upperarm'; // a preacher pad under both upper arms, else a backrest along the trunk
      const two = (j) => at(b, `${j}.L`).add(at(b, `${j}.R`)).multiplyScalar(0.5);
      const H = arm ? two('shoulder') : at(b, 'hips');
      const N = arm ? two('elbow') : at(b, 'neck');
      const u = N.clone().sub(H);
      const len = u.length() + 0.12;
      u.normalize();
      const n = new THREE.Vector3(0, u.z, -u.y).normalize().multiplyScalar(q.side === 'front' || arm ? -1 : 1); // toward the back (or chest); the back of the arms
      let off = 0;
      const P = b.rig.posed;
      for (const v of vertsOf(arm ? 'upperarm' : 'torso')) off = Math.max(off, (P[v * 3] - H.x) * n.x + (P[v * 3 + 1] - H.y) * n.y + (P[v * 3 + 2] - H.z) * n.z);
      const [slab, post] = o.children;
      if (q.wall) {
        slab.scale.set(1.4, 2.2, 0.06);
        slab.position.set(H.x, 1.1, H.z + n.z * (off + 0.03));
        post.visible = false;
        return;
      }
      const p = arm && bounds(b, 'upperarm');
      slab.scale.set(arm ? p.x1 - p.x0 + 0.04 : 0.34, len, 0.07);
      slab.position.copy(H).addScaledVector(u, len * 0.42).addScaledVector(n, off + 0.035);
      slab.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
      slab.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0).applyQuaternion(slab.quaternion), u));
      const foot = slab.position.clone().addScaledVector(u, arm ? len * 0.45 : 0); // under a preacher pad the post stands past the elbows, between the knees
      post.visible = foot.y > 0.1;
      span(post, new THREE.Vector3(foot.x, 0, foot.z), foot, 0.03);
    },
  },
  rack: {
    make: () => {
      const g = new THREE.Group().add(cyl(0.016, 1.3, METAL), cyl(0.025, 1, FRAME), cyl(0.025, 1, FRAME)); // a pull-up bar on two posts
      g.children[0].rotation.z = Math.PI / 2;
      return g;
    },
    fit: (o, b, m, set) => {
      const [top, ...posts] = o.children;
      o.position.set(set.bar.x, 0, set.bar.z);
      top.position.y = set.bar.y;
      posts.forEach((p, k) => { p.scale.y = set.bar.y; p.position.set(k ? -0.65 : 0.65, set.bar.y / 2, 0); });
    },
  },
  bars: {
    make: () => new THREE.Group().add(...[0, 1].flatMap(() => [cyl(0.02, 0.7, METAL), cyl(0.025, 1, FRAME)])),
    fit: (o, b, m, set) => {
      const y = set.bar.y;
      const hands = [grip(b.rig, 'L', new THREE.Vector3()), grip(b.rig, 'R', new THREE.Vector3())];
      hands.forEach((h, k) => {
        const [rail, post] = o.children.slice(k * 2, k * 2 + 2);
        rail.rotation.x = Math.PI / 2;
        rail.position.set(h.x, y, h.z);
        post.scale.y = y;
        post.position.set(h.x, y / 2, h.z - 0.3);
      });
    },
  },
  stack: {
    make: () => part(BOX, FRAME),
    fit: (o, b, m, set, q) => {
      const a = new THREE.Vector3(...q.to).multiplyScalar(b.rig.scale).add(set.base);
      const h = Math.max(a.y + 0.15, 1.9);
      const out = new THREE.Vector3(a.x, 0, a.z).sub(new THREE.Vector3(set.base.x, 0, set.base.z)).normalize().multiplyScalar(0.12);
      o.scale.set(0.3, h, 0.18);
      o.position.set(a.x + out.x, h / 2, a.z + out.z);
    },
  },
  roller: {
    make: (q) => {
      const r = cyl(0.075, 0.9, SWISS);
      r.rotation[q.along === 'z' ? 'x' : 'z'] = Math.PI / 2; // across the body
      return new THREE.Group().add(r);
    },
    fit: (o, b, m, set, q) => {
      const p = bounds(b, q.under ?? 'torso');
      o.position.set((p.x0 + p.x1) / 2, 0.075, (p.z0 + p.z1) / 2);
    },
  },
  sled: {
    make: () => part(BOX, FRAME),
    fit: (o, b) => {
      const h = mid(b.rig, new THREE.Vector3());
      o.scale.set(0.6, Math.max(0.3, h.y), 0.5);
      o.position.set(h.x, Math.max(0.3, h.y) / 2, h.z + 0.3);
    },
  },
};
const fixOf = (b, m, set, air = 0) => ({ lo: m.fix ? set.lo : undefined, up: ((m.up ?? 0) + air) * b.rig.scale });
/** What an exercise needs from a body, once: steady framing, how low the bar comes, the floor it is held at, where the gear stands. */
function setUp(b, m) {
  const set = { reach: 0, height: 0, low: Infinity, lo: Infinity, bar: null, base: new THREE.Vector3(b.rig.rest[0].x, 0, b.rig.rest[0].z) }; // base: under the pelvis at rest, where gear anchors are measured from
  const pose = (i, fix, hang) => {
    perform(b.rig, moveAt({ ...m, cycle: [[i, 1]] }, 0));
    return settle(b.rig, b.rest, D.skin.index, D.skin.weight, hang, 1, fix);
  };
  m.keys.forEach((_, i) => (set.lo = Math.min(set.lo, pose(i).lo)));
  let hang = -Infinity;
  m.keys.forEach((key, i) => {
    const e = pose(i, fixOf(b, m, set, key.air));
    set.reach = Math.max(set.reach, e.reach);
    set.height = Math.max(set.height, e.height);
    const g = mid(b.rig, new THREE.Vector3());
    set.low = Math.min(set.low, g.y);
    if (m.ground === 'hang' && g.y > hang) { hang = g.y; set.bar = g; } // the highest the hands come over the lowest point: the feet clear the floor in every key
  });
  if (set.bar) set.bar.y += 0.12 * b.rig.scale;
  // Static gear, from the key it is set up for.
  set.fit = m.props.map((q, j) => (PROPS[q.kind]?.fit ? j : -1)).filter((j) => j >= 0);
  for (const j of set.fit) {
    const q = m.props[j];
    const i = Math.min(q.at ?? 0, m.keys.length - 1);
    pose(i, fixOf(b, m, set, m.keys[i].air), set.bar?.y);
    PROPS[q.kind].fit(b.props[j], b, m, set, q);
  }
  if (m.props.some((q) => q.kind === 'bar' || q.kind === 'bench' || q.kind === 'landmine')) set.reach = Math.max(set.reach, 1.1);
  for (const q of m.props) if (q.kind === 'stack') set.reach = Math.max(set.reach, Math.max(Math.abs(q.to[0]), Math.abs(q.to[2])) * b.rig.scale + 0.3); // the weight stacks beside or before the body, in either view
  if (set.bar) {
    set.reach = Math.max(set.reach, 0.7);
    set.height = Math.max(set.height, set.bar.y + 0.1);
  }
  return set;
}
function placeProps(b, m, set) {
  m.props.forEach((q, j) => PROPS[q.kind]?.place?.(b.props[j], b, m, set, q));
}
function dropProps(b) {
  for (const o of b.props ?? []) b.pivot.remove(o);
  b.props = [];
}
function stepMove() {
  const t = (performance.now() - moving.t0) / 1000;
  const { m } = moving;
  const p = moveAt(m, t);
  const f = reduce ? 1 : jerk(Math.min(1, t / BLEND));
  for (const s of SEXES) {
    const b = bodies[s];
    const h = vals[s].h / 100;
    if (!moving.set[s]) {
      dropProps(b);
      b.props = m.props.map((q) => PROPS[q.kind]?.make(q) ?? new THREE.Group());
      for (const o of b.props) b.pivot.add(o);
      moving.set[s] = setUp(b, m);
    }
    const set = moving.set[s];
    perform(b.rig, p);
    if (f < 1) tweenPose(b.rig, moving.from[s], getPose(b.rig, h), f, h);
    settle(b.rig, b.rest, D.skin.index, D.skin.weight, set.bar?.y, f, fixOf(b, m, set, p.air));
    b.reach = set.reach;
    b.height = set.height;
    b.pickDirty = true;
    placeProps(b, m, set);
  }
  request();
  moving.raf = requestAnimationFrame(stepMove);
}
const muscleNames = (ids) => ids.map((id) => MUSCLES[id]).filter(Boolean).join(', ');
function startMove(m) {
  const from = posesNow();
  stopPlay();
  if (camSw.checked) { camSw.checked = false; camSw.dispatchEvent(new Event('change')); }
  stopMove(false);
  landGlides();
  moving = { m, t0: performance.now(), set: {}, from };
  for (const s of SEXES) {
    bodies[s].worked = null;
    paint(bodies[s]);
  }
  $('legend').hidden = true; // the colours are the muscles now, not the fat
  for (const li of picks.children) li.firstChild.setAttribute('aria-pressed', String(li.dataset.id === m.id));
  $('cuename').textContent = m.name;
  $('cuemain').textContent = muscleNames(m.muscles.main);
  $('cuehelp').textContent = muscleNames(m.muscles.help);
  $('cuehelp').parentElement.hidden = !m.muscles.help.length;
  $('cueeq').textContent = m.eq;
  $('cuelist').replaceChildren(...m.cues.map((c) => Object.assign(document.createElement('li'), { textContent: c })));
  cues.hidden = false;
  stopBtn.hidden = false;
  viewBtns.find((x) => +x.dataset.yaw === m.view)?.click();
  showSkel();
  moving.raf = requestAnimationFrame(stepMove);
}
/** The exercise ends; the bodies go back to their poses, gliding unless back is false (another change follows at once). */
function stopMove(back = true) {
  if (!moving) return;
  const was = posesNow();
  const { m, set } = moving;
  cancelAnimationFrame(moving.raf);
  moving = null;
  for (const s of SEXES) {
    const b = bodies[s];
    dropProps(b);
    setPose(b.rig, b.pose, vals[s].h / 100);
    settleBody(b);
    b.worked = null;
    paint(b);
  }
  $('legend').hidden = !view.fat;
  for (const li of picks.children) li.firstChild.setAttribute('aria-pressed', 'false');
  cues.hidden = true;
  stopBtn.hidden = true;
  if (back) glideFrom(was, m.ground === 'hang' ? Object.fromEntries(SEXES.map((s) => [s, set[s]?.bar?.y])) : null);
  showSkel();
  request();
}

// The picker: search, a muscle group, the list. Basic lifts first, then the catalogue in its order.
const BASICS = ['back-squat', 'deadlift', 'barbell-bench-press', 'overhead-press', 'barbell-row', 'pull-up', 'push-up', 'walking-lunge', 'dumbbell-curl', 'lateral-raise', 'plank', 'treadmill-running'];
const GROUPS = [
  ['Всички', () => true],
  ['Гърди', (e) => e.pri.includes('chest')],
  ['Гръб', (e) => e.pri.some((m) => ['lats', 'traps', 'lower_back'].includes(m))],
  ['Рамене', (e) => e.pri.some((m) => m.endsWith('_delts'))],
  ['Ръце', (e) => e.pri.some((m) => ['biceps', 'triceps', 'forearms'].includes(m))],
  ['Крака', (e) => e.pri.some((m) => ['quads', 'hamstrings', 'adductors', 'calves'].includes(m))],
  ['Седалище', (e) => e.pri.includes('glutes')],
  ['Корем', (e) => e.pri.some((m) => m === 'abs' || m === 'obliques')],
  ['Кардио', (e) => e.d === 'cardio'],
  ['Разтягане', (e) => e.d === 'stretch'],
];
const BG_EQ = { Barbell: 'щанга', Dumbbell: 'дъмбели', Cable: 'скрипец', Machine: 'машина', Kettlebell: 'пудовка', Band: 'ластик', Smith: 'Смит машина', 'Medicine Ball': 'медицинска топка', 'Foam Roller': 'фоумролер', 'Exercise Ball': 'фитнес топка', Sled: 'шейна', 'EZ Bar': 'EZ лост', Lever: 'лостова машина', Other: 'уред', Bodyweight: 'собствено тегло' };
const find = $('find');
const picker = $('picker');
const picks = $('picks');
const groupsBox = $('groups');
const stopBtn = $('stopmove');
let catalogue = [];
let group = 0;
const norm = (x) => ` ${x.toLocaleLowerCase('bg').replace(/[^\p{L}\p{N}]+/gu, ' ')}`; // words, each after a space: a search word matches from a word's start
function filterPicks() {
  const words = norm(find.value).split(' ').filter(Boolean).map((w) => ` ${w}`);
  let n = 0;
  for (const li of picks.children) {
    const e = li.ex;
    const show = GROUPS[group][1](e) && words.every((w) => li.text.includes(w));
    li.hidden = !show;
    n += show;
  }
  $('pickcount').textContent = n === catalogue.length ? `${n} упражнения` : `${n} от ${catalogue.length}`;
}
function openPicker(open) {
  picker.hidden = !open;
  find.setAttribute('aria-expanded', String(open));
  if (open) cues.hidden = true;
  else if (moving) cues.hidden = false;
}
GROUPS.forEach(([name], k) => {
  const btn = Object.assign(document.createElement('button'), { type: 'button', textContent: name });
  btn.setAttribute('aria-pressed', String(k === 0));
  btn.addEventListener('click', () => {
    group = k;
    for (const x of groupsBox.children) x.setAttribute('aria-pressed', String(x === btn));
    filterPicks();
  });
  groupsBox.append(btn);
});
find.addEventListener('focus', () => openPicker(true));
find.addEventListener('input', () => { openPicker(true); filterPicks(); });
find.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { openPicker(false); find.blur(); }
  if (e.key === 'ArrowDown') { e.preventDefault(); [...picks.children].find((li) => !li.hidden)?.firstChild.focus(); }
});
picker.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { openPicker(false); find.focus(); }
});
$('pickclose').addEventListener('click', () => openPicker(false));
canvas.addEventListener('pointerdown', () => openPicker(false));
stopBtn.addEventListener('click', () => stopMove());
fetch('exercises.json').then((r) => r.json()).then((E) => {
  const first = BASICS.map((id) => E.find((e) => e.id === id)).filter(Boolean);
  catalogue = [...first, ...E.filter((e) => !BASICS.includes(e.id))];
  picks.replaceChildren(...catalogue.map((e) => {
    const li = document.createElement('li');
    li.dataset.id = e.id;
    li.ex = e;
    const eq = BG_EQ[e.eq] ?? '';
    const main = muscleNames(e.pri.slice(0, 2));
    li.text = norm([e.bg, e.en, eq, muscleNames(e.pri), muscleNames(e.sec)].join(' '));
    const btn = Object.assign(document.createElement('button'), { type: 'button' });
    btn.setAttribute('aria-pressed', 'false');
    btn.append(Object.assign(document.createElement('span'), { className: 'nm', textContent: e.bg }), Object.assign(document.createElement('span'), { className: 'sub', textContent: [eq, main].filter(Boolean).join(' · ') }));
    btn.addEventListener('click', () => {
      if (moving?.m.id === e.id) return stopMove();
      startMove(drill(e));
      openPicker(false);
    });
    li.append(btn);
    return li;
  }));
  find.placeholder = `Търси от ${catalogue.length} упражнения`;
  filterPicks();
}).catch(() => { find.placeholder = 'Упражненията не се заредиха'; });

const fmtIn = (x) => String(x).replace('.', ',');
const KEYS = ['h', 'w', 'bf'];
const ui = {};
const pct = (x, [lo, hi]) => `${((x - lo) / (hi - lo)) * 100}%`;

function edit(sex, key, x, from) {
  if (!Number.isFinite(x)) return;
  const dropped = key === 'bf' && from !== 'tape' && NAVY[sex].some((k) => cms[sex][k]); // they would set it back
  if (dropped) for (const k of NAVY[sex]) delete cms[sex][k];
  const want = { ...vals[sex], [key]: x };
  const v = (vals[sex] = fit(sex, want, key));
  const L = LIMITS[sex];
  const h2 = (v.h / 100) ** 2;
  const wWin = [Math.max(L.w[0], L.bmi[0] * h2), Math.min(L.w[1], L.bmi[1] * h2)];
  why[sex] =
    key === 'w' && v.w !== Math.round(x * 2) / 2
      ? `При ${fN.format(v.h)} cm реалистичното тегло е ${fN.format(Math.ceil(wWin[0] * 2) / 2)}–${fN.format(Math.floor(wWin[1] * 2) / 2)} kg (ИТМ ${L.bmi[0]}–${L.bmi[1]}).`
      : v.bf !== want.bf && key === 'w'
        ? `Мазнините станаха ${fN.format(v.bf)} %: при това тегло ${v.bf > want.bf ? 'по-малко мазнини значи повече мускули, отколкото е реалистично' : 'повече мазнини значи по-малко мускули, отколкото е реалистично'}.`
        : v.w !== want.w && key !== 'w'
          ? `Теглото стана ${fN.format(v.w)} kg: ${v.w > want.w ? 'по-леко' : 'по-тежко'} тяло при тези ръст и мазнини не е реалистично.`
          : dropped
            ? 'Въведените обиколки са изчистени: процентът мазнини вече е зададен ръчно.'
            : '';
  for (const k of KEYS) {
    const { num, rng } = ui[sex][k];
    if (from !== num) num.value = fmtIn(v[k]);
    rng.value = v[k]; // also snaps a dragged thumb back to the limit
    rng.style.setProperty('--p', pct(v[k], L[k]));
    if (((k !== key && v[k] !== want[k]) || (from === 'tape' && k === 'bf')) && !reduce) { num.classList.remove('nudge'); void num.offsetWidth; num.classList.add('nudge'); }
  }
  // The weight track greys out what no realistic body of this height weighs.
  ui[sex].w.rng.style.setProperty('--a', pct(wWin[0], L.w));
  ui[sex].w.rng.style.setProperty('--b', pct(wWin[1], L.w));
  dirty.add(sex);
  save();
  request();
}

for (const sex of SEXES) {
  ui[sex] = {};
  for (const key of KEYS) {
    const id = `${KEY[sex]}-${key}`;
    const num = $(id);
    const rng = $(`${id}-r`);
    ui[sex][key] = { num, rng };
    const [lo, hi] = LIMITS[sex][key];
    rng.min = lo;
    rng.max = hi;
    rng.addEventListener('input', () => edit(sex, key, +rng.value, rng));
    num.addEventListener('input', () => {
      const x = parseFloat(num.value.replace(',', '.'));
      if (x >= lo && x <= hi) edit(sex, key, x, num);
    });
    num.addEventListener('change', () => edit(sex, key, parseFloat(num.value.replace(',', '.')), null));
    num.addEventListener('blur', () => { num.value = fmtIn(vals[sex][key]); });
  }
  edit(sex, 'w', vals[sex].w, null);
}
for (const btn of document.querySelectorAll('[data-reset]')) {
  btn.addEventListener('click', () => {
    const s = btn.dataset.reset;
    vals[s] = { ...DEFAULTS[s] };
    cms[s] = {};
    edit(s, 'w', DEFAULTS[s].w, null);
  });
}
request();
