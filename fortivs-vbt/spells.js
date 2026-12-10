// Залата на заклинанията: lives in a shadow root on index.html#spells, which owns the link and calls onHost.
import { Wand, listen, recognize, learn, mine, GLYPHS, glyphPath, CAST, clamp } from './wand.js';

const root = document.getElementById('spellsHost').shadowRoot;
const $ = id => root.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const TAU = Math.PI * 2;
const R = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.random() * a.length | 0];
const ease = t => 1 - (1 - clamp(t, 0, 1)) ** 3;
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const env = (t, dur, a = .3, r = .8) => clamp(Math.min(t / a, (dur - t) / r), 0, 1);
const NEAR = 0.06;   // the asked-for spell may trail the best match by this much

// =====================================================================
// The spells: glyph, name, colour (r,g,b), effect, sound
// =====================================================================
const SPELLS = [
  { g: 'check',    name: 'Lux Clara',          gist: 'Светлина, която прогонва мрака.',            col: '255,236,180', fx: fxLux },
  { g: 'peaks',    name: 'Ignis Ardens',       gist: 'Огън, който лумва от каменния под.',          col: '255,138,61',  fx: fxIgnis },
  { g: 'triangle', name: 'Glacies',            gist: 'Скреж, който сковава залата.',                col: '160,225,255', fx: fxGlacies },
  { g: 'bolt',     name: 'Fulgur',             gist: 'Мълния, която разцепва нощта.',               col: '200,170,255', fx: fxFulgur },
  { g: 'circle',   name: 'Aegis Aurea',        gist: 'Златен щит около теб.',                       col: '255,211,90',  fx: fxAegis },
  { g: 'wave',     name: 'Ventus',             gist: 'Вихър, който разлюлява свещите.',             col: '160,245,210', fx: fxVentus },
  { g: 'heart',    name: 'Floreat',            gist: 'Цветя и пеперуди, където погледнеш.',         col: '255,158,199', fx: fxFloreat },
  { g: 'infinity', name: 'Levitas',            gist: 'Книги и пера, които се издигат.',             col: '205,182,255', fx: fxLevitas },
  { g: 'star',     name: 'Stellae Cadentes',   gist: 'Звезден фойерверк над залата.',               col: '255,227,122', fx: fxStellae },
  { g: 'spiral',   name: 'Spiritus Argenteus', gist: 'Сребърен феникс, който прелита през залата.', col: '216,236,255', fx: fxSpiritus }
];
const byGlyph = Object.fromEntries(SPELLS.map(s => [s.g, s]));

// =====================================================================
// Sound: small WebAudio synths, nothing to download
// =====================================================================
const snd = { ctx: null, out: null, on: localStorage.getItem('vbt.spells.sound') !== '0', noise: null };
function audio() {
  if (!snd.on) return null;
  if (!snd.ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    snd.ctx = new AC();
    const comp = snd.ctx.createDynamicsCompressor();
    snd.out = snd.ctx.createGain(); snd.out.gain.value = .75;
    snd.out.connect(comp); comp.connect(snd.ctx.destination);
  }
  if (snd.ctx.state === 'suspended') snd.ctx.resume();
  return snd.ctx;
}
function tone(f, at, dur, g = .06, type = 'sine') {
  const a = audio(); if (!a) return;
  const t = a.currentTime + at, o = a.createOscillator(), v = a.createGain();
  o.type = type; o.frequency.value = f;
  v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(g, t + .008); v.gain.exponentialRampToValueAtTime(.0001, t + dur);
  o.connect(v); v.connect(snd.out); o.start(t); o.stop(t + dur + .05);
}
const bell = (f, at = 0, g = .06, dur = 1.8) => { tone(f, at, dur, g); tone(f * 2.76, at, dur * .45, g * .3); tone(f * 5.4, at, dur * .22, g * .12); };
function hiss(at, dur, type, f0, f1, q = 1, g = .2) {
  const a = audio(); if (!a) return;
  if (!snd.noise) {
    snd.noise = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
    const d = snd.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = a.currentTime + at, s = a.createBufferSource(), f = a.createBiquadFilter(), v = a.createGain();
  s.buffer = snd.noise; s.loop = true;
  f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(g, t + Math.min(.08, dur * .2)); v.gain.exponentialRampToValueAtTime(.0001, t + dur);
  s.connect(f); f.connect(v); v.connect(snd.out); s.start(t); s.stop(t + dur + .05);
}
const PENTA = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760];
const SFX = {
  cast()    { [0, 2, 4, 5, 7].forEach((k, i) => bell(PENTA[k], i * .07, .05)); hiss(0, .8, 'bandpass', 700, 3400, .7, .07); },
  fizzle()  { hiss(0, .5, 'bandpass', 1500, 220, 1.3, .12); tone(196, 0, .35, .03, 'triangle'); },
  aim()     { bell(PENTA[4], 0, .05, 1.2); bell(PENTA[7], .09, .04, 1.4); },
  fire()    { hiss(0, 2, 'lowpass', 260, 2600, .6, .34); hiss(.15, 1.6, 'bandpass', 900, 260, .7, .14); },
  ice()     { [0, 3, 5, 8, 6, 9].forEach((k, i) => bell(PENTA[k] * 2, .05 + i * .1, .03, 1.3)); },
  thunder() { hiss(.02, .22, 'highpass', 3500, 1500, .5, .3); hiss(.1, 2.8, 'lowpass', 700, 55, .8, .7); },
  shield()  { bell(392, 0, .07, 2.6); bell(587.33, .1, .05, 2.6); bell(783.99, .2, .045, 2.6); },
  wind()    { hiss(0, 2.8, 'bandpass', 240, 1300, 2.5, .32); hiss(.4, 2.2, 'bandpass', 700, 300, 3, .16); },
  bloom()   { [4, 5, 7, 8, 7, 5, 4, 2].forEach((k, i) => bell(PENTA[k], i * .11, .04, 1.2)); },
  float()   { [0, 4, 2, 6, 4].forEach((k, i) => bell(PENTA[k] / 2, i * .28, .05, 2.4)); },
  pop()     { hiss(0, .32, 'bandpass', 2800, 350, .8, .26); bell(pick(PENTA) * 2, .04, .025, .9); },
  phoenix() { hiss(0, 3.6, 'bandpass', 380, 2800, 4, .12); [0, 2, 4, 7, 9, 7, 4].forEach((k, i) => bell(PENTA[k], .4 + i * .16, .045, 2)); },
  tick()    { tone(1760, 0, .05, .015); }
};

// =====================================================================
// Canvas, sprites, particles
// =====================================================================
const stage = $('stage'), cv = $('cv'), ctx = cv.getContext('2d');
let W = 800, H = 450, DPR = 1, T = 0, bg = null, winStars = [], candles = [], motes = [];
const world = { light: 0, lx: 0, ly: 0, wind: 0, tint: 0, tintCol: '0,0,0', shake: 0, flash: 0 };

const sprites = new Map();
function glow(col) {
  let s = sprites.get(col);
  if (!s) {
    s = document.createElement('canvas'); s.width = s.height = 64;
    const g = s.getContext('2d'), rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(.16, `rgba(${col},.95)`);
    rg.addColorStop(.45, `rgba(${col},.3)`); rg.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = rg; g.fillRect(0, 0, 64, 64); sprites.set(col, s);
  }
  return s;
}
function blob(col, x, y, r, a = 1) { if (r <= 0 || a <= 0) return; ctx.globalAlpha = Math.min(1, a); ctx.drawImage(glow(col), x - r, y - r, r * 2, r * 2); }

const MAXP = calm ? 700 : 2600;
const parts = [];
function emit(o) {
  if (parts.length >= MAXP) return;
  parts.push(Object.assign({ vx: 0, vy: 0, g: 0, drag: 0, life: 0, ttl: 1, size: 4, end: 0, rot: 0, vr: 0, a: 1, kind: 'glow', col: '255,231,168', tw: 0, ph: 0, sway: 0, swayA: 0, w: 0 }, o));
}
const fadeIO = k => k < .12 ? k / .12 : 1 - (k - .12) / .88;
function stepParts(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life += dt;
    if (p.life >= p.ttl) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; }
    const d = Math.exp(-p.drag * dt);
    p.vx = p.vx * d + world.wind * 700 * p.w * dt;
    p.vy = p.vy * d + p.g * dt;
    if (p.sway) p.vx += Math.sin(p.life * p.sway + p.ph) * p.swayA * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
  }
}
function starPath(x, y, r, rot) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rot - Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .42 : r;
    i ? ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
}
function drawParts() {
  // solid things first (petals, leaves, snowflakes), then everything that glows, added up
  for (const p of parts) {
    if (p.kind !== 'petal' && p.kind !== 'leaf' && p.kind !== 'flake') continue;
    const a = p.a * fadeIO(p.life / p.ttl), s = p.size;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.globalAlpha = a;
    if (p.kind === 'flake') {
      ctx.strokeStyle = `rgb(${p.col})`; ctx.lineWidth = Math.max(1, s * .16); ctx.lineCap = 'round'; ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const c = Math.cos(i * Math.PI / 3), n = Math.sin(i * Math.PI / 3);
        ctx.moveTo(0, 0); ctx.lineTo(c * s, n * s);
        const bx = c * s * .55, by = n * s * .55, c2 = Math.cos(i * Math.PI / 3 + .7) * s * .3, n2 = Math.sin(i * Math.PI / 3 + .7) * s * .3, c3 = Math.cos(i * Math.PI / 3 - .7) * s * .3, n3 = Math.sin(i * Math.PI / 3 - .7) * s * .3;
        ctx.moveTo(bx, by); ctx.lineTo(bx + c2, by + n2); ctx.moveTo(bx, by); ctx.lineTo(bx + c3, by + n3);
      }
      ctx.stroke();
    } else {
      ctx.fillStyle = `rgb(${p.col})`; ctx.beginPath();
      if (p.kind === 'petal') ctx.ellipse(0, 0, s, s * .55, 0, 0, TAU);
      else { ctx.moveTo(-s, 0); ctx.quadraticCurveTo(0, -s * .75, s, 0); ctx.quadraticCurveTo(0, s * .75, -s, 0); }
      ctx.fill();
      if (p.kind === 'leaf') { ctx.strokeStyle = 'rgba(40,30,10,.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-s * .8, 0); ctx.lineTo(s * .8, 0); ctx.stroke(); }
    }
    ctx.restore();
  }
  ctx.globalCompositeOperation = 'lighter';
  for (const p of parts) {
    const k = p.life / p.ttl;
    const a = p.a * fadeIO(k) * (p.tw ? .5 + .5 * Math.sin(p.life * p.tw + p.ph) : 1);
    const r = p.size + (p.end - p.size) * k;
    switch (p.kind) {
      case 'glow': blob(p.col, p.x, p.y, r, a); break;
      case 'flame': blob(k < .3 ? '255,226,150' : k < .62 ? '255,140,50' : '200,60,30', p.x, p.y, r, a * .9); break;
      case 'spark':
        ctx.globalAlpha = a; ctx.strokeStyle = `rgb(${p.col})`; ctx.lineWidth = Math.max(.6, r); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * .035, p.y - p.vy * .035); ctx.stroke(); break;
      case 'streak':
        ctx.globalAlpha = a; ctx.strokeStyle = `rgb(${p.col})`; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.moveTo(p.x - p.size, p.y + Math.sin(p.life * 4 + p.ph) * 16);
        ctx.quadraticCurveTo(p.x - p.size * .45, p.y - 12, p.x, p.y); ctx.stroke(); break;
      case 'star':
        blob(p.col, p.x, p.y, r * 2.2, a * .6);
        ctx.globalAlpha = a; ctx.fillStyle = `rgb(${p.col})`; starPath(p.x, p.y, r, p.rot); ctx.fill(); break;
    }
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}

// =====================================================================
// The hall: painted once per size, then candles, motes and stars live
// =====================================================================
function winPath(g, cx, ww, ys, yb) {
  const xl = cx - ww / 2, xr = cx + ww / 2;
  g.beginPath(); g.moveTo(xl, yb); g.lineTo(xl, ys);
  g.arc(xr, ys, ww, Math.PI, Math.PI * 4 / 3); g.arc(xl, ys, ww, -Math.PI / 3, 0);
  g.lineTo(xr, yb); g.closePath();
}
function paintBackground() {
  bg = bg || document.createElement('canvas');
  bg.width = cv.width; bg.height = cv.height;
  const g = bg.getContext('2d');
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  let lg = g.createLinearGradient(0, 0, 0, H);
  lg.addColorStop(0, '#0a081d'); lg.addColorStop(.55, '#171036'); lg.addColorStop(1, '#0b0718');
  g.fillStyle = lg; g.fillRect(0, 0, W, H);
  // stone courses
  const rows = 17, rh = H / rows;
  for (let r = 0; r < rows; r++) {
    let x = (r % 2) * -rh * 1.1;
    while (x < W) {
      const w = rh * R(1.6, 2.7);
      g.fillStyle = `rgba(${R(150, 200) | 0},${R(140, 175) | 0},255,${R(.014, .045).toFixed(3)})`;
      g.fillRect(x + 1.5, r * rh + 1.5, w - 3, rh - 3);
      x += w;
    }
  }
  // gothic windows; the moon sits in a side one, clear of the spell's name
  winStars = [];
  const narrow = W < H;
  const ww = Math.min(W * (narrow ? .42 : .19), H * .36);
  const wins = narrow ? [[.5, ww, .44, .8, true]] : [[.15, ww * .74, .38, .76, false], [.5, ww, .32, .8, false], [.85, ww * .74, .38, .76, true]];
  for (const [fx, w, fys, fyb, moon] of wins) {
    const cx = fx * W, ys = fys * H, yb = fyb * H, apex = ys - w * .866;
    // moonlight falling to the floor
    g.globalCompositeOperation = 'lighter';
    const sg = g.createLinearGradient(0, ys, 0, H);
    sg.addColorStop(0, 'rgba(140,160,255,.09)'); sg.addColorStop(1, 'rgba(140,160,255,0)');
    g.fillStyle = sg; g.beginPath();
    g.moveTo(cx - w / 2, ys); g.lineTo(cx + w / 2, ys); g.lineTo(cx + w * .95, H); g.lineTo(cx - w * .2, H); g.closePath(); g.fill();
    g.globalCompositeOperation = 'source-over';
    // the night through the glass
    g.save(); winPath(g, cx, w, ys, yb); g.clip();
    const sky = g.createLinearGradient(0, apex, 0, yb);
    sky.addColorStop(0, '#26386f'); sky.addColorStop(.6, '#152251'); sky.addColorStop(1, '#0d1638');
    g.fillStyle = sky; g.fillRect(cx - w, apex, w * 2, yb - apex);
    const neb = g.createRadialGradient(cx - w * .2, ys, 0, cx - w * .2, ys, w * .9);
    neb.addColorStop(0, 'rgba(170,120,255,.22)'); neb.addColorStop(1, 'rgba(170,120,255,0)');
    g.fillStyle = neb; g.fillRect(cx - w, apex, w * 2, yb - apex);
    for (let i = 0; i < w * 1.1; i++) {
      const x = cx + R(-.5, .5) * w, y = R(apex, yb), r = Math.random() < .9 ? R(.3, .9) : R(1, 1.6);
      g.fillStyle = `rgba(235,240,255,${R(.3, .9).toFixed(2)})`; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      if (r > 1 && winStars.length < 60) winStars.push({ x, y, r, ph: R(0, 9), sp: R(1, 3) });
    }
    if (moon) {
      const mx = cx + w * .1, my = ys - w * .12, mr = w * .17;
      const halo = g.createRadialGradient(mx, my, mr * .8, mx, my, mr * 4);
      halo.addColorStop(0, 'rgba(240,236,210,.35)'); halo.addColorStop(1, 'rgba(240,236,210,0)');
      g.fillStyle = halo; g.fillRect(cx - w, apex, w * 2, yb - apex);
      const mg = g.createRadialGradient(mx - mr * .3, my - mr * .3, mr * .1, mx, my, mr);
      mg.addColorStop(0, '#fffbea'); mg.addColorStop(1, '#d9d2b4');
      g.fillStyle = mg; g.beginPath(); g.arc(mx, my, mr, 0, TAU); g.fill();
      g.fillStyle = 'rgba(150,140,110,.22)';
      for (const [dx, dy, rr] of [[-.3, .1, .22], [.25, -.25, .14], [.15, .35, .18], [-.1, -.4, .1]]) { g.beginPath(); g.arc(mx + dx * mr, my + dy * mr, rr * mr, 0, TAU); g.fill(); }
    }
    // leading and tracery
    g.strokeStyle = 'rgba(8,6,20,.9)'; g.lineWidth = Math.max(2.5, w * .03);
    g.beginPath(); g.moveTo(cx, apex); g.lineTo(cx, yb);
    for (const y of [ys, (ys + yb) / 2]) { g.moveTo(cx - w / 2, y); g.lineTo(cx + w / 2, y); }
    g.stroke();
    g.beginPath(); g.arc(cx, ys - w * .36, w * .15, 0, TAU); g.stroke();
    g.restore();
    // stone frame with a cold rim light
    winPath(g, cx, w, ys, yb);
    g.strokeStyle = '#1d1737'; g.lineWidth = w * .085; g.stroke();
    g.strokeStyle = 'rgba(165,175,255,.22)'; g.lineWidth = 1.4; g.stroke();
    g.fillStyle = '#1d1737'; g.fillRect(cx - w * .62, yb, w * 1.24, H * .018);
  }
  // floor with tiles running to the far wall
  const fy = H * .83;
  lg = g.createLinearGradient(0, fy, 0, H);
  lg.addColorStop(0, '#120c27'); lg.addColorStop(1, '#060410');
  g.fillStyle = lg; g.fillRect(0, fy, W, H - fy);
  g.strokeStyle = 'rgba(180,170,255,.07)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(0, fy); g.lineTo(W, fy);
  for (let i = -12; i <= 12; i++) { g.moveTo(W / 2 + i * W * .04, fy); g.lineTo(W / 2 + i * W * .16, H); }
  for (const k of [.18, .4, .68]) { const y = fy + (H - fy) * k; g.moveTo(0, y); g.lineTo(W, y); }
  g.stroke();
  // vignette
  const vg = g.createRadialGradient(W / 2, H * .45, Math.min(W, H) * .3, W / 2, H * .45, Math.max(W, H) * .78);
  vg.addColorStop(0, 'rgba(3,2,10,0)'); vg.addColorStop(1, 'rgba(3,2,10,.72)');
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
}
function placeHall() {
  const n = W < 640 ? 8 : 14;
  candles = Array.from({ length: n }, (_, i) => {
    const left = i % 2 === 0, far = i >= n - 3;
    return {
      x: far ? R(.36, .64) * W : (left ? R(.03, .3) : R(.7, .97)) * W,
      y: far ? R(.02, .06) * H : R(.06, .46) * H,
      s: far ? R(.4, .55) : R(.65, 1.15), ph: R(0, 9), ph2: R(0, 9)
    };
  }).sort((a, b) => a.s - b.s);
  if (!motes.length) motes = Array.from({ length: calm ? 24 : 70 }, () => ({ x: Math.random(), y: Math.random(), vx: R(-.006, .006), vy: R(-.02, -.006), s: R(.6, 1.8), ph: R(0, 9) }));
}
function drawCandle(c) {
  const s = c.s * clamp(H / 560, .6, 1.4), bob = Math.sin(T * .7 + c.ph) * 5 * s;
  const x = c.x, y = c.y + bob, w = 7 * s, h = 38 * s;
  const g = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
  g.addColorStop(0, '#cdb991'); g.addColorStop(.45, '#f7eed6'); g.addColorStop(1, '#9d8a63');
  ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(x - w / 2, y, w, h);
  ctx.fillStyle = '#fbf3df'; ctx.beginPath(); ctx.ellipse(x, y, w / 2, w * .18, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#efe3c2'; ctx.beginPath(); ctx.ellipse(x + w * .28, y + h * .16, w * .12, h * .12, 0, 0, TAU); ctx.fill();
  const fl = 1 + .13 * Math.sin(T * 13 + c.ph) + .08 * Math.sin(T * 7.3 + c.ph2);
  const fh = 11 * s * fl * (1 + world.light * .45), fw = 3.4 * s;
  const lean = clamp(world.wind * .95 + Math.sin(T * 2.1 + c.ph) * .06 + world.wind * Math.sin(T * 17 + c.ph) * .25, -1.3, 1.3);
  ctx.save(); ctx.translate(x, y - 1.5 * s); ctx.rotate(lean);
  const fg = ctx.createRadialGradient(0, -fh * .3, 0, 0, -fh * .35, fh * .8);
  fg.addColorStop(0, '#fffbe8'); fg.addColorStop(.35, '#ffd77a'); fg.addColorStop(.75, 'rgba(255,140,40,.85)'); fg.addColorStop(1, 'rgba(255,90,20,0)');
  ctx.fillStyle = fg; ctx.beginPath();
  ctx.moveTo(0, -fh); ctx.quadraticCurveTo(fw, -fh * .3, 0, 0); ctx.quadraticCurveTo(-fw, -fh * .3, 0, -fh); ctx.fill();
  ctx.restore();
  ctx.globalCompositeOperation = 'lighter';
  blob('255,186,90', x + Math.sin(lean) * fh * .5, y - fh * .45, 28 * s * (1 + world.light * 1.3) * fl, .55);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
}
function drawAmbient(dt) {
  ctx.globalCompositeOperation = 'lighter';
  for (const st of winStars) blob('220,230,255', st.x, st.y, st.r * 3.2, .25 + .55 * Math.sin(T * st.sp + st.ph) ** 2);
  for (const m of motes) {
    m.x += (m.vx + world.wind * .35) * dt; m.y += m.vy * dt + Math.sin(T * .8 + m.ph) * .002 * dt;
    if (m.x > 1.02) m.x = -.02; if (m.x < -.02) m.x = 1.02; if (m.y < -.02) { m.y = 1.02; m.x = Math.random(); }
    blob('255,214,150', m.x * W, m.y * H, m.s * 3.5, .18 + .3 * Math.sin(T * 1.3 + m.ph) ** 2);
  }
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  for (const c of candles) drawCandle(c);
}
function drawWorldLight() {
  if (world.light > .01) {
    ctx.globalCompositeOperation = 'screen';
    const g = ctx.createRadialGradient(world.lx, world.ly, 0, world.lx, world.ly, Math.max(W, H) * .9);
    g.addColorStop(0, `rgba(255,224,160,${.55 * world.light})`); g.addColorStop(.45, `rgba(190,160,255,${.16 * world.light})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  if (world.tint > .01) { ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = `rgba(${world.tintCol},${world.tint})`; ctx.fillRect(0, 0, W, H); }
  ctx.globalCompositeOperation = 'source-over';
}

// =====================================================================
// Spell effects. Each returns { dur, update(dt), draw(), back? }; t is filled in by play()
// =====================================================================
const fxs = [];
function play(f) { f.t = 0; fxs.push(f); if (fxs.length > 4) fxs.shift(); }

function fxLux(x, y) {
  const dur = 4.4, tx = clamp(x, W * .2, W * .8), ty = clamp(y - H * .12, H * .38, H * .7);   // below the spell's name
  SFX.cast();
  return { dur, x, y,
    update() {
      const k = ease(this.t / .9);
      this.x = x + (tx - x) * k; this.y = y + (ty - y) * k - Math.sin(k * Math.PI) * H * .06;
      const e = env(this.t, dur, .9, 1.8);
      world.light = Math.max(world.light, e); world.lx = this.x; world.ly = this.y;
      if (this.t < dur - 1) for (let i = 0; i < (calm ? 1 : 3); i++) {
        const a = R(0, TAU), v = R(20, 130);
        emit({ x: this.x, y: this.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 1.2, ttl: R(.8, 1.6), size: R(2, 5), col: '255,240,200', tw: 9, ph: R(0, 9) });
      }
    },
    draw() {
      const e = env(this.t, dur, .5, 1.5), L = Math.hypot(W, H);
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, L * .7);
      g.addColorStop(0, `rgba(255,236,180,${.15 * e})`); g.addColorStop(1, 'rgba(255,236,180,0)');
      ctx.fillStyle = g; ctx.globalAlpha = 1;
      for (let i = 0; i < 12; i++) {
        const a = i / 12 * TAU + this.t * .18, w = .06 + .03 * Math.sin(this.t * 2 + i);
        ctx.beginPath(); ctx.moveTo(this.x, this.y);
        ctx.lineTo(this.x + Math.cos(a - w) * L, this.y + Math.sin(a - w) * L); ctx.lineTo(this.x + Math.cos(a + w) * L, this.y + Math.sin(a + w) * L); ctx.fill();
      }
      const p = 1 + .08 * Math.sin(this.t * 6);
      blob('255,226,150', this.x, this.y, 120 * e * p, .85 * e); blob('255,252,240', this.x, this.y, 34 * e * p, 1);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    } };
}

function fxIgnis(x, y) {
  const dur = 3.9;
  SFX.cast(); SFX.fire();
  for (let i = 0; i < (calm ? 30 : 90); i++) {
    const a = R(0, TAU), v = R(120, 480);
    emit({ kind: 'flame', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 2.6, g: -160, ttl: R(.5, 1.1), size: R(14, 30) });
  }
  return { dur,
    update() {
      const e = env(this.t, dur, .25, 1.2);
      world.tint = Math.max(world.tint, .14 * e); world.tintCol = '255,100,30';
      world.light = Math.max(world.light, .35 * e); world.lx = W / 2; world.ly = H * 1.1;
      if (this.t > .12 && this.t < dur - 1.2) {
        for (let i = 0; i < (calm ? 3 : 9); i++)
          emit({ kind: 'flame', x: R(-20, W + 20), y: H + R(0, 30), vx: R(-30, 30), vy: R(-470, -200) * clamp(H / 650, .6, 1.4), drag: .4, ttl: R(.7, 1.4), size: R(22, 48), w: .3 });
        if (Math.random() < .7) emit({ kind: 'spark', x: R(0, W), y: H, vx: R(-60, 60), vy: R(-700, -300), g: 220, ttl: R(1, 2), size: 1.7, end: .5, col: '255,200,120', sway: 9, swayA: 260, ph: R(0, 9) });
      }
    },
    draw() {} };
}

function fxGlacies(x, y) {
  const dur = 5, segs = [];
  const grow = (x0, y0, a, len, depth, t0) => {
    if (depth > 5 || len < 5) return;
    const x1 = x0 + Math.cos(a) * len, y1 = y0 + Math.sin(a) * len, t1 = t0 + len / 420;
    segs.push([x0, y0, x1, y1, t0, t1, depth]);
    grow(x1, y1, a + R(-.25, .25), len * R(.7, .85), depth + 1, t1);
    if (Math.random() < .85) grow(x1, y1, a + (Math.random() < .5 ? -1 : 1) * R(.5, 1), len * R(.45, .62), depth + 1, t1);
  };
  const L = Math.min(W, H) * .16;
  for (const [cx, cy, a] of [[0, 0, .78], [W, 0, 2.36], [0, H, -.78], [W, H, -2.36]])
    for (let i = 0; i < (calm ? 1 : 3); i++) grow(cx, cy, a + R(-.55, .55), L * R(.8, 1.2), 0, R(0, .3));
  for (let i = 0; i < (calm ? 2 : 7); i++) { const top = Math.random() < .5; grow(R(.1, .9) * W, top ? 0 : H, (top ? 1 : -1) * Math.PI / 2 + R(-.4, .4), L * R(.45, .75), 1, R(.1, .5)); }
  for (let i = 0; i < (calm ? 16 : 48); i++) { const a = R(0, TAU), v = R(150, 620); emit({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 2, ttl: R(.4, .9), size: 2.2, end: .4, col: '205,240,255' }); }
  SFX.cast(); SFX.ice();
  return { dur,
    update() {
      const e = env(this.t, dur, .4, 1.4);
      world.tint = Math.max(world.tint, .16 * e); world.tintCol = '100,170,255';
      if (this.t < dur - 1.3 && Math.random() < (calm ? .3 : .95))
        emit({ kind: 'flake', x: R(0, W), y: -10, vx: R(-15, 15), vy: R(35, 85), ttl: R(4, 6), size: R(3.5, 8), vr: R(-1.5, 1.5), col: '225,245,255', sway: 1.3, swayA: 30, ph: R(0, 9), a: .9, w: .4 });
    },
    draw() {
      const e = env(this.t, dur, .2, 1.4);
      ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
      for (const [wd, al] of [[6, .09], [1, .8]]) {
        for (let d = 0; d <= 5; d++) {
          ctx.strokeStyle = `rgba(205,240,255,${al * e})`; ctx.lineWidth = wd === 1 ? Math.max(.6, 2.4 - d * .35) : wd;
          ctx.beginPath();
          for (const [x0, y0, x1, y1, t0, t1, dep] of segs) {
            if (dep !== d || this.t < t0) continue;
            const f = clamp((this.t - t0) / (t1 - t0), 0, 1);
            ctx.moveTo(x0, y0); ctx.lineTo(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f);
          }
          ctx.stroke();
        }
      }
      for (const s of segs) if (s[6] <= 1 && this.t > s[5]) blob('190,235,255', s[2], s[3], 9, .5 * e);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    } };
}

function boltPath(x0, y0, x1, y1, disp) {     // midpoint displacement
  let pts = [[x0, y0], [x1, y1]];
  for (let k = 0; k < 6; k++) {
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i], nx = ay - by, ny = bx - ax, l = Math.hypot(nx, ny) || 1, o = R(-1, 1) * disp;
      out.push([(ax + bx) / 2 + nx / l * o, (ay + by) / 2 + ny / l * o], [bx, by]);
    }
    pts = out; disp /= 2;
  }
  return pts;
}
function fxFulgur(x, y) {
  const dur = 2.8, strikes = [0, .17, .6].map(at => ({ at, done: false, paths: [] }));
  SFX.cast(); SFX.thunder();
  return { dur,
    update() {
      for (const s of strikes) if (!s.done && this.t >= s.at) {
        s.done = true;
        const sx = x + R(-.25, .25) * W, main = boltPath(sx, -10, x, y, Math.hypot(x - sx, y) * .22);
        s.paths = [main];
        for (let i = 0; i < 3; i++) {
          const p = main[(main.length * R(.2, .7)) | 0], a = Math.atan2(y - p[1], x - p[0]) + R(-.9, .9), l = R(.12, .28) * H;
          s.paths.push(boltPath(p[0], p[1], p[0] + Math.cos(a) * l, p[1] + Math.sin(a) * l, l * .25));
        }
        if (!calm) { world.flash = Math.max(world.flash, .42); world.shake = 13; }
        for (let i = 0; i < (calm ? 14 : 40); i++) { const a = R(0, TAU), v = R(200, 720); emit({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 100, g: 600, drag: 1, ttl: R(.4, .9), size: 2, end: .5, col: '225,210,255' }); }
      }
      const e = env(this.t, dur, .05, 1.5);
      world.tint = Math.max(world.tint, .12 * e); world.tintCol = '110,70,220';
    },
    draw() {
      ctx.globalCompositeOperation = 'lighter'; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      for (const s of strikes) {
        if (!s.done) continue;
        const a = Math.exp(-(this.t - s.at) * 7);
        if (a < .02) continue;
        for (const [w, al, col] of [[16, .12, '170,130,255'], [6, .45, '210,190,255'], [2, 1, '255,255,255']]) {
          ctx.strokeStyle = `rgba(${col},${al * a})`;
          s.paths.forEach((p, pi) => {
            ctx.lineWidth = pi ? w * .5 : w; ctx.beginPath();
            p.forEach(([px, py], i) => i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)); ctx.stroke();
          });
        }
        blob('190,160,255', x, y, 130 * a, .8 * a);
      }
      blob('170,140,255', x, y, 60, .4 * env(this.t, dur, .05, 2));
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    } };
}

function fxAegis(x, y) {
  const dur = 4.3, R0 = Math.min(W, H) * .27;
  x = clamp(x, R0 * .8, W - R0 * .8); y = clamp(y, R0 * .9, H - R0 * .6);
  const hs = R0 / 5, hex = [];
  for (let q = -7; q <= 7; q++) for (let r = -7; r <= 7; r++) {
    const hx = hs * 1.5 * q, hy = hs * Math.sqrt(3) * (r + q / 2), d = Math.hypot(hx, hy);
    if (d < R0 * 1.05) hex.push([hx, hy, d]);
  }
  const ring = 'AEGIS ✦ AUREA ✦ TUTELA ✦ ';
  SFX.cast(); SFX.shield();
  return { dur, r: 0,
    update() {
      if (Math.random() < .6) { const a = R(0, TAU); emit({ x: x + Math.cos(a) * this.r, y: y + Math.sin(a) * this.r, vx: Math.cos(a) * 30, vy: Math.sin(a) * 30 - 20, ttl: R(.6, 1.2), size: R(2, 4), col: '255,220,130', tw: 12, ph: R(0, 9) }); }
      world.light = Math.max(world.light, .25 * env(this.t, dur, .3, 1)); world.lx = x; world.ly = y;
    },
    draw() {
      const t = this.t, e = env(t, dur, .15, 1), r = R0 * (1 - Math.exp(-t * 5) * Math.cos(t * 11));
      this.r = r;
      ctx.save(); ctx.translate(x, y); ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(0, 0, r * .2, 0, 0, Math.max(1, r));
      g.addColorStop(0, 'rgba(255,211,90,0)'); g.addColorStop(.75, `rgba(255,211,90,${.06 * e})`); g.addColorStop(1, `rgba(255,220,120,${.28 * e})`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, Math.max(1, r), 0, TAU); ctx.fill();
      ctx.lineWidth = 1.2;
      for (const [hx, hy, d] of hex) {
        if (d > r) continue;
        const wave = Math.max(0, Math.sin(t * 4 - d / R0 * 6));
        ctx.strokeStyle = `rgba(255,225,140,${(.05 + .28 * wave) * e})`;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; i ? ctx.lineTo(hx + hs * .92 * Math.cos(a), hy + hs * .92 * Math.sin(a)) : ctx.moveTo(hx + hs * .92, hy); }
        ctx.closePath(); ctx.stroke();
      }
      for (const [w, a] of [[16, .1], [5, .35], [2, .9]]) { ctx.strokeStyle = `rgba(255,224,140,${a * e})`; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(0, 0, Math.max(1, r), 0, TAU); ctx.stroke(); }
      ctx.fillStyle = `rgba(255,231,168,${.85 * e})`; ctx.font = `700 ${Math.max(11, R0 * .075)}px "Cinzel Decorative", serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (let i = 0; i < ring.length; i++) { ctx.save(); ctx.rotate(i / ring.length * TAU + t * .35); ctx.translate(0, -r * 1.12); ctx.fillText(ring[i], 0, 0); ctx.restore(); }
      for (let k = 0; k < 3; k++) {
        const u = (t * .8 + k / 3) % 1;
        ctx.strokeStyle = `rgba(255,220,130,${(1 - u) * .35 * e})`; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, Math.max(1, r * (1 + u * .45)), 0, TAU); ctx.stroke();
      }
      ctx.restore(); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    } };
}

function fxVentus(x, y) {
  const dur = 4.2, LEAF = ['214,160,60', '190,110,40', '150,190,80', '230,200,90', '170,80,40'];
  SFX.cast(); SFX.wind();
  for (let i = 0; i < (calm ? 20 : 70); i++) {
    const a = R(0, TAU), r = R(10, 70), v = R(200, 420);
    emit({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, vx: -Math.sin(a) * v + 200, vy: Math.cos(a) * v, drag: 1.5, ttl: R(.6, 1.3), size: R(2, 4), col: '170,250,220' });
  }
  return { dur,
    update() {
      world.wind = Math.max(world.wind, env(this.t, dur, .4, 1.4));
      if (this.t > dur - 1) return;
      for (let i = 0; i < (calm ? 1 : 3); i++) {
        const len = R(60, 190);
        emit({ kind: 'streak', x: R(-200, W * .3), y: R(.05, .95) * H, vx: R(900, 1500), ttl: R(.7, 1.2), size: len, end: len, col: '200,255,235', a: R(.2, .5), ph: R(0, 9) });
      }
      if (Math.random() < (calm ? .3 : .85)) {
        const s = R(6, 11);
        emit({ kind: 'leaf', x: -20, y: R(.1, .9) * H, vx: R(350, 700), vy: R(-60, 60), ttl: R(2.5, 3.5), size: s, end: s, vr: R(-8, 8), col: pick(LEAF), sway: R(2, 4), swayA: R(200, 500), ph: R(0, 9) });
      }
    },
    draw() {} };
}

function fxFloreat(x, y) {
  const dur = 5.8, PET = ['255,158,199', '255,214,228', '214,170,255', '255,236,160', '255,190,150'];
  const n = W < 640 ? 6 : 10, sc = clamp(H / 600, .7, 1.4);
  const flowers = Array.from({ length: n }, (_, i) => ({
    x: (i + .5) / n * W + R(-.3, .3) * W / n, h: R(.16, .42) * H, bend: R(-.25, .25), d: R(0, .6),
    col: pick(PET), np: 5 + (Math.random() * 3 | 0), pl: R(9, 17) * sc, ph: R(0, 9), leaf: R(.3, .6), tx: 0, ty: 0
  }));
  const flies = [];
  for (let i = 0; i < (calm ? 20 : 56); i++) {
    const a = i / (calm ? 20 : 56) * TAU, hx = 16 * Math.sin(a) ** 3, hy = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a));
    emit({ x, y, vx: hx * 14, vy: hy * 14, drag: 2.2, ttl: R(1, 1.4), size: R(3, 5), col: '255,170,210', tw: 10, ph: R(0, 9) });
  }
  SFX.cast(); SFX.bloom();
  return { dur, back: true,
    update(dt) {
      for (const f of flowers) {
        const u = this.t - f.d;
        if (u > 1.5 && !f.fly && flies.length < (calm ? 2 : 5) && Math.random() < .5) { f.fly = true; flies.push({ x: f.tx, y: f.ty, vx: R(-50, 50), vy: R(-80, -45), ph: R(0, 9), col: pick(PET), t0: this.t }); }
        if (u > 1.6 && this.t < dur - 1.2 && Math.random() < .05)
          emit({ kind: 'petal', x: f.tx, y: f.ty, vx: R(-30, 30), vy: R(-10, 30), g: 18, ttl: R(2, 3.5), size: f.pl * .42, end: f.pl * .42, vr: R(-3, 3), col: f.col, sway: 2, swayA: 60, ph: R(0, 9), w: .5 });
      }
      for (const b of flies) { b.x += (b.vx + Math.sin(this.t * 2 + b.ph) * 60) * dt; b.y += (b.vy + Math.cos(this.t * 3 + b.ph) * 40) * dt; }
    },
    draw() {
      const e = env(this.t, dur, .2, 1.2);
      ctx.lineCap = 'round';
      for (const f of flowers) {
        const u = this.t - f.d;
        if (u <= 0) continue;
        const g = ease(u / 1.1), sway = Math.sin(this.t * 1.6 + f.ph) * .05;
        const bx = f.x, by = H + 4, tx = f.x + (f.bend + sway) * f.h * g, ty = H - f.h * g, cx = f.x + f.bend * f.h * .2, cy = H - f.h * g * .55;
        f.tx = tx; f.ty = ty;
        ctx.globalAlpha = e; ctx.strokeStyle = '#3f7a4f'; ctx.lineWidth = 3 * clamp(H / 600, .7, 1.3);
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(cx, cy, tx, ty); ctx.stroke();
        if (g > f.leaf) {
          const lx = .25 * bx + .5 * cx + .25 * tx, ly = .25 * by + .5 * cy + .25 * ty, ls = f.pl * .8 * ease((g - f.leaf) / .3);
          ctx.fillStyle = '#4f9462'; ctx.save(); ctx.translate(lx, ly); ctx.rotate(f.bend > 0 ? -.6 : -2.5);
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(ls, -ls * .5, ls * 1.6, 0); ctx.quadraticCurveTo(ls, ls * .5, 0, 0); ctx.fill(); ctx.restore();
        }
        const bl = clamp((u - .9) / .7, 0, 1);
        if (bl <= 0) continue;
        const s = ease(bl) * (1 + .25 * Math.sin(bl * Math.PI));
        ctx.globalCompositeOperation = 'lighter'; blob(f.col, tx, ty, f.pl * 3.4 * s, .45 * e); ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = e; ctx.fillStyle = `rgb(${f.col})`;
        for (let i = 0; i < f.np; i++) {
          const a = i / f.np * TAU + f.ph + this.t * .2;
          ctx.save(); ctx.translate(tx, ty); ctx.rotate(a);
          ctx.beginPath(); ctx.ellipse(f.pl * s * .62, 0, f.pl * s * .62, f.pl * s * .34, 0, 0, TAU); ctx.fill(); ctx.restore();
        }
        ctx.fillStyle = '#ffd86b'; ctx.beginPath(); ctx.arc(tx, ty, Math.max(.5, f.pl * s * .28), 0, TAU); ctx.fill();
      }
      for (const b of flies) {
        const age = this.t - b.t0, flap = .2 + .8 * Math.abs(Math.sin(age * 15)), sz = 9 * clamp(H / 600, .8, 1.3);
        ctx.globalCompositeOperation = 'lighter'; blob(b.col, b.x, b.y, sz * 2.6, .5 * e); ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = e; ctx.fillStyle = `rgb(${b.col})`;
        for (const side of [-1, 1]) {
          ctx.save(); ctx.translate(b.x, b.y); ctx.scale(side * flap, 1);
          ctx.beginPath(); ctx.ellipse(sz * .8, -sz * .45, sz * .8, sz * .55, -.5, 0, TAU); ctx.fill();
          ctx.beginPath(); ctx.ellipse(sz * .6, sz * .45, sz * .5, sz * .38, .5, 0, TAU); ctx.fill();
          ctx.restore();
        }
        ctx.strokeStyle = '#2b2040'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(b.x, b.y - sz * .7); ctx.lineTo(b.x, b.y + sz * .7); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } };
}

function drawBook(col) {
  ctx.fillStyle = '#efe4c8'; ctx.fillRect(10, -20, 7, 40);
  ctx.strokeStyle = 'rgba(120,100,70,.5)'; ctx.lineWidth = .7; ctx.beginPath();
  for (let i = -16; i < 18; i += 4) { ctx.moveTo(11, i); ctx.lineTo(17, i); }
  ctx.stroke();
  ctx.fillStyle = `rgb(${col})`; ctx.beginPath(); ctx.roundRect(-17, -22, 29, 44, 3); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.fillRect(-17, -22, 6, 44);
  ctx.strokeStyle = '#e9c46a'; ctx.lineWidth = 1.2; ctx.beginPath();
  ctx.moveTo(-17, -14); ctx.lineTo(-11, -14); ctx.moveTo(-17, 14); ctx.lineTo(-11, 14); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, 6, 0, TAU); ctx.stroke(); starPath(0, 0, 3.6, 0); ctx.fillStyle = '#e9c46a'; ctx.fill();
}
function drawFeather() {
  ctx.fillStyle = 'rgba(246,240,255,.92)'; ctx.beginPath();
  ctx.moveTo(0, 20); ctx.quadraticCurveTo(-13, 0, -1, -28); ctx.quadraticCurveTo(11, -6, 0, 20); ctx.fill();
  ctx.strokeStyle = '#b9add6'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(0, 30); ctx.quadraticCurveTo(2, 0, -1, -28); ctx.stroke();
}
function fxLevitas(x, y) {
  const dur = 5.6, COVERS = ['122,30,45', '30,82,60', '40,52,112', '92,40,112', '122,82,30'];
  const n = W < 640 ? 6 : 10, items = [];
  for (let i = 0; i < n; i++) items.push({ book: i % 3 !== 2, x: (i + .5) / n * W + R(-20, 20), y1: R(.24, .64) * H, d: R(0, .7), ph: R(0, 9), rot: R(-.6, .6), s: R(.8, 1.25) * clamp(H / 600, .7, 1.4), col: pick(COVERS), cx: x, cy: H + 60 });
  SFX.cast(); SFX.float();
  for (let i = 0; i < (calm ? 16 : 40); i++) { const a = R(0, TAU), v = R(60, 220); emit({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, drag: 1.4, ttl: R(.8, 1.6), size: R(2, 4), col: '210,190,255', tw: 10, ph: R(0, 9) }); }
  return { dur,
    update() {
      if (Math.random() < .6) { const it = pick(items); emit({ x: it.cx + R(-14, 14), y: it.cy + R(-10, 20), vx: R(-20, 20), vy: R(-50, -20), ttl: R(.8, 1.5), size: R(2, 4), col: '210,190,255', tw: 10, ph: R(0, 9) }); }
    },
    draw() {
      const e = env(this.t, dur, .1, 1);
      for (const it of items) {
        const k = ease((this.t - it.d) / 1.6), lift = Math.max(0, this.t - (dur - 1.3)) * 140;
        const cx = it.x + Math.sin(this.t * .9 + it.ph) * 10, cy = H + 60 + (it.y1 - H - 60) * k + Math.sin(this.t * 1.7 + it.ph) * 8 - lift;
        it.cx = cx; it.cy = cy;
        ctx.globalCompositeOperation = 'lighter'; blob('190,160,255', cx, cy, 46 * it.s, .32 * e); ctx.globalCompositeOperation = 'source-over';
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(it.rot * (1 - k) + Math.sin(this.t * 1.1 + it.ph) * .15); ctx.scale(it.s, it.s); ctx.globalAlpha = e;
        it.book ? drawBook(it.col) : drawFeather();
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    } };
}

function fxStellae(x, y) {
  const dur = 5, COLS = ['255,227,122', '255,150,200', '150,240,210', '150,200,255', '210,170,255'];
  const rockets = Array.from({ length: W < 640 ? 4 : 7 }, (_, i) => { const x0 = R(.12, .88) * W; return { at: i * .3 + R(0, .15), x0, x1: x0 + R(-80, 80), y1: R(.12, .45) * H, col: pick(COLS), done: false, rx: x0, ry: H }; });
  SFX.cast();
  for (let i = 0; i < (calm ? 10 : 30); i++) { const a = R(0, TAU), v = R(80, 260); emit({ kind: 'star', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 2, ttl: R(.6, 1.1), size: R(3, 6), end: 1, col: '255,236,160', vr: R(-4, 4) }); }
  return { dur,
    update() {
      for (const r of rockets) {
        const u = (this.t - r.at) / .8;
        if (u < 0 || r.done) continue;
        if (u < 1) {
          const k = ease(u); r.rx = r.x0 + (r.x1 - r.x0) * k; r.ry = H + (r.y1 - H) * k;
          emit({ kind: 'spark', x: r.rx, y: r.ry, vx: R(-30, 30), vy: R(60, 160), g: 200, ttl: R(.3, .6), size: 1.8, end: .4, col: '255,220,160' });
        } else {
          r.done = true; SFX.pop();
          const n = calm ? 30 : 80, sp = clamp(H / 650, .7, 1.4);
          for (let i = 0; i < n; i++) {
            const a = i / n * TAU + R(-.05, .05), v = R(150, 320) * sp, st = i % 4 === 0;
            emit({ kind: st ? 'star' : 'glow', x: r.rx, y: r.ry, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 1.6, g: 70, ttl: R(1.4, 2.2), size: st ? R(5, 8) : R(2.5, 4.5), end: st ? 2 : 0, col: r.col, tw: R(8, 16), ph: R(0, 9), vr: R(-3, 3) });
          }
          emit({ x: r.rx, y: r.ry, ttl: .5, size: 90, end: 150, col: r.col, a: .7 });
        }
      }
      if (Math.random() < .03) emit({ kind: 'spark', x: R(.2, 1) * W, y: R(0, .3) * H, vx: -650, vy: 260, ttl: .7, size: 2, end: .5, col: '255,250,230' });
    },
    draw() {
      ctx.globalCompositeOperation = 'lighter';
      for (const r of rockets) if (!r.done && this.t >= r.at) blob('255,230,170', r.rx, r.ry, 12, 1);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    } };
}

function phoenixPath(S, t) {
  const p = new Path2D(), flap = Math.sin(t * 7);
  // body, head, beak, crest
  p.moveTo(-.45 * S, 0); p.quadraticCurveTo(0, -.22 * S, .42 * S, -.06 * S); p.quadraticCurveTo(0, .2 * S, -.45 * S, 0);
  p.moveTo(.56 * S, -.08 * S); p.arc(.47 * S, -.08 * S, .09 * S, 0, TAU);
  p.moveTo(.55 * S, -.1 * S); p.lineTo(.68 * S, -.03 * S); p.lineTo(.55 * S, -.02 * S);
  for (let i = 0; i < 3; i++) { p.moveTo(.44 * S, -.15 * S); p.quadraticCurveTo(.3 * S, -(.3 + i * .06) * S, (.15 - i * .07) * S, -(.24 + i * .1) * S); }
  // two wings of feathers, the far one smaller
  for (const [side, sc, lag] of [[1, 1, 0], [.7, .75, .6]]) {
    const base = -Math.PI / 2 - .25 + flap * .95 * side, sx = .05 * S, sy = -.05 * S;
    for (let f = 0; f < 6; f++) {
      const a = base - f * .17, l = S * (1.2 - f * .12) * sc, tx = sx + Math.cos(a) * l - f * .08 * S, ty = sy + Math.sin(a) * l * (1 - lag * .2);
      p.moveTo(sx, sy); p.quadraticCurveTo(sx + Math.cos(a + .35) * l * .55, sy + Math.sin(a + .35) * l * .55, tx, ty);
    }
  }
  // the tail streams behind
  for (let i = -2; i <= 2; i++) {
    const wv = Math.sin(t * 5 + i) * .18 * S;
    p.moveTo(-.4 * S, 0); p.quadraticCurveTo(-1.0 * S, i * .12 * S + wv, -(1.5 + Math.abs(i) * -.12) * S, i * .26 * S + wv * 1.6);
  }
  return p;
}
function fxSpiritus(x, y) {
  const dur = 5.6, S = Math.min(W, H) * .17;
  const P = [[-.15 * W, .8 * H], [.25 * W, .02 * H], [.72 * W, 1.02 * H], [1.18 * W, .16 * H]];
  const bez = (u, i) => (1 - u) ** 3 * P[0][i] + 3 * (1 - u) ** 2 * u * P[1][i] + 3 * (1 - u) * u * u * P[2][i] + u ** 3 * P[3][i];
  for (let i = 0; i < (calm ? 30 : 90); i++) {
    const a = i * .35, r = i * 1.7;
    emit({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, vx: Math.cos(a + 1.57) * 60, vy: Math.sin(a + 1.57) * 60, drag: 1, ttl: .8 + i * .012, size: R(2, 4), col: '216,236,255', tw: 12, ph: R(0, 9) });
  }
  SFX.cast(); SFX.phoenix();
  return { dur, u: 0, px: -999, py: 0, ang: 0,
    update() {
      const u = clamp((this.t - .5) / 4.2, 0, 1), s = smooth(u);
      this.u = u;
      const e = env(this.t, dur, .6, 1.2);
      world.tint = Math.max(world.tint, .13 * e); world.tintCol = '140,180,255';
      if (u > 0 && u < 1) {
        const nx = bez(s, 0), ny = bez(s, 1), s2 = smooth(u + .01);
        this.ang = Math.atan2(bez(s2, 1) - ny, bez(s2, 0) - nx); this.px = nx; this.py = ny;
        world.light = Math.max(world.light, .35 * e); world.lx = nx; world.ly = ny;
        for (let i = 0; i < (calm ? 2 : 7); i++)
          emit({ x: nx + R(-S * .5, S * .3), y: ny + R(-S * .4, S * .3), vx: R(-40, 40), vy: R(-20, 40), drag: .8, ttl: R(1, 2.2), size: R(1.5, 4), col: pick(['216,236,255', '180,210,255', '255,255,255']), tw: 10, ph: R(0, 9) });
      }
    },
    draw() {
      if (!(this.u > 0 && this.u < 1)) return;
      const a = env(this.t, dur, .9, 1.2);
      ctx.save(); ctx.translate(this.px, this.py); ctx.rotate(this.ang);
      ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      blob('180,210,255', 0, 0, S * 1.7, .45 * a);
      const path = phoenixPath(S, this.t);
      for (const [w, al] of [[11, .12], [3.6, .42], [1.5, .95]]) { ctx.globalAlpha = 1; ctx.strokeStyle = `rgba(222,238,255,${al * a})`; ctx.lineWidth = w; ctx.stroke(path); }
      blob('255,255,255', .47 * S, -.08 * S, S * .14, a);
      ctx.restore(); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    } };
}

// =====================================================================
// The wand
// =====================================================================
const wand = new Wand('vbt.wand.spellSpan', 60);
let linkOn = false, linkName = '', lastSample = -1e9;   // not 0: performance.now() starts near 0 in a fresh frame
const live = () => linkOn && performance.now() - lastSample < 900;
export const onHost = listen(wand, {
  onLink(on, name) {
    const was = linkOn; linkOn = on; linkName = name || '';
    if (on && !was) wand.recenter();
    refreshStatus();
  },
  onVis(on) { setRunning(on); }
});

const tip = { x: 0, y: 0, vis: false, hist: [], init: false };
let stroke = null;          // { raw: [[x, y] deg], disp: [[x, y] deg smoothed] }
const ghosts = [];          // finished strokes: they burn up in the spell's colour or crumble to ash
const pre = [];
const START = 70, END = 25;  // deg/s: a stroke starts above START and ends after 0.18 s below END
wand.listeners.push(w => {
  lastSample = performance.now();
  if (!linkOn) return;
  if (!canDraw()) { if (stroke) endStroke(false); pre.length = 0; return; }
  const p = [w.x, w.y], d = [w.fx, w.fy];
  if (!stroke) {   // the last 0.15 s before the swing gets fast belong to the stroke (time, not samples: 30 or 100 Hz)
    pre.push([p, d, w.t]); while (w.t - pre[0][2] > .15) pre.shift();
    if (w.speed > START) { stroke = { raw: pre.map(q => q[0]), disp: pre.map(q => q[1]), t0: pre[0][2], slowT: 0 }; pre.length = 0; wand.hold = true; }
    return;
  }
  stroke.raw.push(p); stroke.disp.push(d);
  if (w.speed < END) { if (!stroke.slowT) stroke.slowT = w.t; else if (w.t - stroke.slowT > .18) endStroke(true); }
  else stroke.slowT = 0;
  if (stroke && w.t - stroke.t0 > 7) endStroke(true);
});
function endStroke(commit) {
  wand.hold = false;
  const s = stroke; stroke = null;
  if (commit && s) onStroke(s);
}
// no wand: the mouse or a finger draws (press, draw, release)
function mouseAt(e) { const r = stage.getBoundingClientRect(); wand.feedMouse(e.clientX - r.left, e.clientY - r.top, W, H, e.timeStamp / 1000); }
cv.addEventListener('pointerdown', e => {
  audio();
  if (live() || !canDraw() || (e.pointerType === 'mouse' && e.button !== 0)) return;
  mouseAt(e); tip.vis = true;
  stroke = { raw: [[wand.x, wand.y]], disp: [[wand.x, wand.y]] };
  cv.setPointerCapture(e.pointerId);
});
cv.addEventListener('pointermove', e => {
  if (live()) return;
  mouseAt(e); tip.vis = true;
  if (stroke) { stroke.raw.push([wand.x, wand.y]); stroke.disp.push([wand.x, wand.y]); }
});
cv.addEventListener('pointerup', () => { if (!live() && stroke) endStroke(true); });
cv.addEventListener('pointercancel', () => { if (!live()) endStroke(false); });
cv.addEventListener('pointerleave', e => { if (!live() && !stroke && e.pointerType === 'mouse') tip.vis = false; });

const toPx = ([x, y]) => wand.toScreen(x, y, W, H);
function pathDeg(p) { let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L; }

// =====================================================================
// The game
// =====================================================================
const game = { mode: 'menu', phase: 'idle', takes: [], queue: [], idx: 0, score: 0, streak: 0, lives: 3, accs: [], best: null, tLeft: 0, limit: 15, wait: 0, aimStill: 0, after: null };
let target = null, guide = null;
const accOf = s => Math.round(clamp(s / .85, 0, 1) * 100);
const canDraw = () => game.mode === 'free' || (game.mode === 'trial' && game.phase === 'ask') || (game.mode === 'train' && !!target);

function onStroke(s) {
  if (pathDeg(s.raw) < 12) return;                    // a nudge, not a spell
  const ghost = { disp: s.disp, t0: T, ok: null, col: '243,201,105' };
  ghosts.push(ghost);
  const pts = s.disp.map(toPx);
  const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  if (game.mode === 'train') return teach(s, ghost, cx, cy);
  const res = recognize(s.raw), best = res[0];
  if (game.mode === 'trial') {
    const own = res.find(r => r.glyph === target.g);
    if (own.score >= CAST && own.score >= best.score - NEAR) cast(target, own.score, cx, cy, ghost);
    else fizzle(own, best, ghost);
  } else {
    const hint = target && res.find(r => r.glyph === target.g);
    if (hint && hint.score >= CAST && hint.score >= best.score - NEAR) cast(target, hint.score, cx, cy, ghost);
    else if (best.score >= CAST && best.score - res[1].score >= .03) cast(byGlyph[best.glyph], best.score, cx, cy, ghost);
    else fizzle(null, best, ghost);
  }
}
function cast(spell, score, x, y, ghost) {
  ghost.ok = true; ghost.col = spell.col;
  for (const p of ghost.disp.map(toPx).filter((_, i) => i % 3 === 0)) emit({ x: p[0], y: p[1], vx: R(-40, 40), vy: R(-60, 10), drag: 1, ttl: R(.6, 1.2), size: R(3, 6), col: spell.col, tw: 10, ph: R(0, 9) });
  play(spell.fx(x, y));
  const acc = accOf(score);
  const word = acc >= 92 ? 'Безупречно!' : acc >= 80 ? 'Отлично!' : acc >= 65 ? 'Браво!' : 'Получи се!';
  if (game.mode === 'trial') {
    game.streak++;
    const pts = Math.round((acc * 10 + game.tLeft / game.limit * 300) * (1 + .2 * Math.min(game.streak - 1, 5)));
    game.score += pts; game.accs.push(acc);
    if (!game.best || acc > game.best.acc) game.best = { name: spell.name, acc };
    verdict(word, `Точност ${acc}%, +${pts.toLocaleString('bg-BG')}`, true);
    hud(true);
    game.phase = 'cast'; game.wait = 3.1; game.after = nextSpell;
    $('spell').classList.add('out');
  } else {
    verdict(word, `Точност ${acc}%`, true);
    showTitle(spell);
    const b = root.querySelector(`.rune[data-g="${spell.g}"]`);
    if (b) { b.classList.remove('lit'); void b.offsetWidth; b.classList.add('lit'); }
  }
}
function fizzle(own, best, ghost) {
  ghost.ok = false; ghost.col = '150,140,170';
  for (const p of ghost.disp.map(toPx).filter((_, i) => i % 2 === 0)) emit({ x: p[0], y: p[1], vx: R(-15, 15), vy: R(-10, 20), g: 140, ttl: R(.6, 1.2), size: R(2, 3.5), col: '150,140,175', a: .7 });
  SFX.fizzle();
  const looks = best && best.score >= .38 && (!own || best.glyph !== own.glyph) ? `Прилича на ${byGlyph[best.glyph].name}.` : 'Задръж за миг, после рисувай с едно плавно движение.';
  verdict('Магията угасна', own ? `Точност ${accOf(own.score)}%. ${looks}` : looks, false);
}
// ---- "Научи пръчката": 3 strokes of a glyph in your own hand become extra templates (wand.js learn) ----
const TAKES = 3;
function teach(s, ghost, x, y) {
  const g = target.g, book = recognize(s.raw, null, false), own = book.find(r => r.glyph === g), best = book[0];
  // ponytail: the book's shape is the sanity check; a stroke far from it (or clearly another glyph) is not learnt
  if (own.score < .2 || (best.glyph !== g && best.score >= CAST && best.score - own.score > .25)) {
    ghost.ok = false; ghost.col = '150,140,170'; SFX.fizzle();
    return verdict('Не го запомних', best.glyph !== g && best.score >= CAST ? `Това е по-скоро ${byGlyph[best.glyph].name}. Следвай златния знак.` : `Не прилича на ${target.name}. Следвай златния знак.`, false);
  }
  ghost.ok = true; ghost.col = target.col;
  game.takes.push(s.raw);
  if (game.takes.length < TAKES) {
    SFX.aim();
    for (let i = 0; i < 18; i++) { const a = i / 18 * TAU; emit({ x, y, vx: Math.cos(a) * 120, vy: Math.sin(a) * 120, drag: 2.4, ttl: .7, size: 3, col: target.col }); }
    verdict(`${game.takes.length} от ${TAKES}`, 'Още веднъж, по същия начин.', true);
    $('gist').textContent = trainGist();
    return;
  }
  learn(g, game.takes);
  game.takes = [];
  play(target.fx(x, y));
  verdict('Запомних!', `${target.name} вече познава твоя почерк.`, true);
  markRunes();
  const done = target;
  setTimeout(() => { if (game.mode === 'train' && target === done) trainOn(SPELLS.find(sp => !mine()[sp.g]) || null); }, 2600);
}
const trainGist = () => `Изрисувай го ${TAKES} пъти по своему: ${game.takes.length} от ${TAKES}.`;
function trainOn(spell) {
  game.takes = [];
  setGuide(spell);
  for (const r of root.querySelectorAll('.rune')) r.setAttribute('aria-pressed', String(!!spell && r.dataset.g === spell.g));
  showTitle(spell ? { name: spell.name, gist: trainGist() } : { name: 'Готово', gist: 'Пръчката познава всичките десет знака. Избери руна, за да научиш някой отново.' });
}
function markRunes() {
  const m = mine();
  for (const r of root.querySelectorAll('.rune')) r.toggleAttribute('data-mine', !!m[r.dataset.g]);
  const n = Object.keys(m).length;
  $('mMine').hidden = !n;
  $('mMineTxt').textContent = `Пръчката знае твоя почерк за ${n} от ${SPELLS.length} знака.`;
}
function verdict(title, sub, ok) {
  const v = $('verdict');
  $('vTitle').textContent = title; $('vSub').textContent = sub;
  v.classList.toggle('miss', !ok); v.classList.remove('on'); void v.offsetWidth; v.classList.add('on');
}
function showTitle(spell) {
  const el = $('spell');
  $('inc').textContent = spell ? spell.name : ''; $('gist').textContent = spell ? spell.gist : '';
  el.classList.remove('enter', 'out'); void el.offsetWidth; if (spell) el.classList.add('enter');
}
function setGuide(spell) { target = spell; guide = spell ? { g: spell.g, born: T, key: '', pts: [] } : null; }

const FEATHER = '<svg viewBox="0 0 16 22"><path d="M8 21V3"/><path d="M8 4C3 7 2 12 4 17h4M8 4c5 3 6 8 4 13H8"/></svg>';
function hud(bump) {
  $('tally').hidden = game.mode !== 'trial';
  $('score').textContent = game.score.toLocaleString('bg-BG');
  if (bump) { const s = $('score'); s.classList.remove('bump'); void s.offsetWidth; s.classList.add('bump'); }
  $('combo').textContent = game.streak > 1 ? `×${(1 + .2 * Math.min(game.streak - 1, 5)).toFixed(1)}` : '';
  $('lives').innerHTML = Array.from({ length: 3 }, (_, i) => FEATHER.replace('<svg', `<svg class="${i < game.lives ? '' : 'lost'}"`)).join('');
  $('lives').setAttribute('aria-label', `Пера: ${game.lives} от 3`);
}

function menu(section) {
  game.mode = stage.dataset.mode = section === 'mAim' ? 'aim' : 'menu';
  $('menu').hidden = false; $('menu').classList.toggle('aim', section === 'mAim');
  for (const id of ['mStart', 'mAim', 'mEnd']) $(id).hidden = id !== section;
  $('book').hidden = true; $('bMenu').hidden = true; $('tally').hidden = true;
  setGuide(null); showTitle(null);
  refreshStatus();
}
function begin(mode) {
  audio();
  game.next = mode;
  if (live()) { menu('mAim'); game.aimStill = 0; }
  else start(mode);
}
function start(mode) {
  $('menu').hidden = true; $('bMenu').hidden = false;
  if (mode === 'trial') {
    const rest = SPELLS.filter(s => s.g !== 'spiral').sort(() => Math.random() - .5).slice(0, 7);
    Object.assign(game, { mode: 'trial', queue: [...rest, byGlyph.spiral], idx: -1, score: 0, streak: 0, lives: 3, accs: [], best: null });
    stage.dataset.mode = 'trial';
    $('book').hidden = true;
    nextSpell();
  } else if (mode === 'train') {
    Object.assign(game, { mode: 'train', phase: 'train' });
    stage.dataset.mode = 'train';
    $('book').hidden = false;
    trainOn(SPELLS.find(sp => !mine()[sp.g]) || SPELLS[0]);
  } else {
    Object.assign(game, { mode: 'free', phase: 'free' });
    stage.dataset.mode = 'free';
    $('book').hidden = false;
    setGuide(null);
    showTitle({ name: 'Свободна магия', gist: 'Изрисувай който и да е знак от книгата долу.' });
    $('inc').textContent = '';
    for (const b of root.querySelectorAll('.rune')) b.setAttribute('aria-pressed', 'false');
  }
  hud();
}
function nextSpell() {
  game.idx++;
  if (game.lives <= 0 || game.idx >= game.queue.length) return endTrial();
  const s = game.queue[game.idx];
  setGuide(s); showTitle(s);
  game.tLeft = game.limit; game.phase = 'ask';
}
function timeout() {
  game.lives--; game.streak = 0;
  verdict('Свещта догоря', game.lives > 0 ? 'Губиш едно перо.' : 'Перата свършиха.', false);
  SFX.fizzle(); hud();
  game.phase = 'cast'; game.wait = 1.8; game.after = nextSpell;
  $('spell').classList.add('out'); guide = null;
}
function endTrial() {
  const n = game.accs.length, avg = n ? Math.round(game.accs.reduce((a, b) => a + b, 0) / n) : 0, lost = 3 - game.lives;
  const rank = n === game.queue.length && avg >= 90 && !lost ? 'Архимаг' : avg >= 80 && lost <= 1 ? 'Магистър на заклинанията' : n >= 5 && avg >= 65 ? 'Заклинател' : 'Чирак';
  const stars = clamp(Math.round(avg / 20) - lost, n ? 1 : 0, 5);
  const rec = +(localStorage.getItem('vbt.spells.best') || 0);
  if (game.score > rec) localStorage.setItem('vbt.spells.best', game.score);
  menu('mEnd');
  $('eRank').textContent = rank;
  $('eStars').innerHTML = Array.from({ length: 5 }, (_, i) => `<svg viewBox="0 0 24 24" class="${i < stars ? 'on' : ''}" style="animation-delay:${.3 + i * .15}s"><path d="M12 2.5l2.9 6.2 6.6.7-5 4.5 1.4 6.6L12 17.2l-5.9 3.3 1.4-6.6-5-4.5 6.6-.7z"/></svg>`).join('');
  $('ePts').textContent = game.score.toLocaleString('bg-BG');
  $('eAcc').textContent = n ? avg + '%' : '—';
  $('eBest').textContent = game.best ? `${game.best.name.split(' ')[0]} ${game.best.acc}%` : '—';
  $('eRec').textContent = game.score > rec ? 'Нов рекорд!' : rec ? `Рекорд: ${rec.toLocaleString('bg-BG')}` : '';
  if (stars) { SFX.cast(); for (let i = 0; i < 60; i++) emit({ kind: 'star', x: W / 2, y: H * .35, vx: R(-300, 300), vy: R(-300, 100), g: 160, drag: .8, ttl: R(1.4, 2.4), size: R(3, 7), end: 1, col: pick(['255,227,122', '255,236,180']), vr: R(-4, 4) }); }
}

function stepGame(dt) {
  if (game.mode === 'trial') {
    if (game.phase === 'ask') {
      game.tLeft -= dt;
      if (game.tLeft < 4 && Math.floor(game.tLeft + dt) !== Math.floor(game.tLeft)) SFX.tick();
      if (game.tLeft <= 0) timeout();
    } else if (game.phase === 'cast') {
      game.wait -= dt;
      if (game.wait <= 0) { game.phase = 'idle'; game.after?.(); }
    }
  }
  if (game.mode === 'aim') {
    if (!live()) { start(game.next); return; }
    game.aimStill = wand.speed < 15 ? game.aimStill + dt : Math.max(0, game.aimStill - dt * 2);
    if (game.aimStill > .9) {
      wand.recenter(); SFX.aim();
      for (let i = 0; i < 40; i++) { const a = i / 40 * TAU; emit({ x: W / 2, y: H / 2, vx: Math.cos(a) * 260, vy: Math.sin(a) * 260, drag: 2.4, ttl: .9, size: 4, col: '255,231,168' }); }
      start(game.next);
    }
  }
}

// =====================================================================
// Drawing the guide, the ink, the wand tip, the timer candle
// =====================================================================
function densify(src, n) {
  const L = [0];
  for (let i = 1; i < src.length; i++) L.push(L[i - 1] + Math.hypot(src[i][0] - src[i - 1][0], src[i][1] - src[i - 1][1]));
  const tot = L[L.length - 1], out = [];
  let j = 1;
  for (let k = 0; k < n; k++) {
    const d = tot * k / (n - 1);
    while (j < src.length - 1 && L[j] < d) j++;
    const t = (d - L[j - 1]) / ((L[j] - L[j - 1]) || 1);
    out.push([src[j - 1][0] + t * (src[j][0] - src[j - 1][0]), src[j - 1][1] + t * (src[j][1] - src[j - 1][1])]);
  }
  return out;
}
function guidePts() {
  const key = W + 'x' + H;
  if (guide.key !== key) {
    const g = GLYPHS[guide.g];
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of g) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const S = Math.min(H * .38, W * .34), k = S / Math.max(x1 - x0, y1 - y0), cx = W / 2, cy = H * (W < H ? .55 : .6);
    guide.pts = densify(g.map(([x, y]) => [cx + (x - (x0 + x1) / 2) * k, cy + (y - (y0 + y1) / 2) * k]), 160);
    guide.key = key;
  }
  return guide.pts;
}
function drawGuide() {
  if (!guide) return;
  const pts = guidePts(), age = T - guide.born, rev = ease(age / 1.2), n = Math.max(2, Math.floor(pts.length * rev));
  const fade = stroke ? .35 : 1;
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.globalAlpha = 1; ctx.strokeStyle = `rgba(243,201,105,${.16 * fade})`; ctx.lineWidth = 2;
  ctx.beginPath(); for (let i = 0; i < n; i++) i ? ctx.lineTo(pts[i][0], pts[i][1]) : ctx.moveTo(pts[i][0], pts[i][1]); ctx.stroke();
  for (let i = 0; i < n; i += 4) blob('243,201,105', pts[i][0], pts[i][1], 5.5, .5 * fade);
  if (rev < 1) blob('255,244,214', pts[n - 1][0], pts[n - 1][1], 18, 1);
  else {
    const u = ((age - 1.2) / 2.6) % 1, head = Math.floor(u * (pts.length - 1));
    for (let i = 0; i < 22; i++) { const j = head - i; if (j < 0) break; blob('255,236,190', pts[j][0], pts[j][1], 12 - i * .45, (1 - i / 22) * .8 * fade); }
  }
  // where to start, and which way
  const [sx, sy] = pts[0], pulse = .5 + .5 * Math.sin(age * 4);
  ctx.globalAlpha = 1; ctx.strokeStyle = `rgba(255,231,168,${(.35 + .45 * pulse) * fade})`; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(sx, sy, 10 + pulse * 6, 0, TAU); ctx.stroke();
  blob('255,231,168', sx, sy, 10, .9 * fade);
  if (rev >= 1) for (const f of [.22, .5, .78]) {
    const i = Math.floor(f * (pts.length - 3)), [ax, ay] = pts[i], [bx, by] = pts[i + 3], a = Math.atan2(by - ay, bx - ax);
    ctx.strokeStyle = `rgba(255,231,168,${.6 * fade})`; ctx.lineWidth = 2.2; ctx.beginPath();
    ctx.moveTo(ax + Math.cos(a + 2.5) * 9, ay + Math.sin(a + 2.5) * 9); ctx.lineTo(ax, ay); ctx.lineTo(ax + Math.cos(a - 2.5) * 9, ay + Math.sin(a - 2.5) * 9); ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}
function inkLine(pts, col, a) {
  if (pts.length < 2 || a <= 0) return;
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.globalAlpha = 1;
  for (const [w, al, c] of [[18, .1, col], [7, .32, col], [2.4, .95, '255,250,235']]) {
    ctx.strokeStyle = `rgba(${c},${al * a})`; ctx.lineWidth = w; ctx.beginPath();
    pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
}
function drawInk() {
  for (let i = ghosts.length - 1; i >= 0; i--) {
    const g = ghosts[i], age = T - g.t0, life = g.ok === false ? .6 : .9;
    if (age > life) { ghosts.splice(i, 1); continue; }
    inkLine(g.disp.map(toPx), g.col, (1 - age / life) * (g.ok ? 1.4 : .8));
  }
  if (stroke) {
    const pts = stroke.disp.map(toPx);
    inkLine(pts, '243,201,105', 1);
    const [x, y] = pts[pts.length - 1];
    if (Math.random() < .7) emit({ x, y, vx: R(-50, 50), vy: R(-50, 30), g: 60, ttl: R(.4, .8), size: R(2, 3.5), col: '255,226,160', tw: 14, ph: R(0, 9) });
  }
}
function stepTip(dt) {
  const on = live();
  if (on) tip.vis = game.mode !== 'menu';
  if (!tip.vis) { tip.hist.length = 0; return; }
  const [tx, ty] = wand.toScreen(wand.fx, wand.fy, W, H);
  if (!tip.init) { tip.x = tx; tip.y = ty; tip.init = true; }
  const k = on ? 1 - Math.exp(-dt / .03) : 1, ox = tip.x, oy = tip.y;
  tip.x += (tx - tip.x) * k; tip.y += (ty - tip.y) * k;
  tip.hist.push([tip.x, tip.y, T]);
  while (tip.hist.length && T - tip.hist[0][2] > .3) tip.hist.shift();
  const sp = Math.hypot(tip.x - ox, tip.y - oy) / Math.max(dt, 1e-3);
  for (let i = 0; i < Math.min(calm ? 1 : 4, sp / 260); i++)
    emit({ x: tip.x, y: tip.y, vx: R(-60, 60), vy: R(-60, 40), g: 50, ttl: R(.4, .9), size: R(1.5, 3.2), col: pick(['255,226,160', '255,245,220', '255,200,120']), tw: 16, ph: R(0, 9) });
}
function drawTip() {
  if (!tip.vis) return;
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  const h = tip.hist;
  for (let i = 1; i < h.length; i++) {
    const k = i / h.length;
    ctx.globalAlpha = 1; ctx.strokeStyle = `rgba(255,226,160,${k * .45})`; ctx.lineWidth = 1 + k * 4;
    ctx.beginPath(); ctx.moveTo(h[i - 1][0], h[i - 1][1]); ctx.lineTo(h[i][0], h[i][1]); ctx.stroke();
  }
  const p = 1 + .15 * Math.sin(T * 9);
  blob('255,210,120', tip.x, tip.y, 26 * p, .8); blob('255,252,240', tip.x, tip.y, 8, 1);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}
function drawTimer() {
  if (game.mode !== 'trial' || game.phase !== 'ask') return;
  const f = clamp(game.tLeft / game.limit, 0, 1), urgent = game.tLeft < 4;
  const s = clamp(H / 560, .7, 1.4), x = W - 44 * s, base = H * .86, h = (14 + 150 * f) * s, w = 16 * s, y = base - h;
  const g = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
  g.addColorStop(0, '#cdb991'); g.addColorStop(.45, '#f7eed6'); g.addColorStop(1, '#9d8a63');
  ctx.fillStyle = '#e8dcbc'; ctx.beginPath(); ctx.ellipse(x, base, w * 1.3, w * .32, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = g; ctx.fillRect(x - w / 2, y, w, h);
  ctx.fillStyle = '#fbf3df'; ctx.beginPath(); ctx.ellipse(x, y, w / 2, w * .16, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#efe3c2'; ctx.beginPath(); ctx.ellipse(x - w * .3, y + Math.min(h * .4, 30 * s), w * .12, Math.min(h * .25, 14 * s), 0, 0, TAU); ctx.fill();
  const fl = 1 + (urgent ? .3 : .12) * Math.sin(T * (urgent ? 24 : 12)) + .08 * Math.sin(T * 7.3), fh = 20 * s * fl;
  ctx.save(); ctx.translate(x, y - 2); ctx.rotate(Math.sin(T * 2.3) * .06);
  const fg = ctx.createRadialGradient(0, -fh * .3, 0, 0, -fh * .35, fh * .8);
  fg.addColorStop(0, '#fffbe8'); fg.addColorStop(.35, urgent ? '#ffb070' : '#ffd77a'); fg.addColorStop(.75, urgent ? 'rgba(240,70,40,.85)' : 'rgba(255,140,40,.85)'); fg.addColorStop(1, 'rgba(255,90,20,0)');
  ctx.fillStyle = fg; ctx.beginPath(); ctx.moveTo(0, -fh); ctx.quadraticCurveTo(6 * s, -fh * .3, 0, 0); ctx.quadraticCurveTo(-6 * s, -fh * .3, 0, -fh); ctx.fill();
  ctx.restore();
  ctx.globalCompositeOperation = 'lighter'; blob(urgent ? '255,110,60' : '255,190,90', x, y - fh * .4, 60 * s * fl, .6);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}
function drawAim() {
  if (game.mode !== 'aim') return;
  const k = clamp(game.aimStill / .9, 0, 1), x = W / 2, y = H / 2, r = 26 + 4 * Math.sin(T * 3);
  ctx.globalCompositeOperation = 'lighter';
  blob('255,231,168', x, y, 70, .6); ctx.globalAlpha = 1; ctx.fillStyle = '#fff4d0'; starPath(x, y, 14, T * .6); ctx.fill();
  ctx.strokeStyle = 'rgba(255,231,168,.25)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,231,168,.95)'; ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + k * TAU); ctx.stroke();
  ctx.globalCompositeOperation = 'source-over';
}

// =====================================================================
// Loop, sizing, visibility
// =====================================================================
function resize() {
  const r = stage.getBoundingClientRect();
  if (!r.width) return;
  DPR = Math.min(2, devicePixelRatio || 1); W = r.width; H = r.height;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  wand.aspect = H / W;
  paintBackground(); placeHall();
}
new ResizeObserver(resize).observe(stage);

let running = true, last = performance.now();
function frame(now) {
  if (!running) return;
  const dt = Math.min(.05, (now - last) / 1000); last = now; T += dt;
  world.light = world.wind = world.tint = 0;
  for (const f of fxs) { f.t += dt; f.update(dt); }
  for (let i = fxs.length - 1; i >= 0; i--) if (fxs[i].t > fxs[i].dur) fxs.splice(i, 1);
  stepParts(dt); stepGame(dt); stepTip(dt);
  world.shake *= Math.exp(-dt * 7); world.flash *= Math.exp(-dt * 9);

  ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.save();
  if (world.shake > .3) ctx.translate(R(-1, 1) * world.shake, R(-1, 1) * world.shake);
  if (bg) ctx.drawImage(bg, 0, 0, W, H);
  drawAmbient(dt); drawWorldLight();
  for (const f of fxs) if (f.back) f.draw();
  drawParts();
  for (const f of fxs) if (!f.back) f.draw();
  ctx.restore();
  drawGuide(); drawInk(); drawTimer(); drawAim(); drawTip();
  if (world.flash > .01) { ctx.fillStyle = `rgba(235,225,255,${world.flash})`; ctx.fillRect(0, 0, W, H); }
  requestAnimationFrame(frame);
}
function setRunning(on) {
  if (on === running) return;
  running = on;
  if (on) { last = performance.now(); requestAnimationFrame(frame); }
  else if (stroke) endStroke(false);
}
requestAnimationFrame(frame);

// =====================================================================
// Controls
// =====================================================================
function refreshStatus() {
  const on = live();
  $('status').classList.toggle('live', on);
  $('statusTxt').textContent = on ? `Пръчка: ${linkName.replace(/^BLE: /, '')}, ${wand.hz} Hz` : 'Без пръчка: рисувай с мишката или с пръст';
  $('mHint').textContent = on ? 'Пръчката е готова. Задръж за миг, после рисувай с едно плавно движение.'
    : 'Свържи устройството горе (Bluetooth или USB) или рисувай с мишката: натисни, изрисувай, пусни.';
}
setInterval(refreshStatus, 700);

$('bTrial').onclick = () => begin('trial');
$('bAgain').onclick = () => begin('trial');
$('bFree').onclick = $('bFree2').onclick = () => begin('free');
$('bTrain').onclick = () => begin('train');
$('bForget').onclick = () => { learn(); markRunes(); };
$('bSkip').onclick = () => start(game.next);
$('bMenu').onclick = () => menu('mStart');
$('bCenter').onclick = () => {
  wand.recenter(); SFX.aim();
  for (let i = 0; i < 24; i++) { const a = i / 24 * TAU; emit({ x: W / 2, y: H / 2, vx: Math.cos(a) * 200, vy: Math.sin(a) * 200, drag: 2.4, ttl: .8, size: 3.5, col: '255,231,168' }); }
};
function setSound(on) {
  snd.on = on; localStorage.setItem('vbt.spells.sound', on ? '1' : '0');
  $('bSound').setAttribute('aria-pressed', String(on));
  $('bSound').querySelector('.w').style.display = on ? '' : 'none';
  if (!on && snd.ctx) snd.ctx.suspend(); else audio();
}
$('bSound').onclick = () => setSound(!snd.on);
setSound(snd.on);
$('bFull').onclick = () => document.fullscreenElement ? document.exitFullscreen() : stage.requestFullscreen?.();
$('bTune').onclick = () => { const t = $('tune'); t.hidden = !t.hidden; $('bTune').setAttribute('aria-expanded', String(!t.hidden)); };
$('iSpan').value = wand.span; $('oSpan').textContent = wand.span + '°';
$('iSpan').oninput = e => { wand.span = +e.target.value; $('oSpan').textContent = wand.span + '°'; wand.save(); };
$('iFlipX').checked = wand.flipX; $('iFlipY').checked = wand.flipY;
$('iFlipX').onchange = e => { wand.flipX = e.target.checked; wand.save(); };
$('iFlipY').onchange = e => { wand.flipY = e.target.checked; wand.save(); };
addEventListener('keydown', e => {
  if (!running || e.composedPath()[0].closest?.('input, textarea')) return;   // the page is shared: only while #spells is shown
  if (e.key === 'Escape' && game.mode !== 'menu') menu('mStart');
  else if (e.key === 'c' || e.key === 'C') $('bCenter').click();
  else if (e.key === 'm' || e.key === 'M') setSound(!snd.on);
});

// the spellbook strip: tap a rune to see how it is drawn
$('book').innerHTML = SPELLS.map(s => `<button class="rune" data-g="${s.g}" aria-pressed="false" title="${s.gist}"><svg viewBox="0 0 100 100" aria-hidden="true"><path d="${glyphPath(s.g, 100, 14)}"/></svg>${s.name.split(' ')[0]}</button>`).join('');
$('book').addEventListener('click', e => {
  const b = e.target.closest('.rune'); if (!b) return;
  if (game.mode === 'train') return trainOn(byGlyph[b.dataset.g]);
  const on = b.getAttribute('aria-pressed') !== 'true';
  for (const r of root.querySelectorAll('.rune')) r.setAttribute('aria-pressed', 'false');
  b.setAttribute('aria-pressed', String(on));
  const s = on ? byGlyph[b.dataset.g] : null;
  setGuide(s);
  showTitle(s || { name: '', gist: 'Изрисувай който и да е знак от книгата долу.' });
});

markRunes();
menu('mStart');
