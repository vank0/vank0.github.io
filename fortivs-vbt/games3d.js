// Fortivs-VBT-1 — 3D games. three.js r170, PBR + shadows + ACES tone mapping.
// Input: VL53L1X distance, firmware quaternion (tilt / heading / twist), earth-vertical
// linear acceleration, and angular speed derived client-side from consecutive quaternions.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
const DEG = Math.PI / 180, G = 9.81;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const wrapDeg = a => ((a % 360) + 540) % 360 - 180;

// =============================================================================
// Settings
// =============================================================================
const cfg = Object.assign({ minMm: 100, maxMm: 700, invert: false, flipX: false, flipY: false, kg: 60 },
  JSON.parse(localStorage.getItem('vbt-g3-cfg') || '{}'));
const best = JSON.parse(localStorage.getItem('vbt-g3-best') || '{}');
const saveCfg = () => localStorage.setItem('vbt-g3-cfg', JSON.stringify(cfg));
for (const k of ['minMm', 'maxMm', 'kg']) {
  $(k).value = cfg[k];
  $(k).addEventListener('change', e => { cfg[k] = Number(e.target.value) || cfg[k]; saveCfg(); });
}
for (const k of ['invert', 'flipX', 'flipY']) {
  $(k).checked = cfg[k];
  $(k).addEventListener('change', e => { cfg[k] = e.target.checked; saveCfg(); });
}

// =============================================================================
// Input: BLE device or mouse/keyboard simulation, unified behind ctl()
// =============================================================================
const inp = { ble: false, dist: null, lastValid: 0, q: [1, 0, 0, 0], prevQ: null, acc: 0, w: 0, vel: 0,
  hz: [], lastTs: null, prevDist: null, prevDistTs: null };
const cal = { ux: 0, uy: 0, head: 0, el: 0, axis: 'laser', q: [1, 0, 0, 0] };
const sim = { px: 0, py: 0, h: 0.5, prevH: 0.5, charging: false, charge: 0, ct: 0, burst: null };

// Rotate body vector v by unit quaternion q (body -> world, world Z up)
function rot([w, x, y, z], [vx, vy, vz]) {
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
}
function qmul([aw, ax, ay, az], [bw, bx, by, bz]) {
  return [aw * bw - ax * bx - ay * by - az * bz, aw * bx + ax * bw + ay * bz - az * by,
          aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw];
}
// World-up expressed in body frame (x, y components) — same as firmware's Mahony "v"
const upBody = ([w, x, y, z]) => [2 * (x * z - w * y), 2 * (w * x + y * z)];
function heading(q, axis) {
  const v = rot(q, axis === 'laser' ? [0, 0, 1] : [1, 0, 0]);
  return { head: Math.atan2(v[1], v[0]) / DEG, el: Math.asin(clamp(v[2], -1, 1)) / DEG };
}
// Swing-twist: rotation about the laser axis (body Z) relative to the calibrated pose
function twistDeg(q) {
  const [w, , , z] = qmul([cal.q[0], -cal.q[1], -cal.q[2], -cal.q[3]], q);
  return wrapDeg(2 * Math.atan2(z, w) / DEG);
}

function calibrate() {
  const q = inp.q;
  [cal.ux, cal.uy] = upBody(q);
  const L = rot(q, [0, 0, 1]);
  // Laser roughly horizontal => it is the pointer; otherwise aim with body X heading
  cal.axis = Math.hypot(L[0], L[1]) > 0.5 ? 'laser' : 'x';
  const h = heading(q, cal.axis);
  cal.head = h.head; cal.el = h.el; cal.q = q.slice();
}

function distMm() {
  if (!inp.ble) return cfg.minMm + sim.h * (cfg.maxMm - cfg.minMm);
  // ponytail: hold the last valid reading 400 ms, then report "no beam"
  return performance.now() - inp.lastValid < 400 ? inp.dist : null;
}

function ctl() {
  const fx = cfg.flipX ? -1 : 1, fy = cfg.flipY ? -1 : 1;
  if (!inp.ble) {
    return { tx: sim.px, ty: sim.py, aimX: sim.px * 20, aimY: -sim.py * 12, twist: sim.px * 180,
      h: sim.h, vel: inp.vel, acc: inp.acc, w: inp.w, ok: true };
  }
  const q = inp.q, [ux, uy] = upBody(q), hd = heading(q, cal.axis);
  const aimX = -wrapDeg(hd.head - cal.head) * fx;
  const aimY = (cal.axis === 'laser' ? hd.el - cal.el : -Math.asin(clamp(uy - cal.uy, -1, 1)) / DEG) * fy;
  const d = distMm();
  let h = null;
  if (d != null) { h = clamp((d - cfg.minMm) / (cfg.maxMm - cfg.minMm), 0, 1); if (cfg.invert) h = 1 - h; }
  return {
    tx: clamp((ux - cal.ux) / 0.5, -1, 1) * fx, ty: clamp((uy - cal.uy) / 0.5, -1, 1) * fy,
    aimX, aimY, twist: twistDeg(q) * fx, h, vel: inp.vel * (cfg.invert ? -1 : 1),
    acc: inp.acc, w: inp.w, ok: h != null,
  };
}

// Pointer = simulated tilt / aim / height
const stage = $('stage');
stage.addEventListener('pointermove', e => {
  if (inp.ble) return;
  const r = stage.getBoundingClientRect();
  sim.px = clamp((e.clientX - r.left) / r.width * 2 - 1, -1, 1);
  sim.py = clamp((e.clientY - r.top) / r.height * 2 - 1, -1, 1);
  sim.h = (1 - sim.py) / 2;
});
// Hold Space (or mouse button) to charge, release to throw — simulated burst
const chargeOn = () => { if (!inp.ble && !sim.burst && !sim.charging && state === 'play' && active && active.sw) { sim.charging = true; sim.ct = 0; sim.charge = 0; } };
const chargeOff = () => {
  if (!sim.charging) return;
  sim.charging = false;
  const simW = (active && active.simW) || 20;
  sim.burst = { t: 0, dur: 0.3, pa: sim.charge * 14, pw: sim.charge * simW };
};
addEventListener('keydown', e => {
  if (e.code === 'Space') { e.preventDefault(); chargeOn(); }
  if (e.code === 'Enter' && active && !$('ov').hidden) start();
});
addEventListener('keyup', e => { if (e.code === 'Space') chargeOff(); });
stage.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; chargeOn(); });
addEventListener('pointerup', chargeOff);

function simTick(dt) {
  if (sim.charging) { sim.ct += dt; sim.charge = 1 - Math.abs(((sim.ct / 0.8) % 2) - 1); }
  let a = 0, w = 0;
  const b = sim.burst;
  if (b) {
    b.t += dt;
    if (b.t < b.dur) a = b.pa * Math.sin(Math.PI * b.t / b.dur);
    else if (b.t < 2 * b.dur) a = -b.pa * Math.sin(Math.PI * (b.t - b.dur) / b.dur);
    if (b.t < 2 * b.dur) w = b.pw * Math.sin(Math.PI * b.t / (2 * b.dur));
    else sim.burst = null;
  }
  inp.acc = a; inp.w = w;
  const v = (sim.h - sim.prevH) * (cfg.maxMm - cfg.minMm) / 1000 / Math.max(dt, 1e-3);
  inp.vel = damp(inp.vel, v, 18, dt);
  sim.prevH = sim.h;
  feed(a, w, dt);
}

// ---------- BLE ----------
const VBT_SERVICE_UUID = '76627400-1fb5-459e-8fcc-c5c9c331914b';
const VBT_SAMPLE_CHAR_UUID = '76627401-1fb5-459e-8fcc-c5c9c331914b';
let bleDevice = null;
// Inside index.html (#games) the page owns the connection, Bluetooth or USB, and forwards samples here
const EMBED = window.parent !== window;
let linkName = '', embedHidden = false;
if (!navigator.bluetooth) { $('unsupportedBanner').style.display = 'block'; $('btnConnect').disabled = true; }

function setBle(on) {
  inp.ble = on; inp.lastTs = null; inp.prevQ = null;
  $('btnConnect').disabled = on || !navigator.bluetooth;
  $('btnDisconnect').disabled = !on;
  $('pSrc').textContent = on ? (linkName || 'BLE: ' + (bleDevice?.name || 'Fortivs-VBT')) : 'Симулация';
  $('pSrc').className = 'pill ' + (on ? 'ok' : 'warn');
  if (!on) showBatt(null, false);
  if (active) showOverlay(state === 'over' ? lastResult : undefined);
}
let battPct = null, battChg = false;
function showBatt(pct = battPct, chg = battChg) {
  battPct = pct; battChg = chg;
  const t = pct == null ? 'батерия —' : `батерия ${pct}%${chg ? ' · зарежда' : ''}`;
  if ($('pBatt').textContent === t) return; // called at 50 Hz from onSample
  $('pBatt').textContent = t;
  $('pBatt').className = 'pill' + (chg ? ' ok' : pct != null && pct <= 15 ? ' warn' : '');
}
$('btnConnect').onclick = async () => {
  try {
    bleDevice = await navigator.bluetooth.requestDevice({
      filters: [{ services: [VBT_SERVICE_UUID] }],
      optionalServices: ['battery_service']
    });
    bleDevice.addEventListener('gattserverdisconnected', () => setBle(false));
    const server = await bleDevice.gatt.connect();
    const ch = await (await server.getPrimaryService(VBT_SERVICE_UUID)).getCharacteristic(VBT_SAMPLE_CHAR_UUID);
    await ch.startNotifications();
    ch.addEventListener('characteristicvaluechanged', onSample);
    try { // standard Battery Service 0x180F: read once, then firmware notifies every 30 s
      const bc = await (await server.getPrimaryService('battery_service')).getCharacteristic('battery_level');
      showBatt((await bc.readValue()).getUint8(0));
      await bc.startNotifications();
      bc.addEventListener('characteristicvaluechanged', e => showBatt(e.target.value.getUint8(0)));
    } catch (_) {} // ponytail: battery optional; firmware without 0x180F still connects
    setBle(true);
    calibrate();
  } catch (err) { $('pSrc').textContent = 'Грешка: ' + (err.message || err); }
};
$('btnDisconnect').onclick = () => bleDevice && bleDevice.gatt.connected && bleDevice.gatt.disconnect();

function onSample(e) {
  const dv = e.target.value;
  if (dv.byteLength < 20) return;
  const ts = dv.getUint32(2, true), d = dv.getUint16(6, true), lin = dv.getInt16(8, true);
  const qx = dv.getInt16(10, true) / 32767, qy = dv.getInt16(12, true) / 32767, qz = dv.getInt16(14, true) / 32767;
  const qw = Math.sqrt(Math.max(0, 1 - qx * qx - qy * qy - qz * qz));
  const flags = dv.getUint8(18);
  if (((flags & 0x80) !== 0) !== battChg) showBatt(undefined, !battChg); // bit7 = charging
  const now = performance.now();
  inp.hz.push(now);
  const dt = inp.lastTs == null ? 0.02 : clamp((ts - inp.lastTs) / 1000, 0.001, 0.1);
  inp.lastTs = ts;
  const q = [qw, qx, qy, qz];
  if (inp.prevQ) {
    const p = inp.prevQ;
    const dot = Math.abs(q[0] * p[0] + q[1] * p[1] + q[2] * p[2] + q[3] * p[3]);
    inp.w = 2 * Math.acos(Math.min(1, dot)) / dt;
  }
  inp.prevQ = q; inp.q = q;
  if ((flags & 0x04) && d !== 0xFFFF) {
    const corr = d * Math.min(1, Math.abs(1 - 2 * (qx * qx + qy * qy))); // h = d * cos(theta)
    const fresh = inp.dist == null || now - inp.lastValid > 400;
    if (!fresh && inp.prevDistTs != null) {
      const v = (corr - inp.prevDist) / 1000 / clamp((ts - inp.prevDistTs) / 1000, 0.005, 0.2);
      inp.vel += 0.35 * (v - inp.vel);
    } else inp.vel = 0;
    inp.prevDist = corr; inp.prevDistTs = ts;
    inp.dist = fresh ? corr : inp.dist + 0.45 * (corr - inp.dist);
    inp.lastValid = now;
  }
  inp.acc = lin * 0.00980665; // firmware: + = accelerating upward
  feed(inp.acc, inp.w, dt);
}

if (EMBED) {
  addEventListener('message', e => {
    if (e.source !== window.parent || !e.data) return;
    const m = e.data;
    if (m.vbt === 'sample') onSample({ target: { value: new DataView(m.buf) } });
    else if (m.vbt === 'link') { const was = inp.ble; linkName = m.name; setBle(m.on); if (m.on && !was) calibrate(); }
    else if (m.vbt === 'vis') embedHidden = !m.on;
  });
  const wrap = document.querySelector('.wrap');
  new ResizeObserver(() => window.parent.postMessage({ vbt: 'h', h: wrap.offsetHeight + 28 }, '*')).observe(wrap);
}

function feed(a, w, dt) { if (state === 'play' && active && active.feed) active.feed(a, w, dt); }

// Throw / swing detector. kind 'acc' = vertical push (peak velocity), 'gyro' = swing (peak angular speed)
class Swing {
  constructor(kind, trig = kind === 'acc' ? 3 : 2.5, stillW = 0.8) { this.kind = kind; this.trig = trig; this.stillW = stillW; this.reset(); }
  reset() { Object.assign(this, { phase: 'arm', still: 0, t: 0, v: 0, peakV: 0, peakA: 0, peakW: 0, aim: null, result: null }); }
  feed(a, w, dt) {
    if (this.phase === 'arm') {
      this.still = Math.abs(a) < 1.2 && w < this.stillW ? this.still + dt : 0;
      if (this.still > 0.45) { this.phase = 'ready'; beep(520, 0.09, 'triangle', 0.06); }
      return;
    }
    if (this.phase === 'ready') {
      if ((this.kind === 'acc' ? a : w) < this.trig) { this.aim = ctl(); return; }
      Object.assign(this, { phase: 'burst', t: 0, v: 0, peakV: 0, peakA: 0, peakW: 0 });
    }
    if (this.phase === 'burst') {
      this.t += dt; this.v += a * dt;
      this.peakV = Math.max(this.peakV, this.v); this.peakA = Math.max(this.peakA, a); this.peakW = Math.max(this.peakW, w);
      // ponytail: plain integration — drift is irrelevant over a sub-1.5 s burst
      const end = this.kind === 'acc' ? (this.t > 0.12 && this.v <= 0) || this.t > 1.5
                                      : (this.t > 0.08 && w < this.peakW * 0.4) || this.t > 1.0;
      if (end) { this.phase = 'done'; this.result = { v: this.peakV, a: this.peakA, w: this.peakW, aim: this.aim || ctl() }; }
    }
  }
  take() { const r = this.result; this.result = null; return r; }
  label() {
    return { arm: '<span class="dim">Задръж неподвижно…</span>', ready: `<span class="go">Готов — ${this.kind === 'acc' ? 'тласни нагоре' : 'замахни'}!</span>`,
      burst: '<span class="dim">…</span>', done: '' }[this.phase];
  }
}

// =============================================================================
// Sound
// =============================================================================
let actx = null;
const ac = () => (actx = actx || new AudioContext());
function beep(f = 660, dur = 0.08, type = 'square', vol = 0.06, delay = 0) {
  try {
    const a = ac(), o = a.createOscillator(), g = a.createGain(), t0 = a.currentTime + delay;
    o.type = type; o.frequency.setValueAtTime(f, t0);
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(a.destination); o.start(t0); o.stop(t0 + dur);
  } catch (_) {}
}
function noise(dur = 0.2, vol = 0.2, freq = 1200) {
  try {
    const a = ac(), n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2);
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    s.buffer = buf; f.type = 'lowpass'; f.frequency.value = freq; g.gain.value = vol;
    s.connect(f).connect(g).connect(a.destination); s.start();
  } catch (_) {}
}

// =============================================================================
// Renderer & scene helpers
// =============================================================================
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
stage.prepend(renderer.domElement);
const envTex = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;

let W3 = null; // current { scene, camera, sun }
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  if (W3) { W3.camera.aspect = w / h; W3.camera.updateProjectionMatrix(); }
}
new ResizeObserver(resize).observe(stage);

function ctex(size, draw, rep = [1, 1], srgb = true, h = size) {
  const c = document.createElement('canvas'); c.width = size; c.height = h;
  draw(c.getContext('2d'), size, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}
const gradTex = (top, bottom) => ctex(4, (g, s, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, top); gr.addColorStop(1, bottom);
  g.fillStyle = gr; g.fillRect(0, 0, s, h);
}, [1, 1], true, 256);
function speckle(g, s, h, colors, n, rmax = 1.5) {
  for (let i = 0; i < n; i++) { g.fillStyle = colors[i % colors.length]; g.globalAlpha = rand(0.05, 0.35); g.fillRect(rand(0, s), rand(0, h), rand(0.5, rmax), rand(0.5, rmax)); }
  g.globalAlpha = 1;
}
function woodTex(base, dark, boards = 0, rep = [1, 1], vertical = false) {
  const t = ctex(512, (g, s) => {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    for (let b = 0; b < Math.max(1, boards); b++) { // per-board tone
      if (!boards) break;
      g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,240,220'},${rand(0.02, 0.09)})`;
      g.fillRect(0, b * s / boards, s, s / boards);
    }
    for (let i = 0; i < 160; i++) {
      const y = Math.random() * s;
      g.strokeStyle = dark; g.globalAlpha = rand(0.04, 0.22); g.lineWidth = rand(0.5, 2.2);
      g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= s; x += 16) g.lineTo(x, y + Math.sin(x * 0.015 + i) * 2.5);
      g.stroke();
    }
    g.globalAlpha = 1;
    if (boards) { g.fillStyle = 'rgba(0,0,0,.35)'; for (let i = 1; i < boards; i++) g.fillRect(0, i * s / boards, s, 1.2); }
  }, rep);
  if (vertical) { t.center.set(0.5, 0.5); t.rotation = Math.PI / 2; }
  return t;
}
const M = o => new THREE.MeshStandardMaterial(o);
const P = o => new THREE.MeshPhysicalMaterial(o);
function add(parent, geo, mat, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.castShadow = m.receiveShadow = shadow;
  parent.add(m); return m;
}
function world({ sky = ['#6fa8dc', '#dfeaf5'], fog = null, fogColor = null, sun = [5, 10, 4], sunI = 2.4, sunColor = 0xfff2dc,
  hemi = [0xcfe3ff, 0x5b4a3a, 0.55], sh = 10, env = 0.5, fov = 50, near = 0.05, far = 4000 } = {}) {
  const scene = new THREE.Scene();
  scene.background = gradTex(sky[0], sky[1]);
  if (fog) scene.fog = new THREE.Fog(fogColor || sky[1], fog[0], fog[1]);
  scene.environment = envTex; scene.environmentIntensity = env;
  scene.add(new THREE.HemisphereLight(hemi[0], hemi[1], hemi[2]));
  const s = new THREE.DirectionalLight(sunColor, sunI);
  s.position.set(...sun); s.castShadow = true; s.shadow.mapSize.set(2048, 2048);
  const c = s.shadow.camera; c.left = c.bottom = -sh; c.right = c.top = sh; c.near = 0.01; c.far = Math.hypot(...sun) * 3;
  s.shadow.bias = -0.0004; s.shadow.normalBias = sh * 0.002;
  scene.add(s, s.target);
  const camera = new THREE.PerspectiveCamera(fov, 16 / 9, near, far);
  return { scene, camera, sun: s, sunOff: V3(...sun) };
}
function followSun(w, p) { w.sun.position.copy(p).add(w.sunOff); w.sun.target.position.copy(p); }
function dispose(scene) {
  scene.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    for (const m of [].concat(o.material || [])) {
      for (const k in m) if (m[k] && m[k].isTexture) m[k].dispose();
      m.dispose();
    }
  });
  if (scene.background && scene.background.isTexture) scene.background.dispose();
}

// Value noise / fBm for terrain
function hash(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, o = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; } return s; }

// Instanced pines: [{x, y, z, s}]
function pines(parent, pts) {
  const parts = [
    [new THREE.CylinderGeometry(0.12, 0.2, 1.4, 6).translate(0, 0.7, 0), M({ color: 0x5a3d2b, roughness: 0.95 })],
    [new THREE.ConeGeometry(1.25, 3.4, 9).translate(0, 2.6, 0), M({ color: 0x24492b, roughness: 0.9 })],
    [new THREE.ConeGeometry(0.9, 2.6, 9).translate(0, 4.0, 0), M({ color: 0x2c5734, roughness: 0.9 })],
  ];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = V3();
  for (const [geo, mat] of parts) {
    const im = new THREE.InstancedMesh(geo, mat, pts.length);
    pts.forEach((p, i) => {
      q.setFromAxisAngle(V3(0, 1, 0), hash(p.x, p.z) * 6.28); sc.setScalar(p.s);
      im.setMatrixAt(i, m4.compose(V3(p.x, p.y, p.z), q, sc));
    });
    im.castShadow = true; im.receiveShadow = true;
    parent.add(im);
  }
}

// Off-screen target arrow
function pointAt(target, cam) {
  const el = $('arrow');
  if (!target) { el.hidden = true; return; }
  const v = target.clone().project(cam);
  let x = v.x, y = v.y;
  const behind = v.z > 1;
  if (behind) { x = -x; y = -y; }
  if (!behind && Math.abs(x) < 0.92 && Math.abs(y) < 0.92) { el.hidden = true; return; }
  const m = Math.max(Math.abs(x), Math.abs(y), 1e-6); x /= m; y /= m;
  el.hidden = false;
  el.style.left = ((x * 0.9 + 1) / 2 * 100) + '%';
  el.style.top = ((1 - (y * 0.9 + 1) / 2) * 100) + '%';
  el.style.transform = `translate(-50%,-50%) rotate(${Math.PI - Math.atan2(y, x)}rad)`;
}
let toastT = 0;
function toast(msg, color = '#fff', sec = 1.2) { const t = $('toast'); t.textContent = msg; t.style.color = color; t.classList.add('on'); toastT = sec; }

// =============================================================================
// Shared: tilting board + rolling ball (o: { board, ball, r, bx, bz, vx, vz, tx, ty, walls })
// =============================================================================
const BOARD_TILT = 6 * DEG; // realistic knob range of a wooden labyrinth
function tiltBoard(o, dt) {
  const c = ctl();
  o.tx = damp(o.tx, c.tx, 12, dt); o.ty = damp(o.ty, c.ty, 12, dt);
  o.board.rotation.set(o.ty * BOARD_TILT, 0, -o.tx * BOARD_TILT);
}
function rollBall(o, dt) {
  const r = o.r, k = 5 / 7 * G; // solid sphere rolling without slipping
  const ax = k * Math.sin(o.tx * BOARD_TILT), az = k * Math.sin(o.ty * BOARD_TILT);
  const n = 6, h = dt / n;
  for (let i = 0; i < n; i++) {
    o.vx = (o.vx + ax * h) * (1 - 0.35 * h);
    o.vz = (o.vz + az * h) * (1 - 0.35 * h);
    o.bx += o.vx * h; o.bz += o.vz * h;
    for (const b of o.walls) {
      const px = clamp(o.bx, b.x0, b.x1), pz = clamp(o.bz, b.z0, b.z1);
      let dx = o.bx - px, dz = o.bz - pz, d = Math.hypot(dx, dz);
      if (d >= r) continue;
      if (d < 1e-9) { // centre inside box: push out along the shallow axis
        const l = o.bx - b.x0, rr = b.x1 - o.bx, tt = o.bz - b.z0, bb = b.z1 - o.bz, m = Math.min(l, rr, tt, bb);
        dx = m === l ? -1 : m === rr ? 1 : 0; dz = m === tt ? -1 : m === bb ? 1 : 0; d = 0;
        if (!dx && !dz) dx = 1;
      } else { dx /= d; dz /= d; }
      o.bx += dx * (r - d); o.bz += dz * (r - d);
      const vn = o.vx * dx + o.vz * dz;
      if (vn < 0) {
        o.vx -= 1.35 * vn * dx; o.vz -= 1.35 * vn * dz;
        if (vn < -0.06) beep(1800 + Math.random() * 400, 0.02, 'square', Math.min(0.05, -vn * 0.15));
      }
    }
  }
  const sp = Math.hypot(o.vx, o.vz);
  if (sp > 1e-5) o.ball.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(V3(o.vz / sp, 0, -o.vx / sp), sp * dt / r));
  o.ball.position.set(o.bx, r, o.bz);
}
// Box whose UVs are in metres / tile, so textures keep their scale on any size
function boxUV(w, h, d, tile = 1) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // px nx py ny pz nz
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) { const i = f * 4 + v; uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile); }
  return g;
}

// The real Fortivs-VBT-1 enclosure, from the project's own CAD (turret_stl), assembled as in the .scad
let deviceParts = null;
function deviceModel() {
  const g = new THREE.Group(), inner = new THREE.Group();
  inner.rotation.x = -Math.PI / 2; inner.scale.setScalar(0.001); // mm, Z-up -> m, Y-up
  g.add(inner);
  deviceParts = deviceParts || Promise.all(['01_main_body', '03_top_lid', '04_laser_turret'].map(n => new STLLoader().loadAsync(`models/${n}.stl`)));
  deviceParts.then(([body, lid, turret]) => {
    for (const [geo, color, z, x] of [[body, 0x2b3038, 0, 0], [lid, 0x38475f, 33.6, 0], [turret, 0xf59e0b, 19.5, 41]]) {
      const m = new THREE.Mesh(geo, P({ color, roughness: 0.55, clearcoat: 0.25 }));
      m.position.set(x, 0, z); m.castShadow = m.receiveShadow = true; inner.add(m);
    }
  }).catch(() => add(g, new RoundedBoxGeometry(0.1, 0.036, 0.046, 3, 0.004), M({ color: 0x2b3038, roughness: 0.5 }), 0, 0.018, 0));
  return g;
}

// =============================================================================
// GAME 1 — Labyrinth (wooden tilt maze, rolling steel ball)
// =============================================================================
const maze = {
  id: 'maze', title: 'Лабиринт', tag: 'наклон', unit: 's', lower: true,
  icon: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v8h4M15 21v-6h-4M21 9h-6v-4M3 15h4"/><circle cx="17" cy="17" r="1.6" fill="currentColor"/>',
  help: 'Класическият дървен лабиринт. Накланяй устройството — дъската се накланя с него, а стоманеното топче се търкаля по реална физика (a = 5/7·g·sinθ). Стигни от синия старт до зеления финал, без да паднеш в дупка. Внимавай в завоите — инерцията изнася топчето навън. 3 живота.',
  simHelp: 'Без устройство: мишката накланя дъската (отклонение от центъра).',
  build() {
    const w = world({ sky: ['#2b2118', '#0d0906'], sun: [0.25, 0.7, 0.4], sunI: 2.8, sh: 0.32, hemi: [0xffe8cc, 0x2a1a10, 0.45],
      env: 0.8, fov: 42, near: 0.01, far: 10 });
    const C = 8, R = 6, cs = 0.034, t = 0.0045, wallH = 0.011, r = 0.0064;
    const BW = C * cs, BD = R * cs;
    Object.assign(this, { C, R, cs, r, BW, BD });
    // Perfect maze — recursive backtracker
    const E = Array(C * R).fill(true), S = Array(C * R).fill(true), vis = Array(C * R).fill(false), stack = [0];
    vis[0] = true;
    while (stack.length) {
      const c = stack[stack.length - 1], x = c % C, y = (c / C) | 0, nb = [];
      if (x + 1 < C && !vis[c + 1]) nb.push([c + 1, E, c]);
      if (x > 0 && !vis[c - 1]) nb.push([c - 1, E, c - 1]);
      if (y + 1 < R && !vis[c + C]) nb.push([c + C, S, c]);
      if (y > 0 && !vis[c - C]) nb.push([c - C, S, c - C]);
      if (!nb.length) { stack.pop(); continue; }
      const [n, arr, owner] = nb[(Math.random() * nb.length) | 0];
      arr[owner] = false; vis[n] = true; stack.push(n);
    }
    // Solution path (BFS)
    const prev = Array(C * R).fill(-1), q = [0]; prev[0] = 0;
    while (q.length) {
      const c = q.shift(), x = c % C, y = (c / C) | 0;
      const nbs = [];
      if (x + 1 < C && !E[c]) nbs.push(c + 1);
      if (x > 0 && !E[c - 1]) nbs.push(c - 1);
      if (y + 1 < R && !S[c]) nbs.push(c + C);
      if (y > 0 && !S[c - C]) nbs.push(c - C);
      for (const n of nbs) if (prev[n] < 0) { prev[n] = c; q.push(n); }
    }
    const path = [];
    for (let c = C * R - 1; c !== 0; c = prev[c]) path.unshift(c);
    path.unshift(0);
    const cx = c => -BW / 2 + ((c % C) + 0.5) * cs, cz = c => -BD / 2 + (((c / C) | 0) + 0.5) * cs;

    const board = new THREE.Group();
    w.scene.add(board);
    this.board = board;
    const wood = M({ map: woodTex('#c89863', '#7a5230', 0, [1, 1]), roughness: 0.55 });
    const wallMat = M({ map: woodTex('#d8b07c', '#8a5d36', 0, [0.3, 0.3]), roughness: 0.5 });
    add(board, new THREE.BoxGeometry(BW + 0.02, 0.012, BD + 0.02), wood, 0, -0.006, 0);
    // Wall boxes (board-local XZ) for physics + meshes
    this.walls = [];
    const wallBox = (x0, x1, z0, z1) => {
      this.walls.push({ x0, x1, z0, z1 });
      add(board, new THREE.BoxGeometry(x1 - x0, wallH, z1 - z0), wallMat, (x0 + x1) / 2, wallH / 2, (z0 + z1) / 2);
    };
    const h = t / 2;
    wallBox(-BW / 2 - h, -BW / 2 + h, -BD / 2 - h, BD / 2 + h); wallBox(BW / 2 - h, BW / 2 + h, -BD / 2 - h, BD / 2 + h);
    wallBox(-BW / 2 - h, BW / 2 + h, -BD / 2 - h, -BD / 2 + h); wallBox(-BW / 2 - h, BW / 2 + h, BD / 2 - h, BD / 2 + h);
    for (let c = 0; c < C * R; c++) {
      const x = c % C, y = (c / C) | 0, X0 = -BW / 2 + x * cs, Z0 = -BD / 2 + y * cs;
      if (E[c] && x < C - 1) wallBox(X0 + cs - h, X0 + cs + h, Z0 - h, Z0 + cs + h);
      if (S[c] && y < R - 1) wallBox(X0 - h, X0 + cs + h, Z0 + cs - h, Z0 + cs + h);
    }
    // Painted guide line
    const ink = M({ color: 0x1b120b, roughness: 0.8 });
    for (let i = 0; i + 1 < path.length; i++) {
      const a = path[i], b = path[i + 1], len = Math.hypot(cx(b) - cx(a), cz(b) - cz(a));
      const m = add(board, new THREE.PlaneGeometry(0.0016, len + 0.0016), ink, (cx(a) + cx(b)) / 2, 0.0001, (cz(a) + cz(b)) / 2, false);
      m.rotation.x = -Math.PI / 2; m.rotation.z = Math.atan2(cx(b) - cx(a), cz(b) - cz(a));
    }
    // Holes: outer corner of turns (momentum traps), straight-segment side holes, and dead ends
    this.holes = [];
    const holeR = 0.0078, black = M({ color: 0x050505, roughness: 1 }), rim = M({ color: 0x3a2a1a, roughness: 0.6, metalness: 0.2 });
    const addHole = (x, z) => {
      this.holes.push({ x, z });
      const d = add(board, new THREE.CircleGeometry(holeR, 32), black, x, 0.0002, z, false); d.rotation.x = -Math.PI / 2;
      const rg = add(board, new THREE.RingGeometry(holeR, holeR + 0.0013, 32), rim, x, 0.00025, z, false); rg.rotation.x = -Math.PI / 2;
    };
    const side = (a, b) => [Math.sign(cx(b) - cx(a)), Math.sign(cz(b) - cz(a))];
    for (let i = 2; i < path.length - 2; i += 3) {
      const [ax, az] = side(path[i], path[i - 1]), [bx, bz] = side(path[i], path[i + 1]);
      let ox = -(ax + bx), oz = -(az + bz);
      if (!ox && !oz) { if (ax) oz = Math.random() < 0.5 ? 1 : -1; else ox = Math.random() < 0.5 ? 1 : -1; }
      const n = Math.hypot(ox, oz);
      addHole(cx(path[i]) + ox / n * 0.0105, cz(path[i]) + oz / n * 0.0105);
    }
    const onPath = new Set(path);
    const dead = [...Array(C * R).keys()].filter(c => !onPath.has(c)).sort(() => Math.random() - 0.5).slice(0, 5);
    dead.forEach(c => addHole(cx(c), cz(c)));
    const disc = (c, color) => { const d = add(board, new THREE.CircleGeometry(0.011, 32), M({ color, roughness: 0.5 }), cx(c), 0.00015, cz(c), false); d.rotation.x = -Math.PI / 2; };
    disc(0, 0x2563eb); disc(C * R - 1, 0x16a34a);
    this.start0 = { x: cx(0), z: cz(0) }; this.goal = { x: cx(C * R - 1), z: cz(C * R - 1) };
    // Steel ball
    this.ball = add(board, new THREE.SphereGeometry(r, 32, 16), P({ color: 0xe8e8e8, metalness: 1, roughness: 0.12 }));
    // Stationary frame, knobs and table
    const frameMat = M({ map: woodTex('#5a3a22', '#2a1a0c', 0, [1, 1]), roughness: 0.6 });
    add(w.scene, new THREE.BoxGeometry(BW + 0.07, 0.045, BD + 0.07), frameMat, 0, -0.04, 0);
    for (const [x, z] of [[-BW / 2 - 0.035, BD / 2 + 0.035], [BW / 2 + 0.035, BD / 2 + 0.035]]) {
      const k = add(w.scene, new THREE.CylinderGeometry(0.012, 0.012, 0.016, 24), M({ color: 0x2a1a0c, roughness: 0.4 }), x, -0.04, z + 0.008);
      k.rotation.x = Math.PI / 2;
    }
    const table = add(w.scene, new THREE.PlaneGeometry(3, 3), M({ map: woodTex('#3b2615', '#1a0f06', 6, [3, 3]), roughness: 0.4 }), 0, -0.0625, 0);
    table.rotation.x = -Math.PI / 2;
    w.camera.position.set(0, 0.34, 0.26); w.camera.lookAt(0, -0.01, 0.02);
    return w;
  },
  reset() {
    Object.assign(this, { time: 0, lives: 3, vx: 0, vz: 0, bx: this.start0.x, bz: this.start0.z, tx: 0, ty: 0, fall: null });
    this.ball.position.set(this.bx, this.r, this.bz); this.ball.visible = true;
  },
  idle(dt) { tiltBoard(this, dt); },
  update(dt) {
    tiltBoard(this, dt);
    this.time += dt;
    const r = this.r;
    if (this.fall) {
      const f = this.fall; f.t += dt;
      this.bx = lerp(this.bx, f.x, Math.min(1, dt * 20)); this.bz = lerp(this.bz, f.z, Math.min(1, dt * 20));
      this.ball.position.set(this.bx, r - f.t * f.t * 0.6, this.bz);
      if (f.t > 0.45) {
        this.fall = null;
        if (--this.lives <= 0) return over(null, 'Топчето падна три пъти.');
        Object.assign(this, { bx: this.start0.x, bz: this.start0.z, vx: 0, vz: 0 });
      }
      return;
    }
    rollBall(this, dt);
    for (const o of this.holes) {
      if (Math.hypot(this.bx - o.x, this.bz - o.z) < 0.0078 - 0.0016) {
        this.fall = { t: 0, x: o.x, z: o.z }; noise(0.25, 0.25, 600); beep(160, 0.3, 'sine', 0.08); return;
      }
    }
    if (Math.hypot(this.bx - this.goal.x, this.bz - this.goal.z) < 0.009) {
      beep(660, 0.12, 'triangle', 0.1); beep(990, 0.2, 'triangle', 0.1, 0.12);
      return over(Math.round(this.time * 10) / 10);
    }
  },
  hud() { return `<div class="big">${this.time.toFixed(1)} s</div><div class="dim">Животи ${'●'.repeat(this.lives)}${'○'.repeat(3 - this.lives)}</div>`; },
};

// =============================================================================
// GAME 2 — Flight (the device IS the aircraft)
// =============================================================================
const flight = {
  id: 'flight', title: 'Пилот', tag: 'пълна ориентация', unit: 'ринга',
  icon: '<path d="M12 3l1.5 6 7.5 3v2l-7.5-1.5-.5 5 2.5 2v1.5L12 20l-3.5 1v-1.5l2.5-2-.5-5L3 14v-2l7.5-3z"/>',
  help: 'Устройството е самолетът. Наклони го наляво/надясно, за да наклониш крилата — завоят идва от наклона, точно като при истински самолет (координиран вираж). Наклони напред — носът надолу, назад — нагоре. Мини през оранжевите рингове над планините. Не се удряй в земята.',
  simHelp: 'Без устройство: мишката е щурвалът (вляво/вдясно — вираж, нагоре/надолу — тангаж).',
  terrainH(x, z) { return Math.max(-30, (fbm(x / 900 + 3.1, z / 900 + 7.7, 5) - 0.42) * 520); },
  build() {
    const w = world({ sky: ['#4b86c8', '#cfe1ef'], fog: [700, 3200], sun: [300, 500, 200], sunI: 2.6, sh: 40, hemi: [0xbfd9ff, 0x4a5a3a, 0.7], env: 0.4, far: 6000 });
    // Terrain with vertex colours by height & slope
    const geo = new THREE.PlaneGeometry(6000, 6000, 240, 240).rotateX(-Math.PI / 2);
    const pos = geo.attributes.position, col = [];
    const cSand = new THREE.Color('#c9b98a'), cGrass = new THREE.Color('#4c7a2e'), cGrass2 = new THREE.Color('#6d8f3c'),
      cRock = new THREE.Color('#7b7266'), cSnow = new THREE.Color('#f3f5f8'), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) pos.setY(i, this.terrainH(pos.getX(i), pos.getZ(i)));
    geo.computeVertexNormals();
    const nrm = geo.attributes.normal, trees = [];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), slope = 1 - nrm.getY(i);
      if (y < 6) c.copy(cSand);
      else if (y < 170) c.copy(cGrass).lerp(cGrass2, vnoise(x / 60, z / 60));
      else if (y < 260) c.copy(cGrass).lerp(cRock, (y - 170) / 90);
      else c.copy(cRock).lerp(cSnow, clamp((y - 260) / 40, 0, 1));
      if (slope > 0.35 && y > 6) c.lerp(cRock, clamp((slope - 0.35) * 3, 0, 0.8));
      col.push(c.r, c.g, c.b);
      if (y > 10 && y < 190 && slope < 0.25 && hash(x * 0.1, z * 0.1) > 0.55) trees.push({ x: x + rand(-8, 8), y: y - 1, z: z + rand(-8, 8), s: rand(3, 5.5) });
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const ground = add(w.scene, geo, M({ vertexColors: true, roughness: 0.95 }), 0, 0, 0, false);
    ground.receiveShadow = true;
    pines(w.scene, trees.slice(0, 2500));
    const water = add(w.scene, new THREE.PlaneGeometry(6000, 6000), P({ color: 0x2b5f7e, roughness: 0.08, metalness: 0.1, clearcoat: 1 }), 0, 0, 0, false);
    water.rotation.x = -Math.PI / 2; water.receiveShadow = true;
    // Aircraft (nose to -Z)
    const plane = new THREE.Group();
    const paint = P({ color: 0xf4f4f2, roughness: 0.35, clearcoat: 0.6 }), red = P({ color: 0xc81e1e, roughness: 0.35, clearcoat: 0.6 });
    const fus = add(plane, new THREE.CylinderGeometry(0.62, 0.32, 7.2, 20), paint); fus.rotation.x = Math.PI / 2;
    const nose = add(plane, new THREE.SphereGeometry(0.62, 20, 12), red, 0, 0, -3.6); nose.scale.z = 1.25;
    add(plane, new THREE.BoxGeometry(11, 0.16, 1.7), paint, 0, -0.1, -0.6);
    add(plane, new THREE.BoxGeometry(1.2, 0.17, 1.7), red, -5.4, -0.1, -0.6); add(plane, new THREE.BoxGeometry(1.2, 0.17, 1.7), red, 5.4, -0.1, -0.6);
    add(plane, new THREE.BoxGeometry(4, 0.1, 0.9), paint, 0, 0.05, 3.2);
    add(plane, new THREE.BoxGeometry(0.12, 1.6, 1.1), red, 0, 0.8, 3.3);
    const canopy = add(plane, new THREE.SphereGeometry(0.48, 20, 12), P({ color: 0x14243a, roughness: 0.05, metalness: 0.3, clearcoat: 1 }), 0, 0.45, -1.2);
    canopy.scale.set(1, 0.8, 2);
    this.prop = new THREE.Group(); this.prop.position.z = -4.45; plane.add(this.prop);
    const bladeMat = M({ color: 0x222222, roughness: 0.5, transparent: true, opacity: 0.85 });
    add(this.prop, new THREE.BoxGeometry(0.16, 2.7, 0.05), bladeMat);
    add(this.prop, new THREE.ConeGeometry(0.22, 0.5, 16), M({ color: 0xc81e1e, roughness: 0.3, metalness: 0.4 }), 0, 0, -0.1).rotation.x = -Math.PI / 2;
    w.scene.add(plane);
    this.plane = plane; this.w = w;
    return w;
  },
  reset() {
    for (const r of this.rings || []) { this.w.scene.remove(r.mesh); r.mesh.geometry.dispose(); }
    const start = V3(0, this.terrainH(0, 0) + 260, 600);
    Object.assign(this, { pos: start, heading: 0, pitch: 0, roll: 0, speed: 60, time: 0, hits: 0, k: 0, prevS: null });
    // Course of rings
    this.rings = [];
    let p = start.clone().add(V3(0, 0, -450)), hd = 0, alt = p.y;
    const ringMat = M({ color: 0xff8c1a, emissive: 0xff5a00, emissiveIntensity: 0.7, roughness: 0.4, metalness: 0.3 });
    for (let i = 0; i < 14; i++) {
      const toCenter = Math.atan2(p.x, p.z); // heading whose forward (-sin, -cos) points at the origin
      hd += clamp(wrapDeg((toCenter - hd) / DEG) * DEG * 0.3, -0.35, 0.35) + rand(-0.5, 0.5);
      const next = p.clone().add(V3(-Math.sin(hd), 0, -Math.cos(hd)).multiplyScalar(rand(380, 480)));
      alt = clamp(alt + rand(-70, 70), Math.max(this.terrainH(next.x, next.z), 0) + 70, Math.max(this.terrainH(next.x, next.z), 0) + 220);
      next.y = alt;
      const mesh = add(this.w.scene, new THREE.TorusGeometry(14, 1.3, 14, 56), ringMat.clone(), next.x, next.y, next.z, false);
      const n = next.clone().sub(p).normalize();
      mesh.lookAt(next.clone().add(n));
      this.rings.push({ c: next.clone(), n, mesh });
      p = next;
    }
    this.rings[0].mesh.material.emissiveIntensity = 1.6;
  },
  idle(dt) { this.place(dt); },
  place(dt) {
    const e = new THREE.Euler(this.pitch, this.heading, -this.roll, 'YXZ');
    this.plane.position.copy(this.pos); this.plane.rotation.copy(e);
    this.prop.rotation.z += dt * 60;
    const back = V3(0, 3.2, 15).applyEuler(new THREE.Euler(0, this.heading, 0));
    const cam = this.w.camera;
    cam.position.lerp(this.pos.clone().add(back), 1 - Math.exp(-dt * 5));
    cam.lookAt(this.pos.clone().add(V3(0, 0, -30).applyEuler(e)));
    followSun(this.w, this.pos);
    pointAt(this.rings[this.k] ? this.rings[this.k].c : null, cam);
  },
  update(dt) {
    const c = ctl();
    this.time += dt;
    this.roll = damp(this.roll, c.tx * 60 * DEG, 2.5, dt);
    this.pitch = damp(this.pitch, -c.ty * 28 * DEG, 2.2, dt);
    this.heading -= G * Math.tan(this.roll) / this.speed * dt; // coordinated turn
    this.speed = clamp(this.speed - Math.sin(this.pitch) * G * dt + (60 - this.speed) * 0.25 * dt, 35, 95);
    const fwd = V3(0, 0, -1).applyEuler(new THREE.Euler(this.pitch, this.heading, 0, 'YXZ'));
    this.pos.addScaledVector(fwd, this.speed * dt);
    this.place(dt);
    const ground = Math.max(this.terrainH(this.pos.x, this.pos.z), 0);
    if (this.pos.y < ground + 2.5) { noise(0.8, 0.4, 500); return over(this.hits, 'Удари се в земята.'); }
    if (Math.abs(this.pos.x) > 2900 || Math.abs(this.pos.z) > 2900) return over(this.hits, 'Излезе от картата.');
    const r = this.rings[this.k];
    if (r) {
      const rel = this.pos.clone().sub(r.c), s = rel.dot(r.n);
      if (this.prevS != null && this.prevS < 0 && s >= 0) {
        const lateral = rel.sub(r.n.clone().multiplyScalar(s)).length();
        if (lateral < 13) { this.hits++; r.mesh.material.color.set(0x22c55e); r.mesh.material.emissive.set(0x0f7a2c); beep(880, 0.1, 'triangle', 0.1); beep(1320, 0.15, 'triangle', 0.08, 0.1); toast('Ринг!', '#4ade80'); }
        else { r.mesh.material.emissiveIntensity = 0.1; r.mesh.material.color.set(0x555555); beep(220, 0.2, 'sawtooth', 0.05); toast('Пропуснат', '#f87171'); }
        this.next();
      } else if (rel.length() > 2600) { r.mesh.material.color.set(0x555555); this.next(); }
      else this.prevS = s;
    }
    if (this.k >= this.rings.length) return over(this.hits);
  },
  next() { this.k++; this.prevS = null; if (this.rings[this.k]) this.rings[this.k].mesh.material.emissiveIntensity = 1.6; },
  hud() {
    const r = this.rings[this.k], d = r ? Math.round(r.c.distanceTo(this.pos)) : 0;
    const agl = Math.round(this.pos.y - Math.max(this.terrainH(this.pos.x, this.pos.z), 0));
    return `<div class="big">${this.hits} / ${this.rings.length}</div><div class="dim">${Math.round(this.speed * 3.6)} km/h · ${agl} m над терена${r ? ` · ринг след ${d} m` : ''}</div>`;
  },
};

// =============================================================================
// GAME 3 — Giant slalom
// =============================================================================
const ski = {
  id: 'ski', title: 'Ски слалом', tag: 'наклон', unit: 's', lower: true,
  icon: '<circle cx="15" cy="4.5" r="1.8"/><path d="M8 9l5 1 2 4-3 3M13 10l-4 5M4 20l16-4"/>',
  help: 'Гигантски слалом на 17° склон. Наклони устройството наляво/надясно — скиорът кантира в тази посока. Колкото по-рязък е завоят, толкова повече губиш скорост. Мини между всяка двойка колове (пропуснат = +3 s). Удар в дърво = край.',
  simHelp: 'Без устройство: мишката наляво/надясно управлява кантирането.',
  simW: 20,
  build() {
    const w = world({ sky: ['#5d9bd6', '#e6f0f8'], fog: [120, 700], fogColor: '#e8eef5', sun: [40, 80, 30], sunI: 2.8, sh: 30,
      hemi: [0xdbe9ff, 0xffffff, 0.6], env: 0.6, far: 3000 });
    const S = 17 * DEG, L = 900;
    Object.assign(this, { S, L, w });
    const slope = new THREE.Group(); slope.rotation.x = -S; w.scene.add(slope); this.slope = slope;
    const sgeo = new THREE.PlaneGeometry(90, L + 400, 45, 220).rotateX(-Math.PI / 2);
    const sp = sgeo.attributes.position;
    for (let i = 0; i < sp.count; i++) { const x = sp.getX(i), z = sp.getZ(i); sp.setY(i, (fbm(x / 9, z / 9, 3) - 0.5) * 0.5 + Math.max(0, Math.abs(x) - 26) * 0.35); }
    sgeo.computeVertexNormals();
    const snowTex = ctex(256, (g, s) => { g.fillStyle = '#f6f9fc'; g.fillRect(0, 0, s, s); speckle(g, s, s, ['#d7e3f0', '#ffffff', '#c9d8ea'], 2500, 2); }, [18, 160]);
    add(slope, sgeo, M({ color: 0xffffff, map: snowTex, roughness: 0.82 }), 0, 0, -(L / 2) + 100, false).receiveShadow = true;
    // Gates
    this.gates = [];
    const poleMat = [M({ color: 0xd61f1f, roughness: 0.5 }), M({ color: 0x1d4fd6, roughness: 0.5 })];
    for (let i = 0, s = 60; s < L - 60; i++, s += 27) {
      const gx = (i % 2 ? 1 : -1) * rand(3, 7) + Math.sin(s / 160) * 4;
      const mat = poleMat[i % 2];
      for (const dx of [-2.2, 2.2]) {
        add(slope, new THREE.CylinderGeometry(0.025, 0.025, 1.9, 8), mat, gx + dx, 0.95, -s);
        const flag = add(slope, new THREE.PlaneGeometry(0.75, 0.55), mat.clone(), gx + dx + (dx < 0 ? 0.4 : -0.4), 1.5, -s, true);
        flag.material.side = THREE.DoubleSide;
      }
      this.gates.push({ s, x: gx, done: false });
    }
    // Trees: forest along the sides plus a few strays on the piste
    const trees = [];
    for (let s = -40; s < L + 120; s += 4) {
      for (const sg of [-1, 1]) {
        trees.push({ x: sg * rand(20, 44), y: 0, z: -s + rand(-2, 2), s: rand(1.1, 1.8) });
        if (Math.random() < 0.5) trees.push({ x: sg * rand(30, 44), y: 0, z: -s + rand(-2, 2), s: rand(1.2, 2) });
      }
      if (s > 80 && s < L - 40 && Math.random() < 0.06) trees.push({ x: (Math.random() < 0.5 ? -1 : 1) * rand(10, 16), y: 0, z: -s, s: rand(0.9, 1.3) });
    }
    for (const t of trees) t.y = Math.max(0, Math.abs(t.x) - 26) * 0.35;
    pines(slope, trees);
    this.trees = trees.filter(t => Math.abs(t.x) < 18).map(t => ({ x: t.x, s: -t.z }));
    // Finish arch
    const archMat = M({ color: 0x222831, roughness: 0.4, metalness: 0.5 });
    add(slope, new THREE.BoxGeometry(0.4, 4, 0.4), archMat, -9, 2, -(L - 20)); add(slope, new THREE.BoxGeometry(0.4, 4, 0.4), archMat, 9, 2, -(L - 20));
    add(slope, new THREE.BoxGeometry(18.4, 1, 0.3), M({ color: 0xd61f1f, roughness: 0.5 }), 0, 4.3, -(L - 20));
    // Distant ridge (world space): ridged fBm, rock on steep faces, snow on top
    const rg = new THREE.PlaneGeometry(5000, 1400, 200, 60).rotateX(-Math.PI / 2), rp = rg.attributes.position;
    for (let i = 0; i < rp.count; i++) {
      const x = rp.getX(i), z = rp.getZ(i), ridge = 1 - Math.abs(fbm(x / 500, z / 500, 5) * 2 - 1);
      rp.setY(i, ridge * ridge * 900 * clamp((700 - z) / 1400, 0.2, 1) - 450);
    }
    rg.computeVertexNormals();
    const rcol = [], rn = rg.attributes.normal, cRock = new THREE.Color('#6f7580'), cSnow2 = new THREE.Color('#f4f7fb'), cc = new THREE.Color();
    for (let i = 0; i < rp.count; i++) { const steep = 1 - rn.getY(i), y = rp.getY(i); cc.copy(cSnow2).lerp(cRock, clamp(steep * 2.4 - (y + 200) / 900, 0, 1)); rcol.push(cc.r, cc.g, cc.b); }
    rg.setAttribute('color', new THREE.Float32BufferAttribute(rcol, 3));
    add(w.scene, rg, M({ vertexColors: true, roughness: 0.9, fog: false }), 0, 0, -1900, false); // backdrop beyond fog range
    // Skier (faces -Z)
    const sk = new THREE.Group();
    const suit = P({ color: 0xd61f1f, roughness: 0.45, clearcoat: 0.3 }), dark = M({ color: 0x15181f, roughness: 0.5 });
    const body = add(sk, new THREE.CapsuleGeometry(0.2, 0.55, 6, 12), suit, 0, 1.05, 0); body.rotation.x = 0.35;
    add(sk, new THREE.CapsuleGeometry(0.11, 0.45, 4, 8), dark, -0.13, 0.5, 0.05).rotation.x = -0.3;
    add(sk, new THREE.CapsuleGeometry(0.11, 0.45, 4, 8), dark, 0.13, 0.5, 0.05).rotation.x = -0.3;
    add(sk, new THREE.SphereGeometry(0.15, 16, 12), P({ color: 0xfafafa, roughness: 0.2, clearcoat: 1 }), 0, 1.55, -0.2);
    add(sk, new THREE.BoxGeometry(0.22, 0.07, 0.06), P({ color: 0xf5a623, metalness: 0.6, roughness: 0.1 }), 0, 1.55, -0.34);
    const skiMat = P({ color: 0x111111, roughness: 0.3, clearcoat: 1 });
    add(sk, new THREE.BoxGeometry(0.08, 0.03, 1.75), skiMat, -0.13, 0.03, -0.1); add(sk, new THREE.BoxGeometry(0.08, 0.03, 1.75), skiMat, 0.13, 0.03, -0.1);
    for (const x of [-0.35, 0.35]) add(sk, new THREE.CylinderGeometry(0.012, 0.012, 1.2, 6), M({ color: 0xbfc5cc, metalness: 0.8, roughness: 0.3 }), x, 0.7, 0.25).rotation.x = 0.6;
    slope.add(sk); this.skier = sk;
    return w;
  },
  reset() {
    Object.assign(this, { s: 0, x: 0, v: 3, head: 0, time: 0, pen: 0, gi: 0, missed: 0 });
    this.place(1);
  },
  idle(dt) { this.place(dt); },
  place(dt) {
    this.skier.position.set(this.x, 0, -this.s);
    this.skier.rotation.set(0, -this.head, -this.head * 0.6 * clamp(this.v / 12, 0, 1));
    const camL = V3(this.x - Math.sin(this.head) * 3, 3.4, -this.s + 7.5), lookL = V3(this.x + Math.sin(this.head) * 4, 0.6, -this.s - 12);
    const camW = this.slope.localToWorld(camL), lookW = this.slope.localToWorld(lookL);
    const cam = this.w.camera;
    cam.position.lerp(camW, 1 - Math.exp(-dt * 6)); cam.lookAt(lookW);
    followSun(this.w, this.slope.localToWorld(V3(this.x, 0, -this.s)));
  },
  update(dt) {
    const c = ctl();
    this.time += dt;
    this.head = damp(this.head, c.tx * 65 * DEG, 3.2, dt);
    const a = G * Math.sin(this.S) * Math.cos(this.head) - 0.05 * G * Math.cos(this.S) - 0.008 * this.v * this.v - 0.6 * Math.abs(Math.sin(this.head)) * this.v;
    this.v = Math.max(0.5, this.v + a * dt);
    const ps = this.s;
    this.s += this.v * Math.cos(this.head) * dt;
    this.x = clamp(this.x + this.v * Math.sin(this.head) * dt, -19, 19);
    this.place(dt);
    const g = this.gates[this.gi];
    if (g && ps < g.s && this.s >= g.s) {
      if (Math.abs(this.x - g.x) < 2.2) { beep(990, 0.06, 'triangle', 0.07); }
      else { this.pen += 3; this.missed++; beep(200, 0.25, 'sawtooth', 0.06); toast('+3 s', '#f87171', 0.8); }
      this.gi++;
    }
    if (Math.random() < Math.abs(Math.sin(this.head)) * this.v * dt * 0.8) noise(0.12, 0.04, 3000);
    for (const t of this.trees) if (Math.abs(t.s - this.s) < 1 && Math.abs(t.x - this.x) < 0.9) { noise(0.6, 0.4, 700); return over(null, 'Блъсна дърво.'); }
    if (this.s > this.L - 20) { beep(660, 0.12, 'triangle', 0.1); beep(990, 0.25, 'triangle', 0.1, 0.12); return over(Math.round((this.time + this.pen) * 100) / 100); }
  },
  hud() { return `<div class="big">${(this.time + this.pen).toFixed(2)} s</div><div class="dim">${Math.round(this.v * 3.6)} km/h · врата ${this.gi}/${this.gates.length} · пропуснати ${this.missed}</div>`; },
};

// =============================================================================
// GAME 4 — Drone canyon (laser = altitude hold)
// =============================================================================
const drone = {
  id: 'drone', title: 'Дрон в каньона', tag: 'лазер + наклон', unit: 'врати',
  icon: '<circle cx="5" cy="6" r="2.5"/><circle cx="19" cy="6" r="2.5"/><circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="M7 8l3 3M17 8l-3 3M7 16l3-3M17 16l-3-3"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/>',
  help: 'Състезателен дрон в пясъчников каньон. Височината се задава от лазера — точно като истински дрон с лазерен висотомер: по-голямо разстояние = по-високо. Наклонът наляво/надясно го премества встрани. Минавай през светещите врати. Пропусната врата или удар в скалата отнема живот. 3 живота.',
  simHelp: 'Без устройство: мишката нагоре/надолу е височината, наляво/надясно — посоката.',
  cx(s) { return Math.sin(s / 140) * 34 + Math.sin(s / 57) * 11; },
  wd(s) { return 48 + Math.sin(s / 90) * 9; },
  wallX(side, s, y) { return this.cx(s) + side * (this.wd(s) / 2 + (fbm(s / 40 + (side > 0 ? 9 : 0), y / 30, 4) - 0.5) * 16 + y * 0.18); },
  build() {
    const w = world({ sky: ['#7fb0dc', '#f2d6b3'], fog: [150, 650], fogColor: '#e9c9a3', sun: [-120, 260, 80], sunI: 3, sh: 30,
      hemi: [0xffe1c0, 0x8a4a2a, 0.6], env: 0.35, far: 2000 });
    const L = 1700; this.L = L; this.w = w;
    const c1 = new THREE.Color('#a9532e'), c2 = new THREE.Color('#e0a36f'), c3 = new THREE.Color('#7a3a22'), tmp = new THREE.Color();
    // Sandstone detail: horizontal strata + grain, used as colour map and bump map
    const rockTex = ctex(512, (g, s) => {
      g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += rand(2, 9)) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${rand(0.04, 0.22)})`; g.fillRect(0, y, s, rand(1, 6)); }
      speckle(g, s, s, ['#000', '#fff', '#777'], 26000, 3);
      for (let i = 0; i < 40; i++) { g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = rand(1, 2.5); g.beginPath(); let x = rand(0, s), y = rand(0, s); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += rand(-12, 12); y += rand(10, 40); g.lineTo(x, y); } g.stroke(); }
    }, [1, 1], false);
    for (const side of [-1, 1]) {
      const NS = 460, NY = 26, pos = [], col = [], idx = [], uv = [];
      for (let i = 0; i < NS; i++) for (let j = 0; j < NY; j++) {
        const s = i * 4 - 100, y = j * 4 - 4;
        pos.push(this.wallX(side, s, y), y, -s); uv.push(s / 22, y / 22);
        const band = 0.5 + 0.5 * Math.sin(y * 0.33 + fbm(s / 30, y / 12) * 4);
        tmp.copy(c1).lerp(c2, band).lerp(c3, clamp((10 - y) / 20, 0, 0.6)).multiplyScalar(0.85 + vnoise(s / 5, y / 5) * 0.3);
        col.push(tmp.r, tmp.g, tmp.b);
      }
      for (let i = 0; i < NS - 1; i++) for (let j = 0; j < NY - 1; j++) {
        const a = i * NY + j, b = a + NY;
        if (side < 0) idx.push(a, b, a + 1, b, b + 1, a + 1); else idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeVertexNormals();
      add(w.scene, g, M({ vertexColors: true, map: rockTex, bumpMap: rockTex, bumpScale: 3, roughness: 0.95, side: THREE.DoubleSide }));
    }
    const sandTex = ctex(256, (g, s) => { g.fillStyle = '#c98b5a'; g.fillRect(0, 0, s, s); speckle(g, s, s, ['#a8673e', '#e2b083', '#8b5232'], 3000, 2.5); }, [40, 400]);
    add(w.scene, new THREE.PlaneGeometry(300, L + 600), M({ map: sandTex, roughness: 1 }), 0, 0, -(L / 2), false).rotation.x = -Math.PI / 2;
    w.scene.children[w.scene.children.length - 1].receiveShadow = true;
    // River ribbon following the canyon
    const rp = [], ri = [];
    for (let i = 0; i <= 240; i++) { const s = i * 8 - 100, x = this.cx(s); rp.push(x - 6, 0.15, -s, x + 6, 0.15, -s); if (i) { const a = (i - 1) * 2; ri.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setIndex(ri); rg.computeVertexNormals();
    add(w.scene, rg, P({ color: 0x2c6b78, roughness: 0.05, metalness: 0.1, clearcoat: 1 }), 0, 0, 0, false).receiveShadow = true;
    // Quadcopter
    const d = new THREE.Group(), carbon = P({ color: 0x1a1d22, roughness: 0.35, clearcoat: 0.8 });
    add(d, new THREE.BoxGeometry(0.22, 0.07, 0.3), carbon);
    add(d, new THREE.BoxGeometry(0.14, 0.05, 0.12), M({ color: 0xf59e0b, roughness: 0.4 }), 0, 0.06, 0);
    this.props = [];
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const arm = add(d, new THREE.BoxGeometry(0.03, 0.02, 0.32), carbon, x * 0.11, 0, z * 0.11); arm.rotation.y = Math.atan2(x, z);
      add(d, new THREE.CylinderGeometry(0.025, 0.025, 0.04, 12), M({ color: 0x9aa3ad, metalness: 0.9, roughness: 0.3 }), x * 0.2, 0.02, z * 0.2);
      const pr = add(d, new THREE.CylinderGeometry(0.11, 0.11, 0.005, 24), M({ color: 0x777777, transparent: true, opacity: 0.35, roughness: 0.4 }), x * 0.2, 0.05, z * 0.2, false);
      this.props.push(pr);
    }
    add(d, new THREE.SphereGeometry(0.015, 8, 6), M({ color: 0x22ff66, emissive: 0x22ff66, emissiveIntensity: 3 }), 0, 0, -0.16, false);
    add(d, new THREE.SphereGeometry(0.015, 8, 6), M({ color: 0xff2222, emissive: 0xff2222, emissiveIntensity: 3 }), 0, 0, 0.16, false);
    this.beam = add(w.scene, new THREE.CylinderGeometry(0.01, 0.01, 1, 6), M({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 2, transparent: true, opacity: 0.55 }), 0, 0, 0, false);
    this.dot = add(w.scene, new THREE.CircleGeometry(0.12, 16), M({ color: 0xff3030, emissive: 0xff0000, emissiveIntensity: 3 }), 0, 0.2, 0, false);
    this.dot.rotation.x = -Math.PI / 2;
    w.scene.add(d); this.drone = d;
    return w;
  },
  reset() {
    for (const g of this.gates || []) { this.w.scene.remove(g.mesh); g.mesh.traverse(o => o.geometry && o.geometry.dispose()); }
    Object.assign(this, { s: 0, x: this.cx(0), y: 10, vx: 0, speed: 15, lives: 3, hits: 0, gi: 0, hurt: 0, time: 0 });
    this.gates = [];
    const stripe = ctex(64, (g, s) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#111' : '#ff7a00'; g.fillRect(i * 8, 0, 8, s); } }, [6, 1]);
    for (let s = 90; s < this.L - 40; s += 70) {
      const gx = this.cx(s) + rand(-0.25, 0.25) * this.wd(s), gy = rand(6, 30);
      const grp = new THREE.Group(), mat = M({ map: stripe, roughness: 0.5, emissive: 0x331100 });
      const IW = 7, IH = 5, T = 0.45;
      add(grp, new THREE.BoxGeometry(IW + 2 * T, T, T), mat, 0, IH / 2 + T / 2, 0); add(grp, new THREE.BoxGeometry(IW + 2 * T, T, T), mat, 0, -IH / 2 - T / 2, 0);
      add(grp, new THREE.BoxGeometry(T, IH, T), mat, -IW / 2 - T / 2, 0, 0); add(grp, new THREE.BoxGeometry(T, IH, T), mat, IW / 2 + T / 2, 0, 0);
      const poleH = Math.max(0.5, gy - IH / 2 - T);
      add(grp, new THREE.CylinderGeometry(0.12, 0.12, poleH, 8), M({ color: 0x555b63, metalness: 0.7, roughness: 0.4 }), 0, -IH / 2 - T - poleH / 2, 0);
      grp.position.set(gx, gy, -s);
      this.w.scene.add(grp);
      this.gates.push({ s, x: gx, y: gy, mesh: grp, mat });
    }
    this.gates[0].mat.emissive.set(0xff6a00);
  },
  idle(dt) { this.place(dt); },
  place(dt) {
    const d = this.drone;
    d.position.set(this.x, this.y, -this.s);
    d.rotation.set(-0.2, 0, -this.vx * 0.035);
    for (const p of this.props) p.rotation.y += dt * 80;
    this.beam.scale.y = this.y; this.beam.position.set(this.x, this.y / 2, -this.s);
    this.dot.position.set(this.x, 0.2, -this.s);
    const cam = this.w.camera;
    // Chase cam looks down the canyon, not straight down -Z, so bends stay in view
    cam.position.lerp(V3(this.x, this.y + 1.0, -this.s + 3.2), 1 - Math.exp(-dt * 6));
    cam.lookAt(lerp(this.x, this.cx(this.s + 18), 0.55), this.y + 0.1, -this.s - 18);
    followSun(this.w, d.position);
    const g = this.gates[this.gi];
    pointAt(g ? V3(g.x, g.y, -g.s) : null, cam);
  },
  update(dt) {
    const c = ctl();
    this.time += dt;
    this.speed = Math.min(26, 15 + this.time * 0.1);
    if (c.h != null) this.y += clamp((2 + c.h * 36 - this.y) * 4, -10, 10) * dt;
    this.vx = (this.vx + c.tx * 32 * dt) * Math.exp(-1.6 * dt);
    const ps = this.s;
    this.s += this.speed * dt; this.x += this.vx * dt;
    this.hurt = Math.max(0, this.hurt - dt);
    this.place(dt);
    const g = this.gates[this.gi];
    if (g && ps < g.s && this.s >= g.s) {
      if (Math.abs(this.x - g.x) < 3.2 && Math.abs(this.y - g.y) < 2.2) { this.hits++; beep(880, 0.08, 'triangle', 0.09); beep(1320, 0.12, 'triangle', 0.07, 0.08); toast('Врата!', '#4ade80', 0.7); g.mat.emissive.set(0x0a5a1a); }
      else { this.lose('Пропусната врата'); g.mat.emissive.set(0x220000); }
      this.gi++;
      if (this.gates[this.gi]) this.gates[this.gi].mat.emissive.set(0xff6a00);
    }
    if (!this.hurt) {
      for (const side of [-1, 1]) if (side * (this.x - this.wallX(side, this.s, this.y)) > -0.6) { this.lose('Удар в скалата'); this.x = this.cx(this.s); this.vx = 0; }
    }
    if (this.lives <= 0) return over(this.hits, 'Дронът е разбит.');
    if (this.s > this.L) return over(this.hits);
  },
  lose(msg) { this.lives--; this.hurt = 1; noise(0.35, 0.3, 900); toast(msg, '#f87171', 0.9); },
  hud() {
    const c = ctl();
    return `<div class="big">${this.hits} врати</div><div class="dim">Живот ${'●'.repeat(Math.max(0, this.lives))}${'○'.repeat(3 - Math.max(0, this.lives))} · височина ${this.y.toFixed(1)} m · ${Math.round(this.speed * 3.6)} km/h${c.ok ? '' : ' · <span style="color:#f59e0b">няма лъч</span>'}</div>`;
  },
};

// =============================================================================
// GAME 5 — Barbell velocity challenge (laser = real bar height)
// =============================================================================
// [kg, colour, radius m, width m] — IWF bumper colours, 450 mm bumpers
const PLATES = [[25, '#c81e1e', 0.225, 0.067], [20, '#1d4ed8', 0.225, 0.057], [15, '#eab308', 0.225, 0.047],
  [10, '#15803d', 0.225, 0.037], [5, '#f1f5f9', 0.114, 0.026], [2.5, '#111827', 0.095, 0.02], [1.25, '#9ca3af', 0.08, 0.015]];
const bar = {
  id: 'bar', title: 'Скоростна щанга', tag: 'лазер · VBT', unit: 'точки',
  icon: '<path d="M2 12h20"/><rect x="4" y="7" width="3" height="10" rx="1"/><rect x="17" y="7" width="3" height="10" rx="1"/><rect x="7.5" y="9" width="1.8" height="6" rx=".6"/><rect x="14.7" y="9" width="1.8" height="6" rx=".6"/>',
  help: 'Истинско VBT упражнение в 3D фитнес. Сензорът стои на щангата и мери пода — 3D щангата повтаря реалното движение в метри. Прави експлозивни повторения: всяко дава точки по средната концентрична скорост. Серията спира по правилото за 20% загуба на скорост — като в истински velocity-based тренинг. Тежестта задай в настройките отдолу.',
  simHelp: 'Без устройство: влачи мишката нагоре бързо (вдигане) и я свали бавно (спускане).',
  build() {
    const w = world({ sky: ['#1a1d24', '#0d0f13'], sun: [2, 6, 3], sunI: 2.2, sh: 4, hemi: [0xffffff, 0x222222, 0.5], env: 0.7, fov: 45, near: 0.05, far: 60 });
    const tileTex = ctex(512, (g, s) => {
      g.fillStyle = '#1c1f24'; g.fillRect(0, 0, s, s); speckle(g, s, s, ['#3a3f47', '#0f1114', '#565d66'], 9000, 2);
      g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(0, 0, s, 2); g.fillRect(0, 0, 2, s);
    }, [12, 12]);
    add(w.scene, new THREE.PlaneGeometry(12, 12), M({ map: tileTex, roughness: 0.9 }), 0, 0, 0, false).rotation.x = -Math.PI / 2;
    w.scene.children[w.scene.children.length - 1].receiveShadow = true;
    // Platform: wood centre, rubber sides
    add(w.scene, new THREE.BoxGeometry(1.2, 0.04, 2.4), M({ map: woodTex('#b98b57', '#6e4a28', 6, [1, 1]), roughness: 0.55 }), 0, 0.02, 0);
    add(w.scene, new THREE.BoxGeometry(0.6, 0.04, 2.4), M({ color: 0x141619, roughness: 0.95 }), -0.9, 0.02, 0);
    add(w.scene, new THREE.BoxGeometry(0.6, 0.04, 2.4), M({ color: 0x141619, roughness: 0.95 }), 0.9, 0.02, 0);
    // Walls
    const conc = ctex(512, (g, s) => { g.fillStyle = '#8d9096'; g.fillRect(0, 0, s, s); speckle(g, s, s, ['#6f7379', '#a3a6ab', '#5e6167'], 12000, 3); }, [4, 2]);
    add(w.scene, new THREE.PlaneGeometry(12, 5), M({ map: conc, roughness: 0.95 }), 0, 2.5, -3, false).receiveShadow = true;
    const side = add(w.scene, new THREE.PlaneGeometry(12, 5), M({ map: conc.clone(), roughness: 0.95 }), -4, 2.5, 0, false); side.rotation.y = Math.PI / 2;
    // Power rack
    const steel = M({ color: 0x1b1d21, roughness: 0.45, metalness: 0.7 });
    for (const [x, z] of [[-1.1, -1.4], [1.1, -1.4], [-1.1, -0.6], [1.1, -0.6]]) add(w.scene, new THREE.BoxGeometry(0.075, 2.3, 0.075), steel, x, 1.15, z);
    for (const z of [-1.4, -0.6]) add(w.scene, new THREE.BoxGeometry(2.3, 0.075, 0.075), steel, 0, 2.3, z);
    for (const x of [-1.1, 1.1]) add(w.scene, new THREE.BoxGeometry(0.075, 0.075, 0.9), steel, x, 2.3, -1);
    // Ceiling lights (emissive strips + spots)
    for (const x of [-1.5, 1.5]) {
      add(w.scene, new THREE.BoxGeometry(0.15, 0.04, 2.5), M({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 2 }), x, 3.6, 0, false);
      const sp = new THREE.SpotLight(0xfff4e0, 18, 8, 0.9, 0.6); sp.position.set(x, 3.5, 0.5); sp.target.position.set(0, 0, 0); w.scene.add(sp, sp.target);
    }
    // Velocity display on the wall (canvas texture)
    this.scr = document.createElement('canvas'); this.scr.width = 768; this.scr.height = 320;
    this.scrTex = new THREE.CanvasTexture(this.scr); this.scrTex.colorSpace = THREE.SRGBColorSpace;
    add(w.scene, new THREE.BoxGeometry(1.7, 0.75, 0.05), M({ color: 0x0a0a0a, roughness: 0.3 }), 0, 2.2, -2.97);
    add(w.scene, new THREE.PlaneGeometry(1.6, 0.67), M({ map: this.scrTex, emissive: 0xffffff, emissiveMap: this.scrTex, emissiveIntensity: 0.9 }), 0, 2.2, -2.94, false);
    // Barbell
    this.barbell = new THREE.Group();
    const chrome = P({ color: 0xd9dde2, metalness: 1, roughness: 0.18 });
    const shaft = add(this.barbell, new THREE.CylinderGeometry(0.014, 0.014, 1.31, 16), M({ color: 0xa7adb5, metalness: 1, roughness: 0.42 }));
    shaft.rotation.z = Math.PI / 2;
    for (const sg of [-1, 1]) {
      add(this.barbell, new THREE.CylinderGeometry(0.025, 0.025, 0.415, 20), chrome, sg * 0.86, 0, 0).rotation.z = Math.PI / 2;
      add(this.barbell, new THREE.CylinderGeometry(0.04, 0.04, 0.03, 20), chrome, sg * 0.64, 0, 0).rotation.z = Math.PI / 2;
    }
    this.plateGroup = new THREE.Group(); this.barbell.add(this.plateGroup);
    w.scene.add(this.barbell);
    w.camera.position.set(2.2, 1.45, 2.9); w.camera.lookAt(0, 0.85, -0.6);
    this.w = w;
    return w;
  },
  loadPlates() {
    this.plateGroup.traverse(o => o.geometry && o.geometry.dispose());
    this.plateGroup.clear();
    let side = Math.max(0, (cfg.kg - 20) / 2);
    const list = [];
    for (const [kg, color, r, wd] of PLATES) while (side >= kg - 1e-6) { list.push([color, r, wd]); side -= kg; }
    for (const sg of [-1, 1]) {
      let x = 0.67;
      for (const [color, r, wd] of list) {
        const m = add(this.plateGroup, new THREE.CylinderGeometry(r, r, wd, 48), M({ color, roughness: 0.75 }), sg * (x + wd / 2), 0, 0);
        m.rotation.z = Math.PI / 2;
        add(this.plateGroup, new THREE.CylinderGeometry(0.05, 0.05, wd + 0.004, 24), P({ color: 0xcfd4da, metalness: 1, roughness: 0.2 }), sg * (x + wd / 2), 0, 0).rotation.z = Math.PI / 2;
        x += wd + 0.002;
      }
    }
    this.rest = list.length ? Math.max(...list.map(p => p[1])) : 0.225;
    if (list.length && list[0][1] < 0.2) this.rest = 0.225; // small plates only: bar on blocks
  },
  reset() {
    this.loadPlates();
    const y = (ctl().h || 0) * this.rom();
    Object.assign(this, { reps: [], score: 0, phase: 'down', bottom: y, startPos: y, startT: 0, t: 0, lastRep: 0, y });
    this.drawScreen();
  },
  rom() { return Math.max(0.15, (cfg.maxMm - cfg.minMm) / 1000); },
  idle(dt) { this.place(dt); },
  place(dt) {
    const c = ctl();
    if (c.h != null) this.y = damp(this.y, c.h * this.rom(), 30, dt);
    this.barbell.position.set(0, this.rest + this.y, 0.1);
  },
  update(dt) {
    this.place(dt);
    this.t += dt;
    const c = ctl(), v = c.vel, pos = c.h != null ? c.h * this.rom() : this.y; // undamped for timing
    if (this.t < 0.5) { this.bottom = pos; this.bottomT = this.t; return; } // settle: ignore start-up transients
    if (this.phase === 'down') {
      // bottomT = last moment the bar was at the bottom (start of the concentric phase)
      if (pos <= this.bottom + 0.003) { this.bottom = Math.min(this.bottom, pos); this.bottomT = this.t; }
      if (v > 0.12 && pos - this.bottom > 0.01) { this.phase = 'up'; this.startPos = this.bottom; this.startT = this.bottomT; this.top = pos; this.topT = this.t; }
    } else if (pos > this.top + 0.002) { this.top = pos; this.topT = this.t; } // 2 mm: ignore asymptotic creep / sensor noise
    else if (v < 0.03 || this.t - this.topT > 0.4) {
      const disp = this.top - this.startPos, dur = this.topT - this.startT;
      // a real concentric phase lasts >= 0.15 s; shorter = sensor glitch or pointer jump
      if (disp > Math.max(0.1, 0.35 * this.rom()) && dur > 0.15) this.rep(disp / dur, disp);
      this.phase = 'down'; this.bottom = pos; this.bottomT = this.t;
    }
    if (this.t - this.lastRep > 25) return over(this.score, 'Без повторение 25 s.');
  },
  rep(mcv, disp) {
    this.reps.push(mcv); this.lastRep = this.t;
    const pts = Math.round(mcv * 100);
    this.score += pts;
    const bestV = Math.max(...this.reps), loss = 1 - mcv / bestV;
    beep(500 + mcv * 400, 0.12, 'triangle', 0.1);
    toast(`${mcv.toFixed(2)} m/s`, mcv >= bestV * 0.9 ? '#4ade80' : '#fbbf24', 0.9);
    this.drawScreen();
    if (this.reps.length >= 3 && loss > 0.2) { setTimeout(() => state === 'play' && over(this.score, `Загуба на скорост ${Math.round(loss * 100)}% — серията спира.`), 600); }
  },
  drawScreen() {
    const g = this.scr.getContext('2d'), W = 768, H = 320;
    g.fillStyle = '#05070a'; g.fillRect(0, 0, W, H);
    const last = this.reps[this.reps.length - 1];
    g.fillStyle = '#38bdf8'; g.font = '800 120px -apple-system, Segoe UI, sans-serif'; g.textBaseline = 'top';
    g.fillText(last ? last.toFixed(2) : '0.00', 30, 30);
    g.fillStyle = '#8ea0bc'; g.font = '600 34px -apple-system, Segoe UI, sans-serif';
    g.fillText('m/s · средна концентрична', 34, 160);
    g.fillText(`${cfg.kg} kg · ${this.reps.length} повт. · ${last ? Math.round(cfg.kg * G * last) + ' W' : '—'}`, 34, 205);
    const bestV = this.reps.length ? Math.max(...this.reps) : 1;
    this.reps.slice(-10).forEach((v, i) => {
      const h = v / Math.max(bestV, 0.01) * 230;
      g.fillStyle = v >= bestV * 0.8 ? '#22c55e' : '#ef4444';
      g.fillRect(470 + i * 29, 290 - h, 22, h);
    });
    g.strokeStyle = '#f59e0b'; g.setLineDash([8, 6]); g.beginPath(); g.moveTo(465, 290 - 0.8 * 230); g.lineTo(760, 290 - 0.8 * 230); g.stroke();
    this.scrTex.needsUpdate = true;
  },
  hud() {
    const c = ctl(), last = this.reps[this.reps.length - 1];
    return `<div class="big">${this.score} т.</div><div class="dim">${this.reps.length} повт. · последно ${last ? last.toFixed(2) : '—'} m/s · скорост ${c.vel.toFixed(2)} m/s${c.ok ? '' : ' · <span style="color:#f59e0b">няма лъч</span>'}</div>`;
  },
};

// =============================================================================
// GAME 6 — Bowling (yaw aim + swing speed)
// =============================================================================
const LANE_W = 1.0541, PIN_Z = -18.29, PIN_SP = 0.3048, BALL_R = 0.109, PIN_R = 0.06, FRAMES = 5;
function bowlScore(rolls) {
  let s = 0, i = 0;
  for (let f = 0; f < FRAMES && i < rolls.length; f++) {
    if (rolls[i] === 10) { s += 10 + (rolls[i + 1] || 0) + (rolls[i + 2] || 0); i++; }
    else { const two = rolls[i] + (rolls[i + 1] || 0); s += two === 10 ? 10 + (rolls[i + 2] || 0) : two; i += 2; }
  }
  return s;
}
const bowling = {
  id: 'bowling', title: 'Боулинг', tag: 'посока + замах', unit: 'точки',
  icon: '<circle cx="9" cy="14" r="6"/><circle cx="7.5" cy="12" r=".8" fill="currentColor"/><circle cx="10" cy="11.5" r=".8" fill="currentColor"/><path d="M18 3c1.2 0 1.5 1.5 1 3 1.5 2 1.5 5 0 7-.5 1-2.5 1-3 0-1.5-2-1.5-5 0-7-.5-1.5-.2-3 1-3z"/>',
  help: 'Истинска писта от клен (18,29 m) и 10 кегли с реална физика на сблъсъците. Насочи — завърти устройството хоризонтално наляво/надясно (оранжевата линия показва посоката). Когато светне „Готов“, замахни: скоростта на топката идва от пиковата ъглова скорост на замаха. 5 рамки със стандартно точкуване (страйк, спеър).',
  simHelp: 'Без устройство: мишката насочва, задръж интервал (или бутона на мишката) и пусни — силата трепти.',
  simW: 10,
  build() {
    const w = world({ sky: ['#0c0e14', '#05060a'], sun: [1.5, 6, 2], sunI: 1.4, sh: 4, hemi: [0xbfcfff, 0x201a14, 0.35], env: 0.9, fov: 46, near: 0.05, far: 80 });
    this.w = w;
    const laneTex = woodTex('#e2c294', '#a77a48', 39, [1, 8], true);
    const laneMat = P({ map: laneTex, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05 });
    for (const off of [-2.0, 0, 2.0]) {
      add(w.scene, new THREE.BoxGeometry(LANE_W, 0.05, 25), laneMat, off, -0.025, -10.5);
      for (const sg of [-1, 1]) {
        add(w.scene, new THREE.BoxGeometry(0.235, 0.02, 20), M({ color: 0x2b2f36, roughness: 0.3, metalness: 0.6 }), off + sg * (LANE_W / 2 + 0.118), -0.07, -9.5);
        add(w.scene, new THREE.BoxGeometry(0.15, 0.06, 20), M({ color: 0x1c1f26, roughness: 0.4 }), off + sg * (LANE_W / 2 + 0.31), 0, -9.5);
      }
      // Arrows at 4.57 m and dots at 2.1 m
      const ink = M({ color: 0x5a3415, roughness: 0.3 });
      for (const k of [5, 10, 15, 20, 25, 30, 35]) {
        const x = off + (-0.5 + k / 39) * LANE_W;
        const tri = add(w.scene, new THREE.CircleGeometry(0.035, 3), ink, x, 0.001, -4.57 - Math.abs(20 - k) * 0.03, false);
        tri.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
        const dot = add(w.scene, new THREE.CircleGeometry(0.008, 12), ink, x, 0.001, -2.1, false); dot.rotation.x = -Math.PI / 2;
      }
      add(w.scene, new THREE.PlaneGeometry(LANE_W, 0.01), M({ color: 0x111111 }), off, 0.001, 0, false).rotation.x = -Math.PI / 2;
    }
    // Approach, pit, masking unit with neon
    add(w.scene, new THREE.PlaneGeometry(8, 6), P({ map: woodTex('#cfa877', '#8b6239', 20, [3, 3], true), roughness: 0.3, clearcoat: 0.6 }), 0, -0.001, 3, false).rotation.x = -Math.PI / 2;
    add(w.scene, new THREE.BoxGeometry(8, 0.6, 1), M({ color: 0x050505, roughness: 1 }), 0, -0.3, -20.3);
    add(w.scene, new THREE.BoxGeometry(8, 1.2, 0.2), M({ color: 0x10131c, roughness: 0.6 }), 0, 1.4, -19.3);
    add(w.scene, new THREE.BoxGeometry(7.6, 0.05, 0.05), M({ color: 0xff2bd6, emissive: 0xff2bd6, emissiveIntensity: 3 }), 0, 0.85, -19.19, false);
    add(w.scene, new THREE.BoxGeometry(7.6, 0.05, 0.05), M({ color: 0x22d3ee, emissive: 0x22d3ee, emissiveIntensity: 3 }), 0, 1.95, -19.19, false);
    add(w.scene, new THREE.PlaneGeometry(8, 3), M({ color: 0x07080c, roughness: 1 }), 0, 1, -20.8, false);
    for (const z of [-17.5, -10, -3]) { const sp = new THREE.SpotLight(0xfff1dc, 30, 14, 0.7, 0.5, 1.5); sp.position.set(0, 4, z); sp.target.position.set(0, 0, z - 1.5); sp.castShadow = z === -17.5; w.scene.add(sp, sp.target); }
    // Pins: lathe with real proportions
    const prof = [[0, 0], [0.0258, 0], [0.0378, 0.02], [0.0484, 0.06], [0.0605, 0.115], [0.0582, 0.15], [0.045, 0.19], [0.0275, 0.24],
      [0.0225, 0.265], [0.025, 0.3], [0.0315, 0.33], [0.03, 0.355], [0.022, 0.372], [0.008, 0.381], [0, 0.381]].map(([r, y]) => new THREE.Vector2(r, y));
    const pinTex = ctex(64, (g, s, h) => {
      g.fillStyle = '#fbfbf8'; g.fillRect(0, 0, s, h);
      g.fillStyle = '#c1121f'; for (const v of [0.53, 0.6]) g.fillRect(0, h * (1 - v - 0.03), s, h * 0.03);
    }, [1, 1], true, 256);
    const pinGeo = new THREE.LatheGeometry(prof, 28), pinMat = P({ map: pinTex, roughness: 0.25, clearcoat: 1 });
    this.pinMeshes = [];
    for (let i = 0; i < 10; i++) this.pinMeshes.push(add(w.scene, pinGeo, pinMat));
    // Ball with marbled resin + finger holes
    const ballTex = ctex(512, (g, s, h) => {
      g.fillStyle = '#3b0d6b'; g.fillRect(0, 0, s, h);
      for (let i = 0; i < 70; i++) { g.strokeStyle = ['#7c3aed', '#c026d3', '#1e1b4b'][i % 3]; g.globalAlpha = rand(0.15, 0.5); g.lineWidth = rand(2, 9); g.beginPath(); let x = rand(0, s), y = rand(0, h); g.moveTo(x, y); for (let k = 0; k < 8; k++) { x += rand(-60, 60); y += rand(-30, 30); g.lineTo(x, y); } g.stroke(); }
      g.globalAlpha = 1; g.fillStyle = '#050505';
      for (const [x, y, r] of [[0.25, 0.3, 9], [0.22, 0.42, 9], [0.31, 0.38, 11]]) { g.beginPath(); g.arc(x * s, y * h, r, 0, 7); g.fill(); }
    }, [1, 1], true, 256);
    this.ball = add(w.scene, new THREE.SphereGeometry(BALL_R, 48, 24), P({ map: ballTex, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03 }));
    this.aimLine = add(w.scene, new THREE.PlaneGeometry(0.02, 5), M({ color: 0xff9a1a, emissive: 0xff7a00, emissiveIntensity: 1.2, transparent: true, opacity: 0.6 }), 0, 0.002, -2.5, false);
    this.aimLine.rotation.x = -Math.PI / 2;
    this.sw = new Swing('gyro');
    return w;
  },
  rack() {
    this.pins = [];
    let i = 0;
    for (let row = 0; row < 4; row++) for (let k = 0; k <= row; k++) {
      this.pins.push({ x: (k - row / 2) * PIN_SP, z: PIN_Z - row * PIN_SP * 0.866, vx: 0, vz: 0, down: false, gone: false, ang: 0, dir: [0, -1], mesh: this.pinMeshes[i++] });
    }
  },
  reset() {
    Object.assign(this, { rolls: [], frame: 0, roll: 0, rolling: false, settle: 0, standingBefore: 10, lastStart: 0, waiting: false, rollT: 0, launchV: 0 });
    this.rack(); this.newBall(); this.sw.reset(); this.place(0);
  },
  newBall() { Object.assign(this, { bx: 0, bz: 0.6, bvx: 0, bvz: 0, gutter: false, rolling: false, inPit: false }); this.ball.visible = true; },
  feed(a, w, dt) { if (!this.rolling && !this.waiting) this.sw.feed(a, w, dt); },
  idle(dt) { this.place(dt); },
  place(dt) {
    for (const p of this.pins) {
      p.mesh.visible = !p.gone;
      p.mesh.position.set(p.x, Math.sin(p.ang) * 0.06, p.z);
      p.mesh.quaternion.setFromAxisAngle(V3(p.dir[1], 0, -p.dir[0]).normalize(), p.ang);
    }
    this.ball.position.set(this.bx, this.gutter ? BALL_R - 0.07 : BALL_R, this.bz);
    const cam = this.w.camera;
    const cz = this.rolling ? Math.max(this.bz + 2.6, -13) : 2.4;
    cam.position.lerp(V3(this.rolling ? this.bx * 0.5 : 0, this.rolling ? 1.0 : 1.55, cz), 1 - Math.exp(-dt * 4));
    cam.lookAt(0, 0.15, Math.min(cz - 8, -12));
    const aim = (this.sw.phase === 'ready' || this.sw.phase === 'arm') && !this.rolling;
    this.aimLine.visible = aim && state === 'play';
    if (aim) { const ang = ctl().aimX * 0.3 * DEG; this.aimLine.rotation.z = -ang; this.aimLine.position.set(Math.sin(ang) * 2.5, 0.002, 0.6 - Math.cos(ang) * 2.5); }
  },
  update(dt) {
    const r = this.sw.take();
    if (r) {
      const v = clamp(1.5 + r.w * 0.85, 2.5, 11), ang = r.aim.aimX * 0.3 * DEG;
      this.bvx = v * Math.sin(ang); this.bvz = -v * Math.cos(ang);
      this.rolling = true; this.settle = 0; this.launchV = v;
      noise(0.6, 0.08, 300);
    }
    if (this.rolling) this.physics(dt);
    this.place(dt);
  },
  physics(dt) {
    const n = 6, h = dt / n;
    for (let k = 0; k < n; k++) {
      if (!this.inPit) {
        const sp = Math.hypot(this.bvx, this.bvz), dec = Math.max(0, 1 - 0.12 * h / Math.max(sp, 0.01));
        this.bvx *= dec; this.bvz *= dec;
        this.bx += this.bvx * h; this.bz += this.bvz * h;
        if (!this.gutter && Math.abs(this.bx) > LANE_W / 2) { this.gutter = true; this.bvx = 0; this.bx = Math.sign(this.bx) * (LANE_W / 2 + 0.11); beep(120, 0.4, 'sine', 0.05); }
        if (this.bz < -19.5) { this.inPit = true; this.ball.visible = false; }
        if (!this.gutter) for (const p of this.pins) if (!p.gone) this.collide({ m: 7, r: BALL_R, ball: true }, p);
      }
      for (let i = 0; i < 10; i++) for (let j = i + 1; j < 10; j++) if (!this.pins[i].gone && !this.pins[j].gone) this.collide(this.pins[i], this.pins[j]);
      for (const p of this.pins) {
        if (p.gone) continue;
        const sp = Math.hypot(p.vx, p.vz);
        if (sp > 0) { const dec = Math.max(0, 1 - 1.6 * h / sp); p.vx *= dec; p.vz *= dec; }
        p.x += p.vx * h; p.z += p.vz * h;
        if (p.down && p.ang < Math.PI / 2) p.ang = Math.min(Math.PI / 2, p.ang + h * 5);
        if (p.z < -19.3 || Math.abs(p.x) > LANE_W / 2 + 0.05) { p.gone = true; p.down = true; }
      }
    }
    const moving = this.pins.some(p => !p.gone && Math.hypot(p.vx, p.vz) > 0.04) || !this.inPit;
    this.settle = moving ? 0 : this.settle + dt;
    this.rollT = (this.rollT || 0) + dt;
    if (this.settle > 0.9 || this.rollT > 9) { this.rollT = 0; this.endRoll(); }
  },
  collide(a, b) {
    const ax = a.ball ? this.bx : a.x, az = a.ball ? this.bz : a.z;
    const dx = b.x - ax, dz = b.z - az, d = Math.hypot(dx, dz), rr = (a.r || PIN_R) + PIN_R;
    if (d >= rr || d < 1e-6) return;
    const nx = dx / d, nz = dz / d, ma = a.m || 1.5, mb = 1.5;
    const avx = a.ball ? this.bvx : a.vx, avz = a.ball ? this.bvz : a.vz;
    const rel = (avx - b.vx) * nx + (avz - b.vz) * nz;
    const push = (rr - d) / 2;
    if (a.ball) { this.bx -= nx * push * 0.2; this.bz -= nz * push * 0.2; } else { a.x -= nx * push; a.z -= nz * push; }
    b.x += nx * push; b.z += nz * push;
    if (rel <= 0) return;
    const j = (1 + 0.75) * rel / (1 / ma + 1 / mb);
    if (a.ball) { this.bvx -= j / ma * nx; this.bvz -= j / ma * nz; } else { a.vx -= j / ma * nx; a.vz -= j / ma * nz; }
    b.vx += j / mb * nx; b.vz += j / mb * nz;
    for (const p of a.ball ? [b] : [a, b]) if (!p.down && Math.hypot(p.vx, p.vz) > 0.25) { p.down = true; p.dir = [p.vx, p.vz]; }
    if (rel > 0.5) noise(0.15, Math.min(0.35, rel * 0.06), 2400);
  },
  endRoll() {
    this.rolling = false;
    const standing = this.pins.filter(p => !p.down).length;
    const knocked = this.standingBefore - standing;
    this.rolls.push(knocked);
    if (knocked === 10 && this.standingBefore === 10) toast('СТРАЙК!', '#fbbf24', 1.4);
    else if (standing === 0) toast('СПЕЪР!', '#38bdf8', 1.3);
    else toast(knocked ? `${knocked} кегли` : 'Нула', '#fff', 1);
    // Standard frame flow; the last frame grants bonus rolls after a strike or spare
    let action;
    if (this.frame < FRAMES - 1) action = standing === 0 || this.roll === 1 ? 'next' : 'continue';
    else {
      const fr = this.rolls.slice(this.lastStart);
      if (this.roll === 0) action = standing === 0 ? 'rack' : 'continue';
      else if (this.roll === 1) action = fr[0] === 10 || fr[0] + fr[1] === 10 ? (standing === 0 ? 'rack' : 'continue') : 'end';
      else action = 'end';
    }
    this.waiting = true;
    if (action === 'end') { setTimeout(() => state === 'play' && over(bowlScore(this.rolls)), 1200); return; }
    setTimeout(() => {
      this.waiting = false;
      if (state !== 'play') return;
      if (action === 'next') { this.frame++; this.roll = 0; this.rack(); this.standingBefore = 10; if (this.frame === FRAMES - 1) this.lastStart = this.rolls.length; }
      else if (action === 'rack') { this.roll++; this.rack(); this.standingBefore = 10; }
      else { this.roll++; for (const p of this.pins) if (p.down) p.gone = true; this.standingBefore = standing; }
      this.newBall(); this.sw.reset();
    }, 1100);
  },
  hud() {
    return `<div class="big">${bowlScore(this.rolls)}</div><div class="dim">Рамка ${Math.min(this.frame + 1, FRAMES)}/${FRAMES} · хвърляне ${this.roll + 1}${this.launchV ? ` · последна топка ${(this.launchV * 3.6).toFixed(0)} km/h` : ''}</div>${this.rolling || this.waiting ? '' : this.sw.label()}`;
  },
};

// =============================================================================
// GAME 7 — Basketball (vertical push = shot power, yaw = direction)
// =============================================================================
const RIM_Y = 3.05, RIM_R = 0.2286, BB_R = 0.12, BOARD_Z = -0.375, V_IDEAL = 1.4;
const SPOTS = [[0, 4.2], [-2.4, 3.6], [2.4, 3.6], [-4, 1], [4, 1], [0, 6.95], [-4.9, 4.9], [4.9, 4.9], [-6.6, 0.6], [6.6, 0.6]];
const hoops = {
  id: 'hoops', title: 'Баскетбол', tag: 'тласък + посока', unit: 'точки',
  icon: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3v18M5.6 5.6c3 3 3 9.8 0 12.8M18.4 5.6c-3 3-3 9.8 0 12.8"/>',
  help: 'Стрелба от 10 позиции — наказателни, полуразстояние и тройки. Посоката идва от хоризонталното завъртане на устройството, а силата — от пиковата вертикална скорост на тласъка нагоре (като при истинска стрелба). Идеалният тласък е около 1,4 m/s. Ринг, табло и пода са с реални размери и отскоци.',
  simHelp: 'Без устройство: мишката насочва, задръж интервал (или бутона на мишката) и пусни — силата трепти.',
  build() {
    const w = world({ sky: ['#1b1f2a', '#0b0d12'], sun: [3, 10, 6], sunI: 2.2, sh: 9, hemi: [0xfff6e8, 0x3a2a1a, 0.9], env: 1.0, fov: 52, near: 0.05, far: 100 });
    this.w = w;
    // Parquet + painted lines on one canvas (16 x 15 m)
    const floorTex = ctex(2048, (g, s) => {
      g.fillStyle = '#c99a62'; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '90,50,20' : '255,230,190'},${rand(0.03, 0.12)})`; g.fillRect(0, i * s / 160, s, s / 160); }
      for (let i = 0; i < 2000; i++) { g.fillStyle = 'rgba(70,40,15,.08)'; g.fillRect(rand(0, s), rand(0, s), rand(20, 120), 1); }
      const k = s / 16, X = x => (x + 8) * k, Z = z => (z + 1.575) * k;
      g.fillStyle = 'rgba(30,64,175,.85)'; g.fillRect(X(-2.45), Z(-1.575), 4.9 * k, 5.8 * k);
      g.strokeStyle = '#fff'; g.lineWidth = 0.05 * k;
      g.strokeRect(X(-2.45), Z(-1.575), 4.9 * k, 5.8 * k);
      g.beginPath(); g.arc(X(0), Z(4.225), 1.8 * k, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(X(-6.6), Z(-1.575)); g.lineTo(X(-6.6), Z(0)); g.arc(X(0), Z(0), 6.75 * k, Math.PI - Math.acos(6.6 / 6.75), Math.acos(6.6 / 6.75), true); g.lineTo(X(6.6), Z(-1.575)); g.stroke();
      g.beginPath(); g.moveTo(X(-8), Z(-1.575)); g.lineTo(X(8), Z(-1.575)); g.stroke();
    });
    const fl = add(w.scene, new THREE.PlaneGeometry(16, 16), P({ map: floorTex, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 }), 0, 0, 6.425, false);
    fl.rotation.x = -Math.PI / 2; fl.receiveShadow = true;
    // Arena walls and lights
    const wall = M({ color: 0x1e2430, roughness: 0.9 });
    add(w.scene, new THREE.PlaneGeometry(30, 12), wall, 0, 6, -4, false);
    for (const x of [-9, 9]) { const p = add(w.scene, new THREE.PlaneGeometry(30, 12), wall, x, 6, 6, false); p.rotation.y = -Math.sign(x) * Math.PI / 2; }
    for (const [x, z] of [[-4, 2], [4, 2], [0, 7]]) { const sp = new THREE.SpotLight(0xfff3e0, 60, 20, 0.8, 0.5, 1.3); sp.position.set(x, 9, z); sp.target.position.set(x * 0.3, 0, z - 1); sp.castShadow = z === 2 && x < 0; w.scene.add(sp, sp.target); }
    // Backboard, rim, net, support
    const glass = P({ color: 0xffffff, roughness: 0.04, transparent: true, opacity: 0.22, clearcoat: 1 });
    add(w.scene, new THREE.BoxGeometry(1.8, 1.05, 0.03), glass, 0, 3.425, BOARD_Z - 0.015, false);
    const white = M({ color: 0xffffff, roughness: 0.4 });
    const frame = (x, y, wd, ht) => add(w.scene, new THREE.BoxGeometry(wd, ht, 0.035), white, x, y, BOARD_Z - 0.01, false);
    frame(0, 3.94, 1.8, 0.05); frame(0, 2.91, 1.8, 0.05); frame(-0.875, 3.425, 0.05, 1.05); frame(0.875, 3.425, 0.05, 1.05);
    frame(0, 3.5, 0.59, 0.05); frame(0, 3.08, 0.59, 0.05); frame(-0.27, 3.29, 0.05, 0.45); frame(0.27, 3.29, 0.05, 0.45);
    const rimMat = P({ color: 0xff5a1f, metalness: 0.6, roughness: 0.3, clearcoat: 0.5 });
    add(w.scene, new THREE.TorusGeometry(RIM_R, 0.009, 12, 48), rimMat, 0, RIM_Y, 0).rotation.x = Math.PI / 2;
    add(w.scene, new THREE.BoxGeometry(0.05, 0.02, 0.16), rimMat, 0, RIM_Y, BOARD_Z + 0.08);
    const steel = M({ color: 0x2b3139, metalness: 0.7, roughness: 0.4 });
    add(w.scene, new THREE.BoxGeometry(0.2, 3.9, 0.2), steel, 0, 1.95, -1.9);
    add(w.scene, new THREE.BoxGeometry(0.12, 0.12, 1.5), steel, 0, 3.4, -1.15);
    const netPts = [];
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2, b = (i + 1) / 12 * Math.PI * 2;
      netPts.push(RIM_R * Math.cos(a), 0, RIM_R * Math.sin(a), 0.13 * Math.cos(b), -0.42, 0.13 * Math.sin(b));
      netPts.push(RIM_R * Math.cos(b), 0, RIM_R * Math.sin(b), 0.13 * Math.cos(a), -0.42, 0.13 * Math.sin(a));
    }
    const ng = new THREE.BufferGeometry(); ng.setAttribute('position', new THREE.Float32BufferAttribute(netPts, 3));
    this.net = new THREE.LineSegments(ng, new THREE.LineBasicMaterial({ color: 0xffffff })); this.net.position.set(0, RIM_Y, 0); w.scene.add(this.net);
    // Ball with pebble + seams
    const bt = ctex(1024, (g, s, h) => {
      g.fillStyle = '#d4621f'; g.fillRect(0, 0, s, h); speckle(g, s, h, ['#a9481a', '#e47a33'], 30000, 2);
      g.strokeStyle = '#1a0f08'; g.lineWidth = 7;
      g.beginPath(); g.moveTo(0, h / 2); g.lineTo(s, h / 2); g.stroke();
      for (const x of [0, s / 2, s]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
      for (const c of [s / 4, 3 * s / 4]) { g.beginPath(); for (let y = 0; y <= h; y += 4) g.lineTo(c + Math.sin(y / h * Math.PI) * s * 0.12 * (c < s / 2 ? 1 : -1), y); g.stroke(); }
    }, [1, 1], true, 512);
    this.ball = add(w.scene, new THREE.SphereGeometry(BB_R, 48, 24), M({ map: bt, roughness: 0.75 }));
    this.sw = new Swing('acc');
    return w;
  },
  reset() { Object.assign(this, { shot: 0, score: 0, made: 0, flying: false, t: 0, netT: 0, msg: '' }); this.setup(); },
  setup() {
    const [x, z] = SPOTS[this.shot];
    this.spot = V3(x, 2.1, z); this.flying = false; this.scored = false;
    this.p = this.spot.clone(); this.v = V3(); this.sw.reset();
    this.three = Math.hypot(x, z) > 6.7;
  },
  feed(a, w, dt) { if (!this.flying) this.sw.feed(a, w, dt); },
  idle(dt) { this.place(dt); },
  place(dt) {
    const toRim = V3(-this.spot.x, 0, -this.spot.z).normalize();
    this.ball.position.copy(this.p);
    const cam = this.w.camera;
    const camPos = this.spot.clone().addScaledVector(toRim, -1.7).add(V3(0.35, -0.1, 0));
    cam.position.lerp(camPos, 1 - Math.exp(-dt * 4));
    const look = this.flying ? this.p.clone().lerp(V3(0, RIM_Y, 0), 0.5) : V3(0, RIM_Y - 0.3, 0);
    this.look = this.look ? this.look.lerp(look, 1 - Math.exp(-dt * 4)) : look;
    cam.lookAt(this.look);
    this.netT = Math.max(0, this.netT - dt);
    this.net.scale.y = 1 + Math.sin(this.netT * 30) * this.netT * 0.4;
  },
  update(dt) {
    const r = this.sw.take();
    if (r && !this.flying) {
      const d = Math.hypot(this.spot.x, this.spot.z), dh = RIM_Y - this.spot.y, th = 52 * DEG;
      const vIdeal = Math.sqrt(G * d * d / (2 * Math.cos(th) ** 2 * (d * Math.tan(th) - dh)));
      // ponytail: push velocity is scaled to release speed at 0.3 sensitivity — 1:1 would need ±1% repeatability
      const v0 = vIdeal * (1 + 0.3 * (r.v / V_IDEAL - 1));
      const dir = V3(-this.spot.x, 0, -this.spot.z).normalize().applyAxisAngle(V3(0, 1, 0), -r.aim.aimX * 0.5 * DEG);
      this.v = dir.multiplyScalar(v0 * Math.cos(th)); this.v.y = v0 * Math.sin(th);
      this.flying = true; this.t = 0; this.lastV = r.v;
      this.msg = `тласък ${r.v.toFixed(2)} m/s (идеал ≈ ${V_IDEAL})`;
    }
    if (this.flying) this.physics(dt);
    this.place(dt);
  },
  physics(dt) {
    const n = 10, h = dt / n, p = this.p, v = this.v;
    for (let i = 0; i < n; i++) {
      v.y -= G * h; p.addScaledVector(v, h);
      // Rim (torus) contact
      const hx = p.x, hz = p.z, hl = Math.hypot(hx, hz) || 1e-6;
      const q = V3(hx / hl * RIM_R, RIM_Y, hz / hl * RIM_R), dv = p.clone().sub(q), d = dv.length();
      if (d < BB_R + 0.009) {
        const nrm = dv.divideScalar(d); p.copy(q).addScaledVector(nrm, BB_R + 0.009);
        const vn = v.dot(nrm); if (vn < 0) { v.addScaledVector(nrm, -1.6 * vn); v.multiplyScalar(0.85); if (vn < -1) beep(240, 0.08, 'square', 0.05); }
      }
      // Backboard
      if (p.z - BB_R < BOARD_Z && p.z > BOARD_Z - 0.2 && Math.abs(p.x) < 0.9 && p.y > 2.9 && p.y < 3.95 && v.z < 0) { p.z = BOARD_Z + BB_R; v.z *= -0.6; noise(0.1, 0.15, 900); }
      // Floor
      if (p.y < BB_R) { p.y = BB_R; if (v.y < -1) noise(0.08, 0.2, 400); v.y *= -0.68; v.x *= 0.9; v.z *= 0.9; }
      // Make: centre passes the rim plane downward inside the ring
      if (!this.scored && v.y < 0 && p.y < RIM_Y && p.y - v.y * h >= RIM_Y && Math.hypot(p.x, p.z) < RIM_R - 0.02) {
        this.scored = true; this.made++; this.score += this.three ? 3 : 2; this.netT = 0.6;
        noise(0.35, 0.18, 2500); toast(this.three ? 'Тройка!' : 'Кош!', '#4ade80');
      }
    }
    this.t += dt;
    if (this.t > 3.2) {
      if (!this.scored) toast('Пропуск', '#f87171', 0.8);
      if (++this.shot >= SPOTS.length) return over(this.score, `${this.made} от ${SPOTS.length} коша.`);
      this.setup();
    }
  },
  hud() { return `<div class="big">${this.score} т.</div><div class="dim">Изстрел ${Math.min(this.shot + 1, SPOTS.length)}/${SPOTS.length}${this.three ? ' · тройка' : ''}${this.msg ? ' · ' + this.msg : ''}</div>${this.flying ? '' : this.sw.label()}`; },
};

// =============================================================================
// GAME 8 — Darts (laser-pointer aim, wrist flick speed)
// =============================================================================
const DART_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const BOARD_Y = 1.73, OCHE = 2.37, BR = 0.2255;
function dartScore(x, y) {
  const r = Math.hypot(x, y);
  if (r < 0.00635) return [50, 'Bull'];
  if (r < 0.0159) return [25, '25'];
  if (r > 0.170) return [0, 'Аут'];
  const ang = (90 - Math.atan2(y, x) / DEG + 9 + 720) % 360, n = DART_ORDER[Math.floor(ang / 18)];
  if (r > 0.162) return [2 * n, 'D' + n];
  if (r > 0.099 && r < 0.107) return [3 * n, 'T' + n];
  return [n, String(n)];
}
const darts = {
  id: 'darts', title: 'Дартс', tag: 'лазерен мерник', unit: 'точки',
  icon: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12l8-8M17 4h3v3"/>',
  help: 'Стандартна мишена на 2,37 m и 1,73 m височина. Насочи лазера към екрана — червената точка е мерникът и следва ориентацията на устройството (1° ≈ 4 cm на мишената). Когато светне „Готов“, хвърли с рязко движение на китката: по-силно = по-права траектория, по-слабо = стрелата пада по-ниско. 5 рунда по 3 стрели.',
  simHelp: 'Без устройство: мишката мери, задръж интервал (или бутона на мишката) и пусни — идеалната сила е в средата.',
  simW: 20,
  build() {
    const w = world({ sky: ['#1a120c', '#0a0705'], sun: [1, 4, 3], sunI: 1.0, sh: 2, hemi: [0xffd9a8, 0x2a1a0e, 0.35], env: 0.6, fov: 26, near: 0.02, far: 40 });
    this.w = w;
    const brick = ctex(512, (g, s) => {
      g.fillStyle = '#3a2a22'; g.fillRect(0, 0, s, s);
      for (let row = 0; row < 16; row++) for (let col = -1; col < 8; col++) {
        const x = col * 64 + (row % 2) * 32, y = row * 32;
        g.fillStyle = `hsl(${rand(8, 18)},${rand(35, 50)}%,${rand(22, 32)}%)`; g.fillRect(x + 2, y + 2, 60, 28);
      }
      speckle(g, s, s, ['#000', '#6b4a3a'], 4000, 2);
    }, [4, 3]);
    add(w.scene, new THREE.PlaneGeometry(6, 4), M({ map: brick, roughness: 0.95 }), 0, 2, -0.08, false).receiveShadow = true;
    const floor = add(w.scene, new THREE.PlaneGeometry(6, 6), M({ map: woodTex('#5a3a22', '#2a1a0c', 10, [2, 2]), roughness: 0.6 }), 0, 0, 2.9, false);
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
    add(w.scene, new THREE.BoxGeometry(0.6, 0.004, 0.04), M({ color: 0xd4af37, metalness: 0.9, roughness: 0.3 }), 0, 0.002, OCHE, false);
    // Cabinet with open doors
    const cab = M({ map: woodTex('#4a2a14', '#1f0f05', 0, [1, 1]), roughness: 0.5 });
    add(w.scene, new THREE.BoxGeometry(0.62, 0.66, 0.06), cab, 0, BOARD_Y, -0.05);
    for (const sg of [-1, 1]) { const d = add(w.scene, new THREE.BoxGeometry(0.31, 0.66, 0.03), cab, sg * 0.47, BOARD_Y, 0.06); d.rotation.y = sg * -0.35; }
    // Board face (Circle UV = canvas orientation)
    const bt = ctex(1024, (g, s) => {
      const c = s / 2, k = c / BR;
      g.fillStyle = '#111'; g.beginPath(); g.arc(c, c, c, 0, 7); g.fill();
      const ring = (r0, r1, colA, colB) => {
        for (let i = 0; i < 20; i++) {
          const a0 = (-90 - 9 + i * 18) * DEG, a1 = a0 + 18 * DEG;
          g.fillStyle = i % 2 ? colB : colA;
          g.beginPath(); g.arc(c, c, r1 * k, a0, a1); g.arc(c, c, r0 * k, a1, a0, true); g.closePath(); g.fill();
        }
      };
      ring(0.0159, 0.170, '#151515', '#efe2c4');
      ring(0.162, 0.170, '#c8102e', '#00843d'); ring(0.099, 0.107, '#c8102e', '#00843d');
      g.fillStyle = '#00843d'; g.beginPath(); g.arc(c, c, 0.0159 * k, 0, 7); g.fill();
      g.fillStyle = '#c8102e'; g.beginPath(); g.arc(c, c, 0.00635 * k, 0, 7); g.fill();
      g.strokeStyle = '#c0c4c8'; g.lineWidth = 1.5;
      for (const r of [0.00635, 0.0159, 0.099, 0.107, 0.162, 0.170]) { g.beginPath(); g.arc(c, c, r * k, 0, 7); g.stroke(); }
      for (let i = 0; i < 20; i++) { const a = (-99 + i * 18) * DEG; g.beginPath(); g.moveTo(c + Math.cos(a) * 0.0159 * k, c + Math.sin(a) * 0.0159 * k); g.lineTo(c + Math.cos(a) * 0.170 * k, c + Math.sin(a) * 0.170 * k); g.stroke(); }
      g.fillStyle = '#f2f2f2'; g.font = `700 ${0.024 * k}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      DART_ORDER.forEach((n, i) => { const a = (-90 + i * 18) * DEG; g.fillText(n, c + Math.cos(a) * 0.196 * k, c + Math.sin(a) * 0.196 * k); });
    });
    add(w.scene, new THREE.CylinderGeometry(BR, BR, 0.038, 64), M({ color: 0x111111, roughness: 0.9 }), 0, BOARD_Y, -0.019).rotation.x = Math.PI / 2;
    add(w.scene, new THREE.CircleGeometry(BR, 96), M({ map: bt, roughness: 0.85 }), 0, BOARD_Y, 0.0005, false).receiveShadow = true;
    const spot = new THREE.SpotLight(0xfff1d8, 8, 4, 0.55, 0.4, 1.2); spot.position.set(0, 2.6, 0.9); spot.target.position.set(0, BOARD_Y, 0); spot.castShadow = true;
    spot.shadow.mapSize.set(1024, 1024); spot.shadow.bias = -0.0002; w.scene.add(spot, spot.target);
    // Laser dot
    this.laser = add(w.scene, new THREE.CircleGeometry(0.004, 16), M({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 4 }), 0, BOARD_Y, 0.002, false);
    this.glow = add(w.scene, new THREE.CircleGeometry(0.014, 24), M({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 1.2, transparent: true, opacity: 0.25 }), 0, BOARD_Y, 0.0015, false);
    // Dart prototype (tip at origin, pointing -Z)
    this.proto = new THREE.Group();
    const metal = P({ color: 0x9aa1a9, metalness: 1, roughness: 0.25 });
    add(this.proto, new THREE.ConeGeometry(0.0015, 0.032, 8), metal, 0, 0, 0.016).rotation.x = -Math.PI / 2;
    add(this.proto, new THREE.CylinderGeometry(0.0035, 0.003, 0.05, 16), P({ color: 0x5d6670, metalness: 1, roughness: 0.4 }), 0, 0, 0.057).rotation.x = Math.PI / 2;
    add(this.proto, new THREE.CylinderGeometry(0.0018, 0.0018, 0.04, 8), M({ color: 0x111111, roughness: 0.4 }), 0, 0, 0.102).rotation.x = Math.PI / 2;
    const fl1 = new THREE.Shape(); fl1.moveTo(0, 0); fl1.lineTo(0.016, 0.006); fl1.lineTo(0.016, 0.034); fl1.lineTo(0, 0.03);
    const flMat = M({ color: 0xc8102e, side: THREE.DoubleSide, roughness: 0.6 });
    for (let i = 0; i < 4; i++) { const f = add(this.proto, new THREE.ShapeGeometry(fl1), flMat, 0, 0, 0.12, false); f.rotation.set(Math.PI / 2, i * Math.PI / 2, 0, 'YXZ'); }
    w.camera.position.set(0.04, 1.66, OCHE + 0.3); w.camera.lookAt(0, BOARD_Y, 0);
    this.sw = new Swing('gyro', 3, 1.2);
    return w;
  },
  reset() {
    for (const d of this.stuck || []) this.w.scene.remove(d);
    Object.assign(this, { round: 0, dart: 0, score: 0, stuck: [], flight: null, marks: [], ax: 0, ay: 0 });
    this.sw.reset();
  },
  aimPoint(c) { return [Math.tan(c.aimX * DEG) * OCHE, BOARD_Y + Math.tan(c.aimY * DEG) * OCHE]; },
  feed(a, w, dt) { if (!this.flight && !this.waiting) this.sw.feed(a, w, dt); },
  idle(dt) { this.place(dt); },
  place(dt) {
    const [x, y] = this.aimPoint(ctl());
    this.ax = damp(this.ax, x, 25, dt); this.ay = damp(this.ay, y, 25, dt);
    const show = !this.flight;
    this.laser.visible = this.glow.visible = show;
    const dx = this.ax, dy = this.ay - BOARD_Y;
    const z = Math.hypot(dx, dy) < BR ? 0.002 : Math.abs(dx) < 0.31 && Math.abs(dy) < 0.33 ? -0.018 : -0.078;
    this.laser.position.set(this.ax, this.ay, z);
    this.glow.position.set(this.ax, this.ay, z - 0.0005);
  },
  update(dt) {
    const r = this.sw.take();
    if (r) {
      const [x, y] = this.aimPoint(r.aim), tI = OCHE / 6;
      const vEff = Math.max(2.5, 6 * (1 + 0.3 * (r.w / 10 - 1))), t = OCHE / vEff;
      const hit = V3(x, y - 0.5 * G * (t * t - tI * tI), 0);
      const from = V3(0.12, 1.55, OCHE - 0.25);
      const mesh = this.proto.clone(); this.w.scene.add(mesh);
      this.flight = { from, hit, t, u: 0, mesh };
      noise(0.12, 0.06, 4000);
    }
    if (this.flight) {
      const f = this.flight;
      f.u = Math.min(1, f.u + dt / f.t);
      const pos = (u) => f.from.clone().lerp(f.hit, u).add(V3(0, 0.5 * G * f.t * f.t * u * (1 - u), 0));
      const p = pos(f.u), ahead = pos(Math.min(1, f.u + 0.02));
      f.mesh.position.copy(p);
      if (f.u < 1) f.mesh.lookAt(p.clone().multiplyScalar(2).sub(ahead));
      if (f.u >= 1) this.land();
    }
    this.place(dt);
  },
  land() {
    const f = this.flight; this.flight = null;
    const bx = f.hit.x, by = f.hit.y - BOARD_Y;
    const onBoard = Math.hypot(bx, by) <= BR;
    const [pts, label] = onBoard ? dartScore(bx, by) : [0, 'Стена'];
    // tip is the dart's local origin: bury it a little into board / cabinet / wall
    const inCab = Math.abs(bx) < 0.31 && Math.abs(by) < 0.33;
    f.mesh.position.z = onBoard ? -0.008 : inCab ? -0.026 : -0.085;
    this.stuck.push(f.mesh);
    this.score += pts; this.marks.push(label);
    onBoard ? noise(0.06, 0.25, 1800) : noise(0.1, 0.2, 500);
    toast(label === 'Bull' ? 'BULLSEYE!' : `${label}${pts ? ' · ' + pts : ''}`, pts >= 40 ? '#fbbf24' : '#fff', 0.9);
    this.dart++;
    this.waiting = true;
    setTimeout(() => {
      this.waiting = false;
      if (state !== 'play') return;
      if (this.dart >= 3) {
        this.dart = 0; this.round++; this.marks = [];
        for (const d of this.stuck) this.w.scene.remove(d); this.stuck = [];
        if (this.round >= 5) return over(this.score);
      }
      this.sw.reset();
    }, this.dart >= 3 ? 1400 : 500);
  },
  hud() { return `<div class="big">${this.score} т.</div><div class="dim">Рунд ${Math.min(this.round + 1, 5)}/5 · стрела ${this.dart + 1}/3${this.marks.length ? ' · ' + this.marks.join(' · ') : ''}</div>${this.flight || this.waiting ? '' : this.sw.label()}`; },
};

// =============================================================================
// GAME 9 — Putting green (yaw aim, pendulum stroke speed)
// =============================================================================
const CUP_R = 0.054, GOLF_R = 0.02135;
const golf = {
  id: 'golf', title: 'Голф — пут', tag: 'посока + замах', unit: 'удара', lower: true,
  icon: '<path d="M7 21V3l9 3.5L7 10"/><ellipse cx="12" cy="21" rx="8" ry="1.5"/><circle cx="17" cy="17.5" r="1.3" fill="currentColor"/>',
  help: 'Шест грийна с наклон до 2,5% и скорост като на турнир (stimp ≈ 10). Насочи с хоризонтално завъртане на устройството, после замахни като махало: скоростта на главата на стика = ъгловата скорост × 1 m рамо. Топка, по-бърза от 1,3 m/s, излиза от дупката. Чети наклона — топката завива. Паар е 2 на дупка.',
  simHelp: 'Без устройство: мишката насочва, задръж интервал (или бутона на мишката) и пусни — силата трепти.',
  simW: 4,
  hAt(x, z) { return this.sx * x + this.sz * z + (fbm(x / 4 + this.seed, z / 4, 3) - 0.5) * 0.12; },
  build() {
    const w = world({ sky: ['#5c9be0', '#e3eef8'], fog: [60, 260], fogColor: '#dbe7f2', sun: [12, 25, 8], sunI: 2.7, sh: 14, hemi: [0xd6e8ff, 0x3f5a2a, 0.65], env: 0.45, fov: 48, near: 0.02, far: 600 });
    this.w = w;
    const fair = ctex(256, (g, s) => { g.fillStyle = '#4f8a35'; g.fillRect(0, 0, s, s); speckle(g, s, s, ['#3f7529', '#63a145', '#2f5f1f'], 6000, 2); }, [60, 60]);
    add(w.scene, new THREE.PlaneGeometry(600, 600), M({ map: fair, roughness: 0.95 }), 0, -0.25, 0, false).rotation.x = -Math.PI / 2;
    w.scene.children[w.scene.children.length - 1].receiveShadow = true;
    const trees = [];
    for (let i = 0; i < 160; i++) { const a = rand(0, 6.28), r = rand(22, 70); trees.push({ x: Math.cos(a) * r, y: -0.25, z: Math.sin(a) * r, s: rand(1.6, 2.8) }); }
    pines(w.scene, trees);
    const leaf = M({ color: 0x3d6b2a, roughness: 0.9 });
    for (let i = 0; i < 40; i++) { const a = rand(0, 6.28), r = rand(18, 45); add(w.scene, new THREE.IcosahedronGeometry(rand(2, 3.5), 1), leaf, Math.cos(a) * r, rand(3, 5), Math.sin(a) * r).scale.y = 0.8; }
    const bunker = add(w.scene, new THREE.CircleGeometry(3.2, 40), M({ color: 0xe6d3a3, roughness: 1 }), 10, -0.2, 6, false);
    bunker.rotation.x = -Math.PI / 2; bunker.scale.y = 0.6; bunker.receiveShadow = true;
    this.stripes = ctex(512, (g, s) => {
      for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#4fa13f' : '#5cb34a'; g.fillRect(i * s / 8, 0, s / 8, s); }
      speckle(g, s, s, ['#3e8a30', '#71c25d'], 20000, 1.5);
    }, [3, 3]);
    this.greenMat = M({ map: this.stripes, vertexColors: true, roughness: 0.85 });
    this.ballMesh = add(w.scene, new THREE.SphereGeometry(GOLF_R, 32, 16), P({ color: 0xffffff, roughness: 0.35, clearcoat: 0.8 }));
    this.cupDisc = add(w.scene, new THREE.CircleGeometry(CUP_R, 32), M({ color: 0x0b0d0a, roughness: 1 }), 0, 0, 0, false); this.cupDisc.rotation.x = -Math.PI / 2;
    this.cupRim = add(w.scene, new THREE.RingGeometry(CUP_R - 0.006, CUP_R, 32), M({ color: 0xffffff, roughness: 0.5 }), 0, 0, 0, false); this.cupRim.rotation.x = -Math.PI / 2;
    this.flag = new THREE.Group();
    add(this.flag, new THREE.CylinderGeometry(0.007, 0.007, 2.13, 8), P({ color: 0xffd400, roughness: 0.3, clearcoat: 1 }), 0, 1.065, 0);
    this.flagCloth = add(this.flag, new THREE.PlaneGeometry(0.5, 0.33, 10, 4), M({ color: 0xd61f1f, side: THREE.DoubleSide, roughness: 0.8 }), 0.25, 1.95, 0);
    this.flagBase = this.flagCloth.geometry.attributes.position.array.slice();
    w.scene.add(this.flag);
    // Putter: shaft + head, origin at the ball
    this.putter = new THREE.Group();
    const sh = add(this.putter, new THREE.CylinderGeometry(0.006, 0.006, 0.88, 8), P({ color: 0xc9ced4, metalness: 1, roughness: 0.25 }), 0, 0.44, 0.02); sh.rotation.x = -0.25;
    add(this.putter, new THREE.BoxGeometry(0.11, 0.025, 0.03), P({ color: 0x2b2f35, metalness: 0.9, roughness: 0.3 }), 0.02, 0.013, 0.045);
    w.scene.add(this.putter);
    this.aimDots = [];
    for (let i = 0; i < 8; i++) this.aimDots.push(add(w.scene, new THREE.CircleGeometry(0.008, 10), M({ color: 0xffffff, transparent: true, opacity: 0.6 }), 0, 0, 0, false));
    this.aimDots.forEach(d => d.rotation.x = -Math.PI / 2);
    this.sw = new Swing('gyro', 0.8, 0.3);
    return w;
  },
  makeGreen() {
    if (this.green) { this.w.scene.remove(this.green); this.green.geometry.dispose(); }
    const geo = new THREE.PlaneGeometry(28, 28, 140, 140).rotateX(-Math.PI / 2), pos = geo.attributes.position, col = [];
    const cg = new THREE.Color(1, 1, 1), cf = new THREE.Color(0.85, 0.95, 0.7), cr = new THREE.Color(0.62, 0.72, 0.48);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), r = Math.hypot(x, z * 1.2) + (fbm(x / 3, z / 3, 2) - 0.5) * 1.5;
      pos.setY(i, this.hAt(x, z) - Math.max(0, r - 11) * 0.06);
      const c = r < 10 ? cg : r < 11 ? cf : cr; col.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.computeVertexNormals();
    this.green = add(this.w.scene, geo, this.greenMat, 0, 0, 0, false); this.green.receiveShadow = true;
  },
  newHole() {
    this.seed = rand(0, 50); this.sx = rand(-0.025, 0.025); this.sz = rand(-0.025, 0.025);
    this.makeGreen();
    this.cup = { x: rand(-3, 3), z: rand(-4, 0) };
    const a = rand(0, Math.PI * 2), d = rand(2.5, 8);
    this.bx = clamp(this.cup.x + Math.cos(a) * d, -9, 9); this.bz = clamp(this.cup.z + Math.abs(Math.sin(a)) * d, -8, 9);
    const cy = this.hAt(this.cup.x, this.cup.z);
    this.cupDisc.position.set(this.cup.x, cy + 0.002, this.cup.z); this.cupRim.position.set(this.cup.x, cy + 0.0025, this.cup.z);
    this.flag.position.set(this.cup.x, cy, this.cup.z);
    Object.assign(this, { strokes: 0, vx: 0, vz: 0, moving: false, sunk: false });
    this.ballMesh.visible = true;
    this.aimBase = Math.atan2(this.cup.x - this.bx, this.cup.z - this.bz);
    this.sw.reset();
  },
  reset() { Object.assign(this, { hole: 0, total: 0, card: [] }); this.newHole(); this.camPos = null; },
  feed(a, w, dt) { if (!this.moving && !this.waiting) this.sw.feed(a, w, dt); },
  aimDir(c) { return this.aimBase - c.aimX * 0.5 * DEG; },
  idle(dt) { this.place(dt); },
  place(dt) {
    const y = this.hAt(this.bx, this.bz) + GOLF_R;
    this.ballMesh.position.set(this.bx, this.sunk ? y - 0.05 : y, this.bz);
    const dir = this.moving ? this.shotDir : this.aimDir(ctl());
    const fx = Math.sin(dir), fz = Math.cos(dir);
    this.putter.visible = !this.moving && !this.sunk;
    this.putter.position.set(this.bx - fx * 0.03, y - GOLF_R, this.bz - fz * 0.03);
    this.putter.rotation.y = dir + Math.PI;
    this.aimDots.forEach((d, i) => { d.visible = this.putter.visible && state === 'play'; const s = 0.25 + i * 0.15; d.position.set(this.bx + fx * s, this.hAt(this.bx + fx * s, this.bz + fz * s) + 0.003, this.bz + fz * s); });
    const cam = this.w.camera;
    const want = V3(this.bx - fx * 1.9, y + 0.95, this.bz - fz * 1.9);
    if (!this.camPos) this.camPos = want.clone();
    if (!this.moving) this.camPos.lerp(want, 1 - Math.exp(-dt * 3));
    cam.position.copy(this.camPos);
    cam.lookAt(this.moving ? this.ballMesh.position : V3(this.bx + fx * 3, y, this.bz + fz * 3));
    // Flag flutter
    const arr = this.flagCloth.geometry.attributes.position, t = performance.now() / 1000;
    for (let i = 0; i < arr.count; i++) { const x = this.flagBase[i * 3] + 0.25; arr.setZ(i, Math.sin(t * 6 + x * 12) * 0.04 * x * 2); }
    arr.needsUpdate = true;
  },
  update(dt) {
    const r = this.sw.take();
    if (r && !this.moving) {
      const v = clamp(r.w * 1.0 * 1.35, 0.15, 6);
      this.shotDir = this.aimDir(r.aim);
      this.vx = Math.sin(this.shotDir) * v; this.vz = Math.cos(this.shotDir) * v;
      this.moving = true; this.strokes++; this.lastV = v;
      beep(1500, 0.03, 'triangle', 0.12);
    }
    if (this.moving) this.roll(dt);
    this.place(dt);
  },
  roll(dt) {
    const n = 8, h = dt / n, e = 0.01;
    for (let i = 0; i < n; i++) {
      const gx = (this.hAt(this.bx + e, this.bz) - this.hAt(this.bx - e, this.bz)) / (2 * e);
      const gz = (this.hAt(this.bx, this.bz + e) - this.hAt(this.bx, this.bz - e)) / (2 * e);
      const k = 5 / 7 * G, onGreen = Math.hypot(this.bx, this.bz * 1.2) < 10, dec = onGreen ? 0.65 : 2.2;
      const sp = Math.hypot(this.vx, this.vz);
      this.vx -= k * gx * h; this.vz -= k * gz * h;
      if (sp > 1e-4) { const f = Math.max(0, 1 - dec * h / sp); this.vx *= f; this.vz *= f; }
      this.bx += this.vx * h; this.bz += this.vz * h;
      const dc = Math.hypot(this.bx - this.cup.x, this.bz - this.cup.z);
      if (dc < CUP_R) {
        if (sp < 1.3) { this.sunk = true; this.moving = false; beep(420, 0.08, 'sine', 0.15); beep(300, 0.12, 'sine', 0.12, 0.08); return this.holeDone(); }
        if (!this.lipped) { this.lipped = true; const a = rand(-0.6, 0.6), c = Math.cos(a), s = Math.sin(a); [this.vx, this.vz] = [(this.vx * c - this.vz * s) * 0.7, (this.vx * s + this.vz * c) * 0.7]; beep(900, 0.04, 'square', 0.05); }
      } else this.lipped = false;
      const slopeAcc = k * Math.hypot(gx, gz);
      if (Math.hypot(this.vx, this.vz) < 0.02 && slopeAcc < dec) { this.vx = this.vz = 0; this.moving = false; break; }
      if (Math.abs(this.bx) > 13 || Math.abs(this.bz) > 13) { this.vx = this.vz = 0; this.moving = false; this.bx = clamp(this.bx, -13, 13); this.bz = clamp(this.bz, -13, 13); break; }
    }
    if (!this.moving && !this.sunk) {
      if (this.strokes >= 6) return this.holeDone(true);
      this.aimBase = Math.atan2(this.cup.x - this.bx, this.cup.z - this.bz);
      this.sw.reset();
    }
  },
  holeDone(pickup) {
    const s = pickup ? 6 : this.strokes;
    this.total += s; this.card.push(s);
    toast(pickup ? 'Вдигната (6)' : s === 1 ? 'Hole in one!' : s === 2 ? 'Паар' : s === 3 ? 'Боуги' : `${s} удара`, s <= 2 ? '#4ade80' : '#fff', 1.3);
    this.waiting = true;
    setTimeout(() => {
      this.waiting = false;
      if (state !== 'play') return;
      if (++this.hole >= 6) return over(this.total, `Паар 12 · ${this.total - 12 >= 0 ? '+' : ''}${this.total - 12}`);
      this.newHole(); this.camPos = null;
    }, 1600);
  },
  hud() {
    const d = Math.hypot(this.bx - this.cup.x, this.bz - this.cup.z);
    return `<div class="big">Дупка ${Math.min(this.hole + 1, 6)}/6 · ${this.strokes} уд.</div><div class="dim">До дупката ${d.toFixed(1)} m · общо ${this.total}${this.lastV ? ` · топка ${this.lastV.toFixed(2)} m/s` : ''}</div>${this.moving || this.waiting ? '' : this.sw.label()}`;
  },
};

// =============================================================================
// GAME 10 — Safe cracker (twist the device like a combination dial)
// =============================================================================
const safe = {
  id: 'safe', title: 'Касата', tag: 'завъртане', unit: 's', lower: true,
  icon: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="12" cy="12" r="5"/><path d="M12 7v2M7 12h2M12 17v-2M17 12h-2M6 21v1M18 21v1"/>',
  help: 'Стара каса с шайба 0–99. Насочи лазера към екрана и завъртай устройството около лазерния лъч — като копче. Слушай: близо до вярното число щракането става по-тежко, а на самото число се чува двойно щракане и дръжката потрепва. Задръж там 1 секунда, за да заключиш цифрата. Три цифри, 150 секунди.',
  simHelp: 'Без устройство: мишката наляво/надясно върти шайбата.',
  build() {
    const w = world({ sky: ['#14100c', '#060504'], sun: [-1.5, 3, 2.5], sunI: 1.2, sh: 2, hemi: [0xffe2b8, 0x1a120a, 0.3], env: 0.7, fov: 38, near: 0.02, far: 30 });
    this.w = w;
    const paper = ctex(256, (g, s) => {
      g.fillStyle = '#23352b'; g.fillRect(0, 0, s, s);
      for (let x = 0; x < s; x += 32) { g.fillStyle = 'rgba(200,170,90,.12)'; g.fillRect(x, 0, 3, s); }
      speckle(g, s, s, ['#0d1a12', '#33473a'], 3000, 2);
    }, [6, 3]);
    add(w.scene, new THREE.PlaneGeometry(8, 4), M({ map: paper, roughness: 0.9 }), 0, 2, -0.6, false).receiveShadow = true;
    const fl = add(w.scene, new THREE.PlaneGeometry(8, 6), M({ map: woodTex('#3c2414', '#1a0d05', 12, [3, 3]), roughness: 0.55 }), 0, 0, 2, false);
    fl.rotation.x = -Math.PI / 2; fl.receiveShadow = true;
    const body = P({ color: 0x1f3a2e, metalness: 0.55, roughness: 0.38, clearcoat: 0.5 });
    add(w.scene, new RoundedBoxGeometry(0.9, 1.2, 0.8, 4, 0.03), body, 0, 0.62, 0);
    for (const x of [-0.38, 0.38]) add(w.scene, new THREE.CylinderGeometry(0.025, 0.03, 0.04, 16), M({ color: 0x111111, metalness: 0.6, roughness: 0.4 }), x, 0.02, 0.3);
    // Door on hinge
    this.door = new THREE.Group(); this.door.position.set(-0.375, 0.62, 0.41); w.scene.add(this.door);
    add(this.door, new RoundedBoxGeometry(0.75, 1.04, 0.06, 4, 0.015), body, 0.375, 0, 0);
    const gold = P({ color: 0xd4af37, metalness: 1, roughness: 0.25 });
    add(this.door, new THREE.BoxGeometry(0.66, 0.006, 0.003), gold, 0.375, 0.47, 0.031, false); add(this.door, new THREE.BoxGeometry(0.66, 0.006, 0.003), gold, 0.375, -0.47, 0.031, false);
    for (const y of [0.4, -0.4]) add(this.door, new THREE.CylinderGeometry(0.02, 0.02, 0.12, 16), P({ color: 0x9aa1a9, metalness: 1, roughness: 0.3 }), -0.01, y, -0.02);
    // Dial
    const dialTex = ctex(1024, (g, s) => {
      const c = s / 2;
      const gr = g.createRadialGradient(c, c, c * 0.3, c, c, c); gr.addColorStop(0, '#2a2d31'); gr.addColorStop(1, '#0f1012');
      g.fillStyle = gr; g.beginPath(); g.arc(c, c, c, 0, 7); g.fill();
      g.strokeStyle = '#e9e5da'; g.fillStyle = '#e9e5da'; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let k = 0; k < 100; k++) {
        const a = (-90 + k * 3.6) * DEG, long = k % 10 === 0, mid = k % 5 === 0;
        g.lineWidth = long ? 6 : 3;
        g.beginPath(); g.moveTo(c + Math.cos(a) * c * 0.96, c + Math.sin(a) * c * 0.96); g.lineTo(c + Math.cos(a) * c * (long ? 0.8 : mid ? 0.85 : 0.89), c + Math.sin(a) * c * (long ? 0.8 : mid ? 0.85 : 0.89)); g.stroke();
        if (long) { g.save(); g.translate(c + Math.cos(a) * c * 0.68, c + Math.sin(a) * c * 0.68); g.rotate(a + Math.PI / 2); g.font = '700 70px Georgia, serif'; g.fillText(k, 0, 0); g.restore(); }
      }
    });
    this.dial = new THREE.Group(); this.dial.position.set(0.375, 0.08, 0.03); this.door.add(this.dial);
    const chrome = P({ color: 0xd8dce1, metalness: 1, roughness: 0.15 });
    add(this.dial, new THREE.CylinderGeometry(0.1, 0.105, 0.025, 64), chrome, 0, 0, 0.0125).rotation.x = Math.PI / 2;
    add(this.dial, new THREE.CircleGeometry(0.096, 96), M({ map: dialTex, roughness: 0.4, metalness: 0.3 }), 0, 0, 0.0255, false);
    const knob = add(this.dial, new THREE.CylinderGeometry(0.04, 0.045, 0.05, 32), chrome, 0, 0, 0.05); knob.rotation.x = Math.PI / 2;
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; add(this.dial, new THREE.BoxGeometry(0.006, 0.006, 0.05), chrome, Math.cos(a) * 0.042, Math.sin(a) * 0.042, 0.05); }
    const idx = add(this.door, new THREE.ConeGeometry(0.008, 0.02, 3), M({ color: 0xc8102e, roughness: 0.4 }), 0.375, 0.205, 0.035, false); idx.rotation.z = Math.PI;
    // Handle
    this.handle = new THREE.Group(); this.handle.position.set(0.375, -0.22, 0.03); this.door.add(this.handle);
    add(this.handle, new THREE.CylinderGeometry(0.03, 0.03, 0.04, 24), chrome, 0, 0, 0.02).rotation.x = Math.PI / 2;
    add(this.handle, new THREE.BoxGeometry(0.2, 0.025, 0.025), chrome, 0.09, 0, 0.05);
    // Status lamps
    this.lamps = [];
    for (let i = 0; i < 3; i++) this.lamps.push(add(this.door, new THREE.SphereGeometry(0.012, 16, 10), M({ color: 0x331111, emissive: 0x000000, roughness: 0.3 }), 0.335 + i * 0.04, 0.3, 0.035, false));
    // Treasure inside
    const bars = P({ color: 0xffc83d, metalness: 1, roughness: 0.2 });
    for (let i = 0; i < 9; i++) add(w.scene, new THREE.BoxGeometry(0.18, 0.06, 0.09), bars, -0.2 + (i % 3) * 0.2, 0.32 + Math.floor(i / 3) * 0.065, 0.1);
    this.inner = new THREE.PointLight(0xffd27a, 0, 1.5); this.inner.position.set(0, 0.7, 0.25); w.scene.add(this.inner);
    const lamp = new THREE.SpotLight(0xffe2b0, 10, 5, 0.5, 0.6, 1.5); lamp.position.set(0.6, 2.2, 1.6); lamp.target.position.set(0, 0.7, 0.4); lamp.castShadow = true; w.scene.add(lamp, lamp.target);
    w.camera.position.set(0.12, 0.85, 1.5); w.camera.lookAt(0, 0.66, 0.4);
    return w;
  },
  reset() {
    const combo = [];
    while (combo.length < 3) { const n = Math.floor(rand(0, 100)); if (combo.every(c => Math.abs(((n - c + 150) % 100) - 50) >= 20)) combo.push(n); }
    Object.assign(this, { combo, step: 0, time: 0, angle: 0, prevTwist: null, num: 0, hold: 0, opening: 0, twitch: 0 });
    this.door.rotation.y = 0; this.inner.intensity = 0;
    this.lamps.forEach(l => { l.material.color.set(0x331111); l.material.emissive.set(0x000000); });
  },
  idle(dt) { this.turn(dt); },
  turn(dt) {
    const tw = ctl().twist;
    if (this.prevTwist != null) this.angle += wrapDeg(tw - this.prevTwist);
    this.prevTwist = tw;
    this.dial.rotation.z = this.angle * DEG;
    return ((Math.round(this.angle / 3.6) % 100) + 100) % 100;
  },
  update(dt) {
    this.time += dt;
    if (this.opening) {
      this.opening += dt;
      this.door.rotation.y = -Math.min(1.75, this.opening * 1.4);
      this.inner.intensity = Math.min(3, this.opening * 3);
      this.handle.rotation.z = Math.min(1.2, this.opening * 3);
      if (this.opening > 2.2) return over(Math.round(this.time * 10) / 10);
      return;
    }
    const n = this.turn(dt), target = this.combo[this.step];
    const dist = Math.abs(((n - target + 150) % 100) - 50);
    if (n !== this.num) {
      this.num = n; this.hold = 0;
      if (dist === 0) { beep(140, 0.05, 'square', 0.16); beep(110, 0.06, 'square', 0.16, 0.07); this.twitch = 0.25; }
      else if (dist <= 3) beep(200 + dist * 60, 0.03, 'square', 0.09);
      else beep(2200 + Math.random() * 300, 0.012, 'square', 0.025);
    } else if (dist === 0) {
      this.hold += dt;
      if (this.hold > 1) {
        const l = this.lamps[this.step]; l.material.color.set(0x22c55e); l.material.emissive.set(0x22c55e); l.material.emissiveIntensity = 2;
        for (let i = 0; i < 4; i++) beep(300 + i * 40, 0.05, 'square', 0.08, i * 0.05);
        this.step++; this.hold = 0;
        toast(`Цифра ${this.step}/3`, '#4ade80', 0.9);
        if (this.step >= 3) { this.opening = 0.001; noise(0.9, 0.2, 400); }
      }
    }
    this.twitch = Math.max(0, this.twitch - dt);
    this.handle.rotation.z = Math.sin(this.twitch * 60) * this.twitch * 0.25;
    if (this.time > 150) return over(null, 'Времето изтече.');
  },
  hud() { return `<div class="big">${this.num.toString().padStart(2, '0')}</div><div class="dim">${this.time.toFixed(1)} s · цифри ${this.step}/3${this.hold > 0 ? ' · задържане…' : ''}</div>`; },
};

// =============================================================================
// GAME 11 — Swallow (laser = altitude, fly through holes in ruined stone walls)
// =============================================================================
const stoneTex = () => ctex(512, (g, s) => {
  g.fillStyle = '#6b665e'; g.fillRect(0, 0, s, s);
  for (let row = 0; row < 8; row++) for (let col = -1; col < 5; col++) {
    const x = col * 128 + (row % 2) * 64 + rand(-6, 6), y = row * 64;
    g.fillStyle = `hsl(${rand(28, 45)},${rand(6, 14)}%,${rand(42, 62)}%)`;
    g.beginPath(); g.roundRect(x + 4, y + 4, 120 + rand(-8, 4), 56 + rand(-4, 2), 10); g.fill();
  }
  speckle(g, s, s, ['#2c2a26', '#a9a395', '#4b5d3a'], 9000, 3);
}, [1, 1]);
const swallow = {
  id: 'swallow', title: 'Лястовица', tag: 'лазер', unit: 'стени',
  icon: '<path d="M2 9c4 0 7 1 9 4 2-5 6-7 11-7-3 2-4 4-5 7l-3 1-2 4-1-3c-3 0-6-2-9-6z"/>',
  help: 'Лястовица лети ниско над ливадата през пролуките на стари каменни зидове. Височината ѝ следва лазера: насочи сензора към пода и вдигай или сваляй устройството — или го дръж неподвижно и движи длан над лъча. Колкото по-далеч стигнеш, толкова по-бърза става и толкова по-тесни са пролуките.',
  simHelp: 'Без устройство: мишката нагоре-надолу задава височината.',
  build() {
    const w = world({ sky: ['#6fa6dd', '#eef3f6'], fog: [40, 170], sun: [-25, 40, 30], sunI: 2.7, sh: 14, hemi: [0xd4e6ff, 0x55683a, 0.7], env: 0.4, fov: 50, far: 600 });
    this.w = w;
    const grass = ctex(256, (g, s) => { g.fillStyle = '#5a8a35'; g.fillRect(0, 0, s, s); speckle(g, s, s, ['#3f6e22', '#7aa548', '#9bb85c', '#2f5419'], 9000, 3); }, [400, 30]);
    const ground = add(w.scene, new THREE.PlaneGeometry(2400, 180), M({ map: grass, roughness: 1 }), 1100, 0, -40, false);
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
    const trees = [];
    for (let x = -30; x < 2300; x += 4) { trees.push({ x: x + rand(-2, 2), y: 0, z: -rand(14, 26), s: rand(1.6, 2.6) }); if (Math.random() < 0.7) trees.push({ x: x + rand(-2, 2), y: 0, z: -rand(26, 60), s: rand(2, 3.2) }); }
    pines(w.scene, trees);
    // Distant hills
    const hg = new THREE.PlaneGeometry(3000, 400, 240, 30).rotateX(-Math.PI / 2), hp = hg.attributes.position;
    for (let i = 0; i < hp.count; i++) hp.setY(i, fbm(hp.getX(i) / 160, hp.getZ(i) / 160, 4) * 70 * clamp((200 - hp.getZ(i)) / 400, 0, 1));
    hg.computeVertexNormals();
    add(w.scene, hg, M({ color: 0x55734a, roughness: 1 }), 1100, -2, -260, false);
    this.stone = M({ map: stoneTex(), roughness: 0.92 });
    // Swallow: dark-blue back, white belly, rust throat; built along +X
    const b = new THREE.Group(), back = P({ color: 0x1b2a4a, roughness: 0.4, clearcoat: 0.5 }), belly = M({ color: 0xf1ede4, roughness: 0.7 });
    const body = add(b, new THREE.SphereGeometry(0.1, 20, 14), back); body.scale.set(1.5, 0.75, 0.75);
    add(b, new THREE.SphereGeometry(0.095, 20, 14), belly, 0.01, -0.025, 0).scale.set(1.35, 0.55, 0.65);
    add(b, new THREE.SphereGeometry(0.06, 16, 12), back, 0.15, 0.025, 0);
    add(b, new THREE.SphereGeometry(0.035, 12, 10), M({ color: 0x9a3b1c, roughness: 0.6 }), 0.17, -0.01, 0);
    add(b, new THREE.ConeGeometry(0.014, 0.04, 8), M({ color: 0x111111 }), 0.215, 0.02, 0).rotation.z = -Math.PI / 2;
    for (const sz of [-1, 1]) add(b, new THREE.SphereGeometry(0.008, 8, 6), M({ color: 0x000000, roughness: 0.1 }), 0.185, 0.04, sz * 0.03);
    const tailShape = new THREE.Shape(); tailShape.moveTo(0, 0); tailShape.lineTo(-0.22, 0.06); tailShape.lineTo(-0.12, 0); tailShape.lineTo(-0.22, -0.06); tailShape.lineTo(0, 0);
    const tail = add(b, new THREE.ShapeGeometry(tailShape), M({ color: 0x1b2a4a, side: THREE.DoubleSide, roughness: 0.5 }), -0.1, 0, 0); tail.rotation.x = Math.PI / 2;
    const wingShape = new THREE.Shape(); wingShape.moveTo(0.06, 0); wingShape.quadraticCurveTo(0.02, 0.2, -0.18, 0.42); wingShape.quadraticCurveTo(-0.08, 0.2, -0.06, 0); wingShape.lineTo(0.06, 0);
    this.wings = [1, -1].map(sz => {
      const pivot = new THREE.Group(); pivot.position.set(0.02, 0.03, sz * 0.05); b.add(pivot);
      const wm = add(pivot, new THREE.ShapeGeometry(wingShape), M({ color: 0x16213b, side: THREE.DoubleSide, roughness: 0.5 }), 0, 0, 0);
      wm.rotation.x = sz * Math.PI / 2; pivot.userData.sz = sz;
      return pivot;
    });
    b.scale.setScalar(2.2);
    w.scene.add(b); this.bird = b;
    return w;
  },
  reset() {
    for (const wl of this.walls || []) for (const m of wl.meshes) { this.w.scene.remove(m); m.geometry.dispose(); }
    Object.assign(this, { walls: [], x: 0, y: 4, vy: 0, t: 0, nextX: 16, score: 0, speed: 6 });
  },
  wall(x) {
    const gap = Math.max(2.3, 3.6 - this.score * 0.06), gy = rand(0.8, 9.2 - gap), D = rand(4, 6), T = 0.9;
    const top = 10.5, meshes = [];
    for (const [y0, y1] of [[0, gy], [gy + gap, top]]) {
      const h = y1 - y0, m = add(this.w.scene, boxUV(T, h, D, 2), this.stone, x, y0 + h / 2, 0);
      // ruined, uneven top course on the lower part
      if (y0 === 0) m.rotation.z = rand(-0.02, 0.02);
      meshes.push(m);
    }
    // Side pillars carry the lintel, so the gap is a window in one wall, not a floating block
    for (const sz of [-1, 1]) meshes.push(add(this.w.scene, boxUV(T, top, 1.2, 2), this.stone, x, top / 2, sz * (D / 2 + 0.6)));
    this.walls.push({ x, gy, gap, T, meshes, passed: false });
  },
  idle(dt) { this.place(dt); },
  place(dt) {
    this.bird.position.set(this.x, this.y, 0);
    this.bird.rotation.z = clamp(this.vy * 0.08, -0.6, 0.6);
    const flap = Math.sin(performance.now() / 1000 * (this.vy > 0.5 ? 26 : 16));
    for (const p of this.wings) p.rotation.x = p.userData.sz * (0.2 + flap * 0.7);
    const cam = this.w.camera;
    cam.position.lerp(V3(this.x - 2.5, this.y * 0.55 + 2.6, 9.5), 1 - Math.exp(-dt * 5));
    cam.lookAt(this.x + 5, this.y * 0.6 + 2.2, 0);
    followSun(this.w, V3(this.x, 0, 0));
  },
  update(dt) {
    const c = ctl();
    this.t += dt;
    this.speed = Math.min(12, 6 + this.t * 0.07);
    if (c.h != null) { const ny = damp(this.y, 0.8 + c.h * 8.6, 7, dt); this.vy = (ny - this.y) / dt; this.y = ny; }
    this.x += this.speed * dt;
    while (this.nextX < this.x + 90) { this.wall(this.nextX); this.nextX += rand(9, 13) - Math.min(3, this.t * 0.02); }
    this.place(dt);
    const R = 0.3;
    for (const wl of this.walls) {
      if (Math.abs(this.x - wl.x) < wl.T / 2 + R && (this.y - R < wl.gy || this.y + R > wl.gy + wl.gap)) {
        noise(0.4, 0.35, 800); beep(160, 0.3, 'sawtooth', 0.06);
        return over(this.score, 'Удар в зида.');
      }
      if (!wl.passed && this.x > wl.x + wl.T / 2 + R) { wl.passed = true; this.score++; beep(1250, 0.05, 'sine', 0.08); beep(1650, 0.06, 'sine', 0.06, 0.05); }
    }
    while (this.walls.length && this.walls[0].x < this.x - 25) { for (const m of this.walls.shift().meshes) { this.w.scene.remove(m); m.geometry.dispose(); } }
  },
  hud() {
    const c = ctl();
    return `<div class="big">${this.score} стени</div><div class="dim">${(this.speed * 3.6).toFixed(0)} km/h · височина ${this.y.toFixed(1)} m${c.ok ? '' : ' · <span style="color:#f59e0b">няма лъч</span>'}</div>`;
  },
};

// =============================================================================
// GAME 12 — Coin tray (tilt a steel ball onto coins, holes appear)
// =============================================================================
const coins = {
  id: 'coins', title: 'Монети на таблата', tag: 'наклон', unit: 'монети',
  icon: '<circle cx="9" cy="9" r="5"/><circle cx="16" cy="15" r="5"/><path d="M16 12.5v5M9 6.5v5"/>',
  help: 'Дървена табла с ръб, стоманено топче и разпилени монети. Накланяй устройството и търкаляй топчето към монетите. На всеки 3 монети в таблата се пробива нова дупка — падне ли топчето, играта свършва. Имаш 60 секунди.',
  simHelp: 'Без устройство: мишката накланя таблата (отклонение от центъра).',
  build() {
    const w = world({ sky: ['#2a1e14', '#0d0805'], sun: [0.35, 0.9, 0.5], sunI: 2.8, sh: 0.45, hemi: [0xffe8cc, 0x2a1a10, 0.45], env: 0.8, fov: 42, near: 0.01, far: 10 });
    const BW = 0.56, BD = 0.4, r = 0.0125, t = 0.012, wallH = 0.02;
    Object.assign(this, { w, BW, BD, r });
    this.board = new THREE.Group(); w.scene.add(this.board);
    add(this.board, new THREE.BoxGeometry(BW + 2 * t, 0.014, BD + 2 * t), M({ map: woodTex('#a8754a', '#5e3a1d', 7, [1, 1]), roughness: 0.45 }), 0, -0.007, 0);
    const rimMat = M({ map: woodTex('#6b4123', '#2e1a0b', 0, [0.4, 0.4]), roughness: 0.4 });
    this.walls = [];
    for (const [x0, x1, z0, z1] of [[-BW / 2 - t, -BW / 2, -BD / 2 - t, BD / 2 + t], [BW / 2, BW / 2 + t, -BD / 2 - t, BD / 2 + t], [-BW / 2, BW / 2, -BD / 2 - t, -BD / 2], [-BW / 2, BW / 2, BD / 2, BD / 2 + t]]) {
      this.walls.push({ x0, x1, z0, z1 });
      add(this.board, new THREE.BoxGeometry(x1 - x0, wallH, z1 - z0), rimMat, (x0 + x1) / 2, wallH / 2, (z0 + z1) / 2);
    }
    this.ball = add(this.board, new THREE.SphereGeometry(r, 32, 16), P({ color: 0xe8e8e8, metalness: 1, roughness: 0.1 }));
    // A real-looking coin: rim + face with relief ring
    this.coin = new THREE.Group(); this.board.add(this.coin);
    const goldM = P({ color: 0xd8a93a, metalness: 1, roughness: 0.28 });
    add(this.coin, new THREE.CylinderGeometry(0.0125, 0.0125, 0.002, 40), goldM, 0, 0.001, 0);
    add(this.coin, new THREE.TorusGeometry(0.0108, 0.0006, 6, 40), goldM, 0, 0.002, 0).rotation.x = Math.PI / 2;
    add(this.coin, new THREE.CylinderGeometry(0.006, 0.006, 0.0005, 24), P({ color: 0xc9c9c9, metalness: 1, roughness: 0.3 }), 0, 0.0021, 0);
    this.holeGroup = new THREE.Group(); this.board.add(this.holeGroup);
    const table = add(w.scene, new THREE.PlaneGeometry(3, 3), M({ map: woodTex('#3b2615', '#1a0f06', 6, [3, 3]), roughness: 0.4 }), 0, -0.03, 0);
    table.rotation.x = -Math.PI / 2;
    add(w.scene, new THREE.BoxGeometry(0.06, 0.016, 0.06), M({ color: 0x1b120b, roughness: 0.5 }), 0, -0.022, 0);
    w.camera.position.set(0, 0.5, 0.42); w.camera.lookAt(0, -0.01, 0.03);
    return w;
  },
  spot(minBall = 0.08) {
    for (let i = 0; i < 300; i++) {
      const p = { x: rand(-this.BW / 2 + 0.03, this.BW / 2 - 0.03), z: rand(-this.BD / 2 + 0.03, this.BD / 2 - 0.03) };
      if (Math.hypot(p.x - this.bx, p.z - this.bz) < minBall) continue;
      if (this.holes.some(h => Math.hypot(p.x - h.x, p.z - h.z) < 0.06)) continue;
      return p;
    }
    return { x: 0, z: 0 };
  },
  reset() {
    this.holeGroup.traverse(o => o.geometry && o.geometry.dispose()); this.holeGroup.clear();
    Object.assign(this, { bx: 0, bz: 0, vx: 0, vz: 0, tx: 0, ty: 0, holes: [], score: 0, time: 60, fall: null });
    this.ball.visible = true; this.ball.position.set(0, this.r, 0);
    this.placeCoin();
  },
  placeCoin() { this.coinAt = this.spot(); this.coin.position.set(this.coinAt.x, 0, this.coinAt.z); this.coin.rotation.y = rand(0, 6.28); },
  addHole() {
    const p = this.spot(0.1), R = 0.02;
    this.holes.push({ ...p, R });
    const d = add(this.holeGroup, new THREE.CircleGeometry(R, 32), M({ color: 0x040302, roughness: 1 }), p.x, 0.0002, p.z, false); d.rotation.x = -Math.PI / 2;
    const rg = add(this.holeGroup, new THREE.RingGeometry(R, R + 0.0025, 32), M({ color: 0x2c1a0c, roughness: 0.7 }), p.x, 0.00025, p.z, false); rg.rotation.x = -Math.PI / 2;
    noise(0.2, 0.15, 1500);
  },
  idle(dt) { tiltBoard(this, dt); },
  update(dt) {
    tiltBoard(this, dt);
    if (this.fall) {
      const f = this.fall; f.t += dt;
      this.ball.position.set(lerp(this.bx, f.x, Math.min(1, f.t * 8)), this.r - f.t * f.t * 0.8, lerp(this.bz, f.z, Math.min(1, f.t * 8)));
      if (f.t > 0.45) return over(this.score, 'Топчето падна в дупка.');
      return;
    }
    this.time -= dt;
    rollBall(this, dt);
    if (Math.hypot(this.bx - this.coinAt.x, this.bz - this.coinAt.z) < this.r + 0.0125) {
      this.score++; beep(1320, 0.06, 'triangle', 0.1); beep(1760, 0.1, 'triangle', 0.08, 0.06);
      if (this.score % 3 === 0) this.addHole();
      this.placeCoin();
    }
    for (const h of this.holes) if (Math.hypot(this.bx - h.x, this.bz - h.z) < h.R - 0.005) { this.fall = { t: 0, x: h.x, z: h.z }; noise(0.3, 0.25, 600); beep(150, 0.35, 'sine', 0.08); return; }
    if (this.time <= 0) { beep(520, 0.25, 'triangle', 0.1); return over(this.score); }
  },
  hud() { return `<div class="big">${this.score} монети</div><div class="dim">${Math.ceil(Math.max(0, this.time))} s · дупки ${this.holes.length}</div>`; },
};

// =============================================================================
// GAME 13 — Model rocket (vertical push velocity -> apogee)
// =============================================================================
const ROCKET_SCALE = 400; // apogee = your launch v²/2g, scaled up to model-rocket heights
const rocket = {
  id: 'rocket', title: 'Ракетен старт', tag: 'ускорение (IMU)', unit: 'cm/s', simW: 0,
  icon: '<path d="M12 2c3 2.5 4 6 4 10l-1.5 4h-5L8 12c0-4 1-7.5 4-10z"/><circle cx="12" cy="9" r="1.6"/><path d="M8 13l-3 3v2l3.5-1.5M16 13l3 3v2l-3.5-1.5M10.5 19l1.5 3 1.5-3"/>',
  help: `Модел ракета на стартова площадка в полето. Задръж устройството неподвижно, докато се появи „Готов“, после го изстреляй рязко нагоре (или подскочи с него в ръка). IMU-то интегрира вертикалното ускорение до пикова скорост; апогеят е v²/2g в мащаб ×${ROCKET_SCALE}. 3 опита, брои се най-добрият.`,
  simHelp: 'Без устройство: задръж интервал (или бутона на мишката) и пусни — силата трепти.',
  build() {
    const w = world({ sky: ['#2f6fc4', '#d6e7f5'], fog: [150, 1600], sun: [30, 60, 20], sunI: 2.6, sh: 4, hemi: [0xcfe3ff, 0x5a6a3a, 0.7], env: 0.45, fov: 50, far: 5000 });
    this.w = w;
    const grass = ctex(256, (g, s) => { g.fillStyle = '#6a8f3e'; g.fillRect(0, 0, s, s); speckle(g, s, s, ['#4f7a2c', '#8aa955', '#b7b46a'], 8000, 3); }, [800, 800]);
    add(w.scene, new THREE.PlaneGeometry(4000, 4000), M({ map: grass, roughness: 1 }), 0, 0, 0, false).rotation.x = -Math.PI / 2;
    w.scene.children[w.scene.children.length - 1].receiveShadow = true;
    const trees = [];
    for (let i = 0; i < 500; i++) { const a = rand(0, 6.28), r = rand(40, 400); trees.push({ x: Math.cos(a) * r, y: 0, z: Math.sin(a) * r - 60, s: rand(2.5, 4.5) }); }
    pines(w.scene, trees);
    const hg = new THREE.PlaneGeometry(5000, 800, 200, 40).rotateX(-Math.PI / 2), hp = hg.attributes.position;
    for (let i = 0; i < hp.count; i++) hp.setY(i, fbm(hp.getX(i) / 300, hp.getZ(i) / 300, 4) * 260 * clamp((400 - hp.getZ(i)) / 800, 0, 1));
    hg.computeVertexNormals();
    add(w.scene, hg, M({ color: 0x5f7a52, roughness: 1 }), 0, -10, -1400, false);
    // Launch pad: concrete slab, blast plate, rail
    const conc = ctex(256, (g, s) => { g.fillStyle = '#9a978f'; g.fillRect(0, 0, s, s); speckle(g, s, s, ['#77746c', '#b5b2aa'], 6000, 2); }, [2, 2]);
    add(w.scene, new THREE.BoxGeometry(1.6, 0.08, 1.6), M({ map: conc, roughness: 0.95 }), 0, 0.04, 0);
    add(w.scene, new THREE.CylinderGeometry(0.15, 0.15, 0.01, 24), M({ color: 0x3b3f45, metalness: 0.8, roughness: 0.5 }), 0, 0.085, 0);
    add(w.scene, new THREE.CylinderGeometry(0.004, 0.004, 1.1, 8), P({ color: 0xc5cbd2, metalness: 1, roughness: 0.2 }), 0.035, 0.6, 0);
    for (const a of [0, 2.1, 4.2]) add(w.scene, new THREE.CylinderGeometry(0.01, 0.01, 0.12, 6), M({ color: 0x3b3f45, metalness: 0.7, roughness: 0.4 }), Math.cos(a) * 0.12, 0.14, Math.sin(a) * 0.12);
    // Rocket (Estes-style, ~0.62 m)
    const rk = new THREE.Group();
    add(rk, new THREE.CylinderGeometry(0.0245, 0.0245, 0.48, 24), P({ color: 0xf3f3f0, roughness: 0.35, clearcoat: 0.7 }), 0, 0.24, 0);
    add(rk, new THREE.CylinderGeometry(0.0246, 0.0246, 0.06, 24), P({ color: 0x1d4ed8, roughness: 0.35, clearcoat: 0.7 }), 0, 0.36, 0);
    add(rk, new THREE.ConeGeometry(0.0245, 0.13, 24), P({ color: 0xd61f1f, roughness: 0.3, clearcoat: 0.8 }), 0, 0.545, 0);
    const finS = new THREE.Shape(); finS.moveTo(0, 0); finS.lineTo(0.07, -0.02); finS.lineTo(0.07, 0.03); finS.lineTo(0, 0.11);
    for (let i = 0; i < 3; i++) {
      const f = add(rk, new THREE.ExtrudeGeometry(finS, { depth: 0.003, bevelEnabled: false }), P({ color: 0xd61f1f, roughness: 0.35, clearcoat: 0.7 }), 0, 0.02, 0);
      f.rotation.y = i * 2.094; f.geometry.translate(0.024, 0, -0.0015);
    }
    this.flame = add(rk, new THREE.ConeGeometry(0.02, 0.22, 16), M({ color: 0xffb347, emissive: 0xff7a00, emissiveIntensity: 3, transparent: true, opacity: 0.9 }), 0, -0.11, 0, false);
    this.flame.rotation.x = Math.PI;
    // Parachute
    this.chute = new THREE.Group(); rk.add(this.chute);
    const canopy = add(this.chute, new THREE.SphereGeometry(0.35, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2.2), M({ color: 0xff6a00, side: THREE.DoubleSide, roughness: 0.8 }), 0, 1.4, 0, false);
    const lines = [];
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; lines.push(Math.cos(a) * 0.34, 1.35, Math.sin(a) * 0.34, 0, 0.6, 0); }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    this.chute.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xdddddd })));
    canopy.scale.y = 0.7;
    rk.position.y = 0.12; w.scene.add(rk); this.rk = rk;
    // Smoke puffs pool
    this.smoke = [];
    const puffGeo = new THREE.IcosahedronGeometry(0.1, 1);
    for (let i = 0; i < 90; i++) {
      const m = add(w.scene, puffGeo, M({ color: 0xe9e9e9, roughness: 1, transparent: true, opacity: 0, depthWrite: false }), 0, -10, 0, false);
      this.smoke.push({ m, life: 0 });
    }
    this.sw = new Swing('acc');
    return w;
  },
  reset() {
    Object.assign(this, { tries: [], score: 0, flight: null, alt: 0, smokeI: 0, look: V3(0, 0.6, 0) });
    this.pad(); this.sw.reset();
  },
  pad() { this.alt = 0; this.flight = null; this.chute.visible = false; this.flame.visible = false; this.rk.rotation.set(0, 0, 0); },
  feed(a, w, dt) { if (!this.flight) this.sw.feed(a, w, dt); },
  idle(dt) { this.place(dt); },
  puff(p, spread) {
    const s = this.smoke[this.smokeI++ % this.smoke.length];
    s.life = 1; s.m.position.copy(p).add(V3(rand(-spread, spread), 0, rand(-spread, spread)));
    s.v = V3(rand(-0.3, 0.3), rand(0, 0.4), rand(-0.3, 0.3)); s.m.scale.setScalar(rand(0.5, 1));
  },
  place(dt) {
    this.rk.position.y = 0.12 + this.alt;
    for (const s of this.smoke) {
      if (s.life <= 0) continue;
      s.life -= dt / 3; s.m.position.addScaledVector(s.v, dt); s.m.scale.multiplyScalar(1 + dt * 0.9);
      s.m.material.opacity = Math.max(0, s.life) * 0.55;
    }
    const cam = this.w.camera;
    cam.position.set(3.2, 1.3, 5.5);
    this.look.lerp(this.rk.position.clone().add(V3(0, 0.3, 0)), 1 - Math.exp(-dt * 6));
    cam.lookAt(this.look);
    // Tracking camera zooms as the rocket climbs, like a real launch feed
    const d = cam.position.distanceTo(this.rk.position);
    cam.fov = clamp(2 * Math.atan(2.2 / d) / DEG, 6, 50); cam.updateProjectionMatrix();
  },
  update(dt) {
    const r = this.sw.take();
    if (r && !this.flight) {
      const apogee = Math.min(3000, r.v * r.v / (2 * G) * ROCKET_SCALE);
      this.flight = { t: 0, T: clamp(1.6 + Math.sqrt(apogee) / 6, 2, 6), A: apogee, phase: 'up', v: r.v, g: r.a / G };
      noise(1.2, 0.35, 900);
    }
    const f = this.flight;
    if (f) {
      f.t += dt;
      if (f.phase === 'up') {
        const u = Math.min(1, f.t / f.T);
        this.alt = f.A * (1 - (1 - u) * (1 - u));
        this.flame.visible = u < 0.3; this.flame.scale.y = rand(0.8, 1.3);
        if (u < 0.3) this.puff(this.rk.position.clone().add(V3(0, -0.15, 0)), 0.05);
        if (f.t < 0.3) for (let i = 0; i < 3; i++) this.puff(V3(0, 0.15, 0), 0.4);
        if (u >= 1) {
          f.phase = 'chute'; f.t = 0; this.chute.visible = true; beep(700, 0.08, 'square', 0.05);
          this.tries.push({ v: f.v, g: f.g, A: f.A });
          this.score = Math.round(Math.max(...this.tries.map(t => t.v)) * 100);
          toast(`${Math.round(f.A)} m`, '#fbbf24', 1.4);
        }
      } else {
        this.alt = Math.max(0, this.alt - dt * Math.max(6, f.A / 2.5));
        this.rk.rotation.z = Math.sin(f.t * 2) * 0.15;
        if (f.t > 2.4 || this.alt <= 0) {
          if (this.tries.length >= 3) return over(this.score, `най-висок апогей ${Math.round(Math.max(...this.tries.map(t => t.A)))} m`);
          this.pad(); this.sw.reset();
        }
      }
    }
    this.place(dt);
  },
  hud() {
    const rows = this.tries.map((t, i) => `Опит ${i + 1}: ${t.v.toFixed(2)} m/s · ${t.g.toFixed(1)} g · ${Math.round(t.A)} m`).join('<br>');
    return `<div class="big">${Math.round(this.alt)} m</div><div class="dim">${rows || 'Апогей = v²/2g × ' + ROCKET_SCALE}</div>${this.flight ? '' : this.sw.label()}`;
  },
};

// =============================================================================
// GAME 14 — Bullseye distance (the real device on a wall ruler)
// =============================================================================
const T_TOL = 20, T_HOLD = 1.0, T_ROUNDS = 5;
const target = {
  id: 'target', title: 'Точно в целта', tag: 'лазер', unit: 'точки',
  icon: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>',
  help: `Истинският Fortivs-VBT-1 (моделът е от CAD файловете на проекта) виси до стоманена линийка в работилница. Височината му е точно разстоянието, което лазерът мери до пода. Докарай го до зелената скоба (±${T_TOL} mm) и задръж ${T_HOLD} s — LED лентата се пълни. ${T_ROUNDS} цели; колкото по-бързо, толкова повече точки.`,
  simHelp: 'Без устройство: мишката нагоре-надолу задава разстоянието.',
  build() {
    const top = Math.max(1, cfg.maxMm / 1000 + 0.15);
    const w = world({ sky: ['#191612', '#0b0a08'], sun: [0.6, 2.4, 1.6], sunI: 2.2, sh: 1.5, hemi: [0xfff0dc, 0x2a2018, 0.5], env: 0.8, fov: 45, near: 0.01, far: 20 });
    Object.assign(this, { w, top });
    const conc = ctex(512, (g, s) => { g.fillStyle = '#7c7a75'; g.fillRect(0, 0, s, s); speckle(g, s, s, ['#5f5d58', '#9a9892', '#4a4844'], 14000, 2.5); }, [4, 4]);
    add(w.scene, new THREE.PlaneGeometry(6, 6), M({ map: conc, roughness: 0.9 }), 0, 0, 1, false).rotation.x = -Math.PI / 2;
    w.scene.children[w.scene.children.length - 1].receiveShadow = true;
    // Pegboard wall
    const peg = ctex(512, (g, s) => {
      g.fillStyle = '#b48a5c'; g.fillRect(0, 0, s, s); speckle(g, s, s, ['#9a7046', '#c9a272'], 6000, 2);
      g.fillStyle = '#2a1e12'; for (let y = 16; y < s; y += 32) for (let x = 16; x < s; x += 32) { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }
    }, [6, 3]);
    add(w.scene, new THREE.PlaneGeometry(4, 2.2), M({ map: peg, roughness: 0.8 }), 0, 1.1, -0.06, false).receiveShadow = true;
    // Steel ruler with mm ticks
    // ponytail: 5 mm resolution is all a phone screen resolves at this distance
    const rulerTex = ctex(256, (g, s, h) => {
      g.fillStyle = '#e3e6e9'; g.fillRect(0, 0, s, h);
      const pxPerMm = h / (top * 1000);
      g.fillStyle = '#111317'; g.font = '800 64px Helvetica, Arial, sans-serif'; g.textAlign = 'right'; g.textBaseline = 'middle';
      for (let mm = 0; mm <= top * 1000; mm += 5) {
        const y = h - mm * pxPerMm, big = mm % 100 === 0, ten = mm % 10 === 0;
        g.fillRect(0, y - (big ? 3 : 2), big ? 150 : ten ? 95 : 55, big ? 6 : 4);
        if (ten && !big && mm % 50 === 0) g.fillText(String(mm / 10), s - 10, y);
        if (big && mm) { g.save(); g.fillStyle = '#c8102e'; g.fillText(String(mm / 10), s - 10, y); g.restore(); }
      }
    }, [1, 1], true, 8192);
    add(w.scene, new THREE.BoxGeometry(0.034, top, 0.003), P({ color: 0xc9ccd0, metalness: 1, roughness: 0.35 }), -0.05, top / 2, -0.055);
    add(w.scene, new THREE.PlaneGeometry(0.032, top), M({ map: rulerTex, roughness: 0.4, metalness: 0.3 }), -0.05, top / 2, -0.0528, false);
    // Target clamp + tolerance band + LED bar
    this.band = add(w.scene, new THREE.BoxGeometry(0.05, 2 * T_TOL / 1000, 0.006), M({ color: 0x22c55e, emissive: 0x0d7a32, emissiveIntensity: 0.8, transparent: true, opacity: 0.45 }), -0.05, 0.4, -0.05, false);
    this.clamp = add(w.scene, new THREE.BoxGeometry(0.018, 0.012, 0.02), P({ color: 0x16a34a, roughness: 0.3, clearcoat: 1 }), -0.08, 0.4, -0.045);
    this.leds = [];
    for (let i = 0; i < 10; i++) this.leds.push(add(w.scene, new THREE.BoxGeometry(0.012, 0.008, 0.006), M({ color: 0x1a221c, emissive: 0x000000, roughness: 0.4 }), -0.13, 0.4, -0.05, false));
    // Device + laser
    this.device = deviceModel(); w.scene.add(this.device);
    this.beam = add(w.scene, new THREE.CylinderGeometry(0.0022, 0.0022, 1, 8), M({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 3, transparent: true, opacity: 0.6 }), 0, 0, 0, false);
    this.dot = add(w.scene, new THREE.CircleGeometry(0.004, 16), M({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 4 }), 0, 0.0005, 0, false);
    this.dot.rotation.x = -Math.PI / 2;
    return w;
  },
  reset() { Object.assign(this, { round: 0, score: 0, target: null, h: (cfg.minMm + cfg.maxMm) / 2000 }); this.next(); },
  next() {
    const lo = cfg.minMm + 40, hi = cfg.maxMm - 40;
    let t;
    do t = Math.round(rand(lo, hi) / 10) * 10; while (this.target && Math.abs(t - this.target) < (hi - lo) / 4);
    Object.assign(this, { target: t, hold: 0, tRound: 0 });
    const y = t / 1000;
    this.band.position.y = y; this.clamp.position.y = y;
    this.leds.forEach((l, i) => l.position.y = y - 0.045 + i * 0.01);
  },
  idle(dt) { this.place(dt); },
  place(dt) {
    const d = distMm();
    if (d != null) this.h = damp(this.h, d / 1000, 25, dt);
    // Laser exits the turret (x = +41 mm on the enclosure); device hangs in front of the ruler
    this.device.position.set(0.01, this.h, 0.02);
    const lx = 0.01 + 0.041;
    this.beam.visible = this.dot.visible = d != null;
    this.beam.scale.y = this.h; this.beam.position.set(lx, this.h / 2, 0.02);
    this.dot.position.set(lx, 0.0005, 0.02);
    // Close-up camera rides with the device so the ruler stays readable; pulls back to show the target too
    const cam = this.w.camera, ty = this.target / 1000, span = Math.abs(ty - this.h);
    const cy = (this.h + clamp(ty, this.h - 0.25, this.h + 0.25)) / 2, cd = 0.4 + Math.min(0.5, span * 0.9);
    this.camY = this.camY == null ? cy : damp(this.camY, cy, 4, dt);
    this.camD = this.camD == null ? cd : damp(this.camD, cd, 3, dt);
    cam.position.set(0.16, this.camY + 0.03, this.camD); cam.lookAt(0.0, this.camY, -0.03);
    const lit = Math.round(clamp((this.hold || 0) / T_HOLD, 0, 1) * 10);
    this.leds.forEach((l, i) => { l.material.emissive.set(i < lit ? 0x22ff66 : 0x000000); l.material.emissiveIntensity = 2; });
  },
  update(dt) {
    const d = distMm();
    this.tRound += dt;
    const inside = d != null && Math.abs(d - this.target) <= T_TOL;
    this.hold = inside ? this.hold + dt : Math.max(0, this.hold - dt * 2);
    if (inside && Math.random() < dt * 8) beep(400 + this.hold * 500, 0.03, 'sine', 0.04);
    if (this.hold >= T_HOLD) {
      const pts = Math.max(100, Math.round(1000 - (this.tRound - T_HOLD) * 90));
      this.score += pts; this.round++;
      beep(1200, 0.12, 'triangle', 0.1); toast(`+${pts}`, '#4ade80', 0.8);
      if (this.round >= T_ROUNDS) return over(this.score);
      this.next();
    }
    this.place(dt);
  },
  hud() {
    const d = distMm(), diff = d == null ? null : Math.round(d - this.target);
    return `<div class="big">${this.target} mm</div><div class="dim">Цел ${Math.min(this.round + 1, T_ROUNDS)}/${T_ROUNDS} · ${this.score} т. · ${d == null ? '<span style="color:#f59e0b">няма лъч</span>' : `сега ${Math.round(d)} mm (${diff > 0 ? '+' : diff < 0 ? '−' : '±'}${Math.abs(diff)})`}</div>`;
  },
};

// =============================================================================
// Engine
// =============================================================================
const GAMES = [swallow, coins, rocket, target, maze, flight, ski, drone, bar, bowling, hoops, darts, golf, safe];
let active = null, state = 'menu', lastResult;

function renderMenu() {
  $('menu').innerHTML = GAMES.map(g => {
    const b = best[g.id];
    return `<button class="gcard" data-id="${g.id}">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${g.icon}</svg>
      <b>${g.title}</b><span class="tag">${g.tag}</span><span class="rec">${b != null ? `Рекорд: ${b} ${g.unit}` : ''}</span></button>`;
  }).join('');
}
$('menu').onclick = e => { const c = e.target.closest('.gcard'); if (c) open(c.dataset.id); };

function open(id) {
  if (W3) dispose(W3.scene);
  active = GAMES.find(g => g.id === id);
  $('menu').hidden = true; $('play').hidden = false;
  W3 = active.build();
  resize();
  active.reset();
  state = 'ready'; lastResult = undefined;
  toastT = 0; $('toast').classList.remove('on'); $('arrow').hidden = true;
  showOverlay();
  $('stage').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function back() {
  if (document.fullscreenElement) document.exitFullscreen();
  if (W3) dispose(W3.scene);
  W3 = null; active = null; state = 'menu';
  $('arrow').hidden = true;
  $('play').hidden = true; $('menu').hidden = false; renderMenu();
}
function showOverlay(result, msg) {
  const g = active;
  $('ovTitle').textContent = g.title;
  $('ovHelp').textContent = g.help;
  $('ovSim').textContent = inp.ble ? '' : g.simHelp;
  const b = best[g.id] != null ? `Рекорд: ${best[g.id]} ${g.unit}` : '';
  let r = '';
  if (result !== undefined) r = (result == null ? (msg || 'Край') : `Резултат: ${result} ${g.unit}${msg ? ' — ' + msg : ''}`) + (b ? ' · ' + b : '');
  else r = b;
  $('ovResult').textContent = r;
  $('btnStart').textContent = result !== undefined ? 'Пак' : 'Старт';
  $('ov').hidden = false;
}
function start() {
  if (!active) return;
  if (actx && actx.state === 'suspended') actx.resume();
  ac();
  calibrate();
  active.reset();
  state = 'play'; $('ov').hidden = true;
}
function over(score, msg) {
  if (state !== 'play') return;
  state = 'over'; sim.charging = false;
  if (score != null) {
    const prev = best[active.id];
    if (prev == null || (active.lower ? score < prev : score > prev)) { best[active.id] = score; localStorage.setItem('vbt-g3-best', JSON.stringify(best)); }
  }
  lastResult = score;
  showOverlay(score, msg);
}
$('btnStart').onclick = start;
$('btnBack').onclick = back;
$('btnRecal').onclick = () => { calibrate(); toast('Калибрирано', '#38bdf8', 0.8); };
$('btnFull').onclick = () => document.fullscreenElement ? document.exitFullscreen() : stage.requestFullscreen && stage.requestFullscreen();
$('setMin').onclick = () => { const d = distMm(); if (d != null) { cfg.minMm = Math.round(d); $('minMm').value = cfg.minMm; saveCfg(); } };
$('setMax').onclick = () => { const d = distMm(); if (d != null) { cfg.maxMm = Math.round(d); $('maxMm').value = cfg.maxMm; saveCfg(); } };

let last = performance.now(), hudAt = 0;
function tick(dt, now) {
  if (!inp.ble) simTick(dt);
  if (active && W3) {
    if (state === 'play') active.update(dt); else if (active.idle) active.idle(dt);
    renderer.render(W3.scene, W3.camera);
  }
  if (toastT > 0 && (toastT -= dt) <= 0) $('toast').classList.remove('on');
  $('meter').hidden = !sim.charging;
  if (sim.charging) $('meter').firstElementChild.style.width = (sim.charge * 100) + '%';
  if (now - hudAt > 100) {
    hudAt = now;
    while (inp.hz.length && now - inp.hz[0] > 1000) inp.hz.shift();
    const d = distMm(), c = ctl();
    $('pDist').textContent = d == null ? 'няма лъч' : `${Math.round(d)} mm`;
    $('pTilt').textContent = `наклон X ${Math.round(Math.asin(c.tx * 0.5) / DEG)}° · Y ${Math.round(Math.asin(c.ty * 0.5) / DEG)}° · посока ${Math.round(c.aimX)}°`;
    $('pAcc').textContent = `a ${inp.acc.toFixed(2)} m/s²`;
    $('pW').textContent = `ω ${inp.w.toFixed(1)} rad/s`;
    $('pHz').textContent = `${inp.ble ? inp.hz.length : 0} Hz`;
    $('hud').innerHTML = active && state === 'play' && active.hud ? active.hud() : '';
  }
}
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!embedHidden) tick(dt, now);   // ponytail: an embed on a hidden page skips rendering
  requestAnimationFrame(frame);
}
renderMenu();
requestAnimationFrame(frame);

// Debug / test hook (used to step frames when the tab is hidden)
window.G3 = { GAMES, open, start, back, ctl, sim, inp, cal, get state() { return state; }, get active() { return active; },
  step(n = 1, dt = 1 / 60) { for (let i = 0; i < n; i++) { last = performance.now(); tick(dt, performance.now()); } }, dartScore, bowlScore };
