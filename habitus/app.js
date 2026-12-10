import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { decode, makeModel, solve, measure, fit, LIMITS, REGIONS, JOINTS } from './shape.js';
import { makeRig, setRest, getPose, setPose, jointWorld, dragStart, dragTo, applyPose, setHand, track, finish, HANDLES, SEGMENTS, FINGER_JOINT, JI } from './rig.js';
import * as mocap from './mocap.js';

const $ = (id) => document.getElementById(id);
const f0 = new Intl.NumberFormat('bg-BG', { maximumFractionDigits: 0 });
const f1 = new Intl.NumberFormat('bg-BG', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fN = new Intl.NumberFormat('bg-BG', { maximumFractionDigits: 1 });
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const SEXES = ['male', 'female'];
const KEY = { male: 'm', female: 'f' };
const DEFAULTS = { male: { h: 178, w: 78, bf: 19 }, female: { h: 165, w: 62, bf: 30 } }; // ≈ population-typical at 30 (Gallagher 2000)
const COLOR = { male: '#3a76db', female: '#e0679e' };
// ACE categories: [upper bound (exclusive), label].
const ACE = {
  male: [[6, 'есенциални'], [14, 'атлетично'], [18, 'във форма'], [25, 'средно'], [Infinity, 'затлъстяване']],
  female: [[14, 'есенциални'], [21, 'атлетично'], [25, 'във форма'], [32, 'средно'], [Infinity, 'затлъстяване']],
};
const HEAT_MAX = 4; // cm at the crimson end of the scale
const HEAT = ['#ffe066', '#ffa21f', '#f2542d', '#b0173a'].map((c) => new THREE.Color(c));
const WHITE = new THREE.Color('#ffffff');
const STORE = 'habitus:v1';
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- state (remembered per viewer) ----
let saved = {};
try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { /* private mode */ }
const vals = {};
for (const s of SEXES) vals[s] = fit(s, { ...DEFAULTS[s], ...(saved[s] || {}) }, 'w');
const why = { male: '', female: '' }; // why the last edit moved another value
const view = { yaw: 0, yawTo: null, pitch: 0.06, zoom: 1, pan: { x: 0, y: 0 }, focus: null, fat: !!saved.fat, skel: !!saved.skel, link: saved.link !== false, drag: null };
const bodies = {};
const save = () => {
  try {
    localStorage.setItem(STORE, JSON.stringify({ ...vals, fat: view.fat, skel: view.skel, link: view.link, pose: Object.fromEntries(SEXES.map((s) => [s, bodies[s]?.pose ?? null])) }));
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
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
const key = new THREE.DirectionalLight('#ffffff', 2.2);
key.position.set(-1.6, 4.2, 3.2);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -2.5, right: 2.5, top: 3, bottom: -1, near: 0.5, far: 12 });
key.shadow.radius = 6;
key.shadow.bias = -0.0004;
scene.add(key);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0.16 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const cam = new THREE.PerspectiveCamera(26, 1, 0.05, 60);
const camNow = { tx: 0, ty: 0.9, dist: 6 };
const material = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.52, metalness: 0, sheen: 0.35, sheenRoughness: 0.55, sheenColor: new THREE.Color('#ffffff') });
const pickMat = new THREE.MeshBasicMaterial();

let raf = 0;
const request = () => { if (!raf) raf = requestAnimationFrame(frame); };
const dirty = new Set(SEXES);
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
  mesh.castShadow = true;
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
  const base = new THREE.Color(COLOR[sex]);
  // Under the fat map the body goes to a light tint of its colour, so the heat
  // runs cool → warm through near-white instead of muddying blue into yellow.
  bodies[sex] = { sex, g, mesh, pivot, rig, pick, pose: saved.pose?.[sex] ?? null, model: makeModel(D, sex), base, tint: base.clone().lerp(WHITE, 0.5), thick: null, rest: null, reach: 0.6, height: 1.7 };
}
status.hidden = true;

// ---- per-body rebuild ----
function rebuild(b) {
  const v = vals[b.sex];
  const r = solve(b.model, v.h, v.w, v.bf);
  const pos = b.g.attributes.position;
  pos.array.set(r.pos);
  pos.needsUpdate = true;
  b.g.computeVertexNormals();
  b.thick = r.thick;
  b.rest = r.pos;
  setRest(b.rig, r.joints, r.pos, D.skin.index, D.skin.weight);
  setPose(b.rig, b.pose, v.h / 100);
  settleBody(b);
  paint(b);
  readout(b, r);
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
function paint(b) {
  const c = b.g.attributes.color.array;
  const { r, g, b: bl } = view.fat ? b.tint : b.base;
  for (let i = 0; i < D.n; i++) {
    let cr = r, cg = g, cb = bl;
    if (view.fat) {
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
  const t = measure(r.pos, D.tris, b.sex);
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
  // Keep the bodies clear of the control bar (top) and legend (bottom).
  const top = bar.offsetHeight + 20; // the bar wraps to two rows on the narrowest phones
  const bottom = view.fat ? 96 : 28;
  const usable = Math.max(80, h - top - bottom);
  let dist = Math.max((height * h) / (2 * tan * usable), ((right - left) * 1.04) / (2 * tan * (w / h)));
  dist /= view.zoom;
  const px = (2 * dist * tan) / h; // world metres per pixel at the bodies' plane
  return { tx: cx + view.pan.x, ty: height / 2 + ((top - bottom) / 2) * px + view.pan.y, dist };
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
    for (const s of dirty) rebuild(bodies[s]);
    dirty.clear();
  }
  let more = false;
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
  renderer.render(scene, cam);
  drawSkeleton();
  syncViews();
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
      ink.fillStyle = hot ? COLOR[s] : '#ffffff';
      ink.fill();
      ink.lineWidth = 2;
      ink.strokeStyle = 'rgba(12,13,15,.7)';
      ink.stroke();
    }
  }
}

/** The draggable joint under the pointer, if the skeleton is showing. */
function jointAt(e) {
  if (!view.skel || live()) return null; // the camera or a take has the pose
  const r = canvas.getBoundingClientRect();
  const x = e.clientX - r.left;
  const y = e.clientY - r.top;
  const mouse = e.pointerType === 'mouse';
  let best = null;
  let bd = Infinity;
  for (const s of SEXES) {
    const P = screen[s];
    if (P) for (const j of HANDLES) {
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
    request();
    return;
  }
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
    const h = jointAt(e);
    if ((h && h.sex + h.j) !== (hover && hover.sex + hover.j)) {
      hover = h;
      canvas.style.cursor = h ? 'grab' : '';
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

// ---- posing: skeleton switch, presets, shared pose, undo ----
const hint = $('hint');
const skelBox = $('skel');
const linkBtn = $('link');
const posebar = $('posebar');
const undoBtn = $('undo');
const camSw = $('camera');
camSw.checked = false; // a reload may restore the box ticked; the camera starts only when asked
let playing = 0; // animation frame of a take being played
/** The camera or a take has the pose: joints cannot be dragged meanwhile. */
const live = () => camSw.checked || !!playing;
const undo = [];
function pushUndo() {
  undo.push(SEXES.map((s) => bodies[s].pose));
  if (undo.length > 40) undo.shift();
  undoBtn.disabled = false;
}
function showSkel() {
  canvas.classList.toggle('posing', view.skel && !live());
  posebar.hidden = !view.skel;
  hint.textContent = live() ? `Позата идва от ${playing ? 'записа' : 'камерата'} · влачи за завъртане` : view.skel ? 'Влачи бяла става · празно място върти · приближи ръка за пръстите' : 'Влачи за завъртане · клик върху тяло за отблизо';
  request();
}
skelBox.checked = view.skel;
linkBtn.setAttribute('aria-pressed', String(view.link));
showSkel();
skelBox.addEventListener('change', () => { view.skel = skelBox.checked; hover = null; showSkel(); save(); });
linkBtn.addEventListener('click', () => {
  view.link = !view.link;
  linkBtn.setAttribute('aria-pressed', String(view.link));
  if (view.link) { pushUndo(); posed(bodies[last]); }
  save();
});
for (const btn of document.querySelectorAll('[data-hands]')) {
  btn.addEventListener('click', () => {
    pushUndo();
    for (const s of view.focus ? [view.focus] : SEXES) {
      for (const side of ['L', 'R']) setHand(bodies[s].rig, side, btn.dataset.hands);
      posed(bodies[s]);
    }
    save();
  });
}
for (const btn of document.querySelectorAll('[data-pose]')) {
  btn.addEventListener('click', () => {
    pushUndo();
    // A focused body takes the pose alone (and shares it if linked); otherwise both do.
    for (const s of view.focus ? [view.focus] : SEXES) {
      applyPose(bodies[s].rig, btn.dataset.pose);
      posed(bodies[s]);
    }
    save();
  });
}
function undoPose() {
  const snap = undo.pop();
  if (!snap) return;
  SEXES.forEach((s, i) => {
    const b = bodies[s];
    b.pose = snap[i];
    setPose(b.rig, b.pose, vals[s].h / 100);
    settleBody(b);
  });
  undoBtn.disabled = !undo.length;
  save();
  request();
}
undoBtn.addEventListener('click', undoPose);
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
const clock = $('clock');
const MAX_TAKE = 60000; // ms
let take = null; // { frames: [{ t, d }], ms }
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
  mocapBox.hidden = !(camSw.checked || take || say.textContent);
  feed.hidden = !camSw.checked && !say.textContent;
  recBtn.disabled = !camSw.checked || !!playing;
  playBtn.disabled = !take || !!recAt;
  recBtn.setAttribute('aria-pressed', String(!!recAt));
  recBtn.lastChild.textContent = recAt ? 'Спри' : 'Запис';
  playBtn.setAttribute('aria-pressed', String(!!playing));
  playBtn.setAttribute('aria-label', playing ? 'Спри записа' : 'Пусни записа');
  if (!recAt && !playing) clock.textContent = take ? mmss(take.ms) : '';
  showSkel();
}
function onFrame(d, t) {
  if (!camSw.checked) return;
  say.textContent = d ? d.gestures.join(' · ') : 'Застани пред камерата';
  if (playing || !d) return;
  drive(d);
  if (!recAt) return;
  const ms = t - recAt;
  take.frames.push({ t: ms, d });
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
  const t0 = performance.now();
  let k = -1;
  const step = () => {
    const t = performance.now() - t0;
    let i = Math.max(k, 0);
    while (i < take.frames.length - 1 && take.frames[i + 1].t <= t) i++;
    if (i !== k) drive(take.frames[(k = i)].d);
    clock.textContent = `${mmss(Math.min(t, take.ms))} / ${mmss(take.ms)}`;
    if (t < take.ms) playing = requestAnimationFrame(step);
    else { playing = 1; stopPlay(); }
  };
  playing = requestAnimationFrame(step);
  showCam();
});

// ---- inputs: the edited value wins, fit() moves the others into the realistic window ----
const fmtIn = (x) => String(x).replace('.', ',');
const KEYS = ['h', 'w', 'bf'];
const ui = {};
const pct = (x, [lo, hi]) => `${((x - lo) / (hi - lo)) * 100}%`;

function edit(sex, key, x, from) {
  if (!Number.isFinite(x)) return;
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
          : '';
  for (const k of KEYS) {
    const { num, rng } = ui[sex][k];
    if (from !== num) num.value = fmtIn(v[k]);
    rng.value = v[k]; // also snaps a dragged thumb back to the limit
    rng.style.setProperty('--p', pct(v[k], L[k]));
    if (k !== key && v[k] !== want[k] && !reduce) { num.classList.remove('nudge'); void num.offsetWidth; num.classList.add('nudge'); }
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
    edit(s, 'w', DEFAULTS[s].w, null);
  });
}
request();
