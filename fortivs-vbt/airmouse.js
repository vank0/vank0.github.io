// Въздушна мишка: lives in a shadow root on index.html#mouse, which owns the link and calls onHost.
import { Wand, AirGestures, listen, clamp } from './wand.js';
const root = document.getElementById('mouseHost').shadowRoot;
const $ = id => root.getElementById(id);

// ---------- icons (24 px, the dashboard's stroke style) ----------
const IC = {
  right: '<path d="M4 12h15M14 7l5 5-5 5"/><path d="M3 7h3M3 17h3" opacity=".5"/>',
  left: '<path d="M20 12H5M10 7l-5 5 5 5"/><path d="M18 7h3M18 17h3" opacity=".5"/>',
  up: '<path d="M12 20V5M7 10l5-5 5 5"/><path d="M7 21v-3M17 21v-3" opacity=".5"/>',
  down: '<path d="M12 4v15M7 14l5 5 5-5"/><path d="M7 3v3M17 3v3" opacity=".5"/>',
  cw: '<path d="M19.5 12A7.5 7.5 0 1 1 12 4.5"/><path d="M12 1.5l3 3-3 3"/>',
  ccw: '<path d="M4.5 12A7.5 7.5 0 1 0 12 4.5"/><path d="M12 1.5l-3 3 3 3"/>',
  twist: '<rect x="8" y="3" width="8" height="18" rx="3"/><path d="M3 9a10 10 0 0 0 0 6M21 9a10 10 0 0 1 0 6"/><path d="M1.5 13.5L3 15l1.8-1.2M22.5 10.5L21 9l-1.8 1.2"/>',
  push: '<rect x="3" y="9" width="9" height="6" rx="2"/><path d="M14 12h5M17 9.5l2.5 2.5-2.5 2.5M22 5v14"/>',
  tap: '<path d="M10 13V5.5a1.5 1.5 0 0 1 3 0V12l4 .8a2 2 0 0 1 1.6 2.2l-.6 4.5A2 2 0 0 1 16 21h-4.5a2 2 0 0 1-1.6-.8L6.5 15.6a1.5 1.5 0 0 1 2.2-2z"/><path d="M6 6a5 5 0 0 1 10 0" opacity=".5"/>',
  dwell: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
  play: '<path d="M8 5l11 7-11 7z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  vol: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  zoom: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21M8 10.5h5M10.5 8v5"/>',
  click: '<path d="M5 3l14 7-6 2-2 6z"/>',
  center: '<circle cx="12" cy="12" r="7"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  laser: '<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  wand: '<path d="M4 20L15 9"/><path d="M17 3v3M15.5 4.5h3M20 8v2M19 9h2M12 4v1.5"/>',
  slides: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4M8 20h8"/>',
  bloom: '<path d="M12 21v-7"/><path d="M12 14c-4 0-6-3-6-6 3 0 6 2 6 6zM12 14c4 0 6-3 6-6-3 0-6 2-6 6z"/><circle cx="12" cy="6" r="2.5"/>'
};
const svg = (k, cls = '') => `<svg viewBox="0 0 24 24"${cls}>${IC[k]}</svg>`;

// ---------- the pretend apps ----------
const SLIDES = [
  ['wand', 'Fortivs-VBT-1', 'Лазер, IMU и Bluetooth в кутийка колкото кибритена.'],
  ['laser', 'Лазерът', 'VL53L1X мери разстоянието до 50 пъти в секунда. Тук мери до екрана.'],
  ['twist', 'Кватернионът', 'IMU-то казва накъде гледа лазерът. От посоката става курсор.'],
  ['right', 'Жестовете', 'Флик, кръг, завъртане на китката и бутане към екрана.'],
  ['bloom', 'Благодаря!', 'Насочи, почукай и смени слайда с флик надясно.']
];
const TRACKS = [
  ['Последно повторение', 'Щанга и нощ', 204, 205],
  ['Скорост-сила', 'Петте диска', 181, 265],
  ['Темпо 3-1-X', 'Метроном', 236, 145],
  ['Ексцентрично', 'Бавно надолу', 197, 330],
  ['Загуба 20%', 'Спри навреме', 222, 20]
];
const S = { slide: 0, zoom: 1, track: 0, playing: false, pos: 0, vol: 60, muted: false, focus: 'slides' };

$('slides').innerHTML = SLIDES.map(([ic, h, p]) => `<div class="slide">${svg(ic)}<h4>${h}</h4><p>${p}</p></div>`).join('');
$('thumbs').innerHTML = SLIDES.map((_, i) => `<button data-slide="${i}" aria-label="Слайд ${i + 1}">${i + 1}</button>`).join('');
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function renderSlides() {
  $('slides').style.transform = `translateX(${-S.slide * 100}%)`;
  $('slideNo').textContent = `${S.slide + 1} / ${SLIDES.length}`;
  for (const b of $('thumbs').children) b.setAttribute('aria-current', String(+b.dataset.slide === S.slide));
  [...$('slides').children].forEach((el, i) => { el.style.transform = i === S.slide && S.zoom > 1.01 ? `scale(${S.zoom})` : ''; });
}
function renderPlayer() {
  const [t, a, dur, hue] = TRACKS[S.track];
  $('songT').textContent = t; $('songA').textContent = a; $('tDur').textContent = fmt(dur);
  $('trackNo').textContent = `${S.track + 1} / ${TRACKS.length}`;
  $('disc').style.setProperty('--disc', `conic-gradient(from ${hue}deg, oklch(.62 .16 ${hue}), oklch(.45 .12 ${hue + 40}), oklch(.7 .13 ${hue + 90}), oklch(.62 .16 ${hue}))`);
  $('wMusic').classList.toggle('playing', S.playing);
  $('playIcon').innerHTML = S.playing ? '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/>' : '<path d="M8 5l12 7-12 7z"/>';
  $('kPlay').setAttribute('aria-label', S.playing ? 'Пауза' : 'Пусни');
  renderTime();
}
function renderTime() {
  const dur = TRACKS[S.track][2];
  $('progI').style.width = (S.pos / dur * 100).toFixed(2) + '%'; $('tPos').textContent = fmt(S.pos);
}
function renderVol() {
  $('dVol').innerHTML = svg(S.muted ? 'mute' : 'vol') + (S.muted ? 'без звук' : Math.round(S.vol) + '%');
}
setInterval(() => {
  if (S.playing) { S.pos += .25; if (S.pos >= TRACKS[S.track][2]) setTrack(S.track + 1); renderTime(); }
  $('clock').textContent = new Date().toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' });
}, 250);

// ---------- what each gesture does ----------
let osdTimer;
function osd(icon, txt, level) {
  $('osdIcon').innerHTML = IC[icon]; $('osdTxt').textContent = txt;
  const segs = $('segs');
  segs.hidden = level == null;
  if (level != null) segs.innerHTML = Array.from({ length: 16 }, (_, i) => `<i class="${i < Math.round(level / 100 * 16) ? 'on' : ''}"></i>`).join('');
  $('osd').classList.add('on');
  clearTimeout(osdTimer); osdTimer = setTimeout(() => $('osd').classList.remove('on'), 1100);
}
const GESTS = [
  ['right', 'Флик надясно', 'Следващ слайд или песен'],
  ['left', 'Флик наляво', 'Предишен слайд или песен'],
  ['up', 'Флик нагоре', 'Пусни или спри музиката'],
  ['down', 'Флик надолу', 'Без звук и обратно'],
  ['cw', 'Кръг по часовника', 'По-силно, докато въртиш'],
  ['ccw', 'Кръг обратно', 'По-тихо, докато въртиш'],
  ['twist', 'Завърти китката', 'Лупа над слайда'],
  ['push', 'Бутни към екрана', 'Клик: лазерът вижда приближаването'],
  ['tap', 'Почукай по кутията', 'Клик; две почуквания центрират'],
  ['dwell', 'Задръж върху бутон', 'Клик след секунда']
];
$('gests').innerHTML = GESTS.map(([k, b, s]) => `<li data-g="${k}">${svg(k)}<div><b>${b}</b><span>${s}</span></div></li>`).join('');
function lightUp(k) {
  const li = root.querySelector(`#gests li[data-g="${k}"]`);
  if (!li) return;
  li.classList.remove('hit'); void li.offsetWidth; li.classList.add('hit');
  clearTimeout(li._t); li._t = setTimeout(() => li.classList.remove('hit'), 900);
}
let logEmpty = true;
function note(k, txt) {
  lightUp(k);
  const log = $('log');
  if (logEmpty) { log.innerHTML = ''; logEmpty = false; }
  const li = document.createElement('li');
  li.innerHTML = `<span></span><time>${new Date().toLocaleTimeString('bg-BG')}</time>`;
  li.firstChild.textContent = txt;
  log.prepend(li);
  while (log.children.length > 9) log.lastChild.remove();
  return li;
}
function setSlide(i) { S.slide = (i + SLIDES.length) % SLIDES.length; S.zoom = 1; renderSlides(); }
function setTrack(i) { S.track = (i + TRACKS.length) % TRACKS.length; S.pos = 0; renderPlayer(); }
function setVol(v) { S.vol = clamp(v, 0, 100); S.muted = false; renderVol(); osd(S.vol ? 'vol' : 'mute', Math.round(S.vol) + '%', S.vol); }
const act = {
  next(k) {
    if (S.focus === 'music') { setTrack(S.track + 1); osd('right', 'Следваща песен'); note(k, 'Следваща песен: ' + TRACKS[S.track][0]); }
    else { setSlide(S.slide + 1); osd('right', `Слайд ${S.slide + 1}`); note(k, `Следващ слайд: ${S.slide + 1}`); }
  },
  prev(k) {
    if (S.focus === 'music') { setTrack(S.track - 1); osd('left', 'Предишна песен'); note(k, 'Предишна песен: ' + TRACKS[S.track][0]); }
    else { setSlide(S.slide - 1); osd('left', `Слайд ${S.slide + 1}`); note(k, `Предишен слайд: ${S.slide + 1}`); }
  },
  play(k) { S.playing = !S.playing; renderPlayer(); osd(S.playing ? 'play' : 'pause', S.playing ? 'Пусната' : 'Пауза'); note(k, S.playing ? 'Музиката тръгна' : 'Музиката спря'); },
  mute(k) { S.muted = !S.muted; renderVol(); osd(S.muted ? 'mute' : 'vol', S.muted ? 'Без звук' : Math.round(S.vol) + '%', S.muted ? null : S.vol); note(k, S.muted ? 'Без звук' : 'Звукът е обратно'); }
};
$('kPrev').onclick = () => { S.focus = 'music'; act.prev('click'); };
$('kNext').onclick = () => { S.focus = 'music'; act.next('click'); };
$('kPlay').onclick = () => act.play('click');
$('kUp').onclick = () => setVol(S.vol + 10);
$('kDown').onclick = () => setVol(S.vol - 10);
$('thumbs').onclick = e => { const b = e.target.closest('[data-slide]'); if (b) setSlide(+b.dataset.slide); };

// ---------- the wand ----------
const wand = new Wand('vbt.wand.mouseSpan', 45);
const desk = $('desk'), cur = $('cur');
let linkOn = false, linkName = '', dw = 800, dh = 500;
const live = () => linkOn && wand.hz > 0 && performance.now() - wand.stamps.at(-1) < 900;   // stamps: device samples only
const opt = { dwell: localStorage.getItem('vbt.mouse.dwell') !== '0', push: localStorage.getItem('vbt.mouse.push') !== '0' };

let knobLog = null;
const gest = new AirGestures(e => {
  if (e.type === 'flick') {
    if (e.dir === 'right') act.next('right');
    else if (e.dir === 'left') act.prev('left');
    else if (e.dir === 'up') act.play('up');
    else act.mute('down');
  } else if (e.type === 'circle') {
    setVol(S.vol + e.delta / 360 * 20);
    if (e.start) knobLog = note(e.dir, e.dir === 'cw' ? 'Кръг по часовника: по-силно' : 'Кръг обратно: по-тихо');
    lightUp(e.delta > 0 ? 'cw' : 'ccw');
  } else if (e.type === 'circleEnd') {
    if (knobLog) knobLog.firstChild.textContent += `, ${Math.round(S.vol)}%`;
    knobLog = null;
  } else if (e.type === 'twist') {
    if (S.focus !== 'slides') return;
    S.zoom = clamp(S.zoom * Math.exp(e.delta / 150), 1, 3);
    const r = $('wSlides').querySelector('.stagebox').getBoundingClientRect(), d = desk.getBoundingClientRect();
    const el = $('slides').children[S.slide];
    el.style.setProperty('--ox', ((cx + d.left - r.left) / r.width * 100) + '%');
    el.style.setProperty('--oy', ((cy + d.top - r.top) / r.height * 100) + '%');
    renderSlides(); osd('zoom', `Лупа ${S.zoom.toFixed(1)}×`); lightUp('twist');
  } else if (e.type === 'push' && opt.push) vclick('push', 'бутане');
});

export const onHost = listen(wand, {
  onLink(on, name) {
    const was = linkOn; linkOn = on; linkName = name || '';
    if (on && !was) { wand.recenter(); gest.reset(); }
  },
  onTap(n) {
    if (!live()) return;
    if (n >= 2) { recenter(); note('tap', 'Две почуквания: центрирано'); }
    else vclick('tap', 'почукване');
  },
  onVis(on) { if (on && !running) { last = performance.now(); requestAnimationFrame(frame); } running = on; }
});
wand.listeners.push(w => {
  if (!live()) return;
  gest.feed(w.t, w.x, w.y, w.roll);
  gest.feedDist(w.t, w.dist, w.x, w.y);
});

// no wand: the real mouse drives the cursor; hold the button and swing for gestures, the wheel is the lupe
function mouseDeg(e) { const r = desk.getBoundingClientRect(); wand.feedMouse(e.clientX - r.left, e.clientY - r.top, dw, dh, e.timeStamp / 1000); }
desk.addEventListener('pointerdown', e => {
  if (live()) return;
  mouseDeg(e); const t = e.timeStamp / 1000;
  gest.reset(); gest.feed(t - .3, wand.x, wand.y); gest.feed(t - .15, wand.x, wand.y); gest.feed(t, wand.x, wand.y);
});
desk.addEventListener('pointermove', e => {
  if (live()) return;
  mouseDeg(e); mouseIn = true;
  if (e.buttons & 1) gest.feed(e.timeStamp / 1000, wand.x, wand.y);
});
desk.addEventListener('pointerup', () => { if (!live()) gest.reset(); });
desk.addEventListener('pointerleave', () => { mouseIn = false; });
desk.addEventListener('wheel', e => {
  if (live() || !e.target.closest('#wSlides')) return;
  e.preventDefault();
  S.focus = 'slides';
  gest.emit({ type: 'twist', delta: -e.deltaY * .25 });
}, { passive: false });
let mouseIn = false;

// ---------- the cursor: hover, focus, dwell, clicks ----------
let cx = -100, cy = -100, hoverEl = null, dwellEl = null, dwellT = 0, dwellX = 0, dwellY = 0, dwellDone = null;
function recenter() {
  wand.recenter(); gest.reset();
  osd('center', 'Центрирано');
}
function target(x, y) {
  const d = desk.getBoundingClientRect(), el = root.elementFromPoint(d.left + x, d.top + y);
  return el && desk.contains(el) ? el.closest('button') : null;
}
function vclick(k, how) {
  const el = target(cx, cy);
  const rp = document.createElement('span'); rp.className = 'ripple'; rp.style.left = cx + 'px'; rp.style.top = cy + 'px';
  desk.appendChild(rp); rp.addEventListener('animationend', () => rp.remove());
  note(k, `Клик с ${how}` + (el ? ': ' + (el.getAttribute('aria-label') || el.textContent.trim()) : ''));   // label before the click changes it
  if (el) { el.classList.add('vpress'); setTimeout(() => el.classList.remove('vpress'), 160); el.click(); }
}
let running = true, last = performance.now();
function frame(now) {
  if (!running) return;
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  const on = live();
  desk.classList.toggle('mouse', !on);
  const vis = on || mouseIn;
  cur.classList.toggle('off', !vis);
  if (vis) {
    const [tx, ty] = wand.toScreen(wand.fx, wand.fy, dw, dh);
    const k = on ? 1 - Math.exp(-dt / .035) : 1;
    cx += (tx - cx) * k; cy += (ty - cy) * k;
    if (Math.abs(tx - cx) > dw) { cx = tx; cy = ty; }
    cur.style.transform = `translate(${cx.toFixed(1)}px, ${cy.toFixed(1)}px)`;
    // focus follows the window under the cursor
    const w = root.elementFromPoint(desk.getBoundingClientRect().left + cx, desk.getBoundingClientRect().top + cy)?.closest('.win');
    if (w && w.dataset.win !== S.focus) S.focus = w.dataset.win;
    $('wSlides').classList.toggle('focus', S.focus === 'slides');
    $('wMusic').classList.toggle('focus', S.focus === 'music');
    const el = on ? target(cx, cy) : null;
    if (el !== hoverEl) { hoverEl?.classList.remove('vhover'); el?.classList.add('vhover'); hoverEl = el; }
    // dwell: hold still over a button for a second
    let prog = 0;
    if (on && opt.dwell && el && el !== dwellDone) {
      if (el !== dwellEl || Math.hypot(cx - dwellX, cy - dwellY) > 14) { dwellEl = el; dwellT = 0; dwellX = cx; dwellY = cy; }
      else { dwellT += dt; prog = clamp((dwellT - .25) / .75, 0, 1); if (prog >= 1) { dwellDone = el; dwellEl = null; vclick('dwell', 'задържане'); prog = 0; } }
    } else if (el !== dwellDone) dwellEl = null;
    if (!el) dwellDone = null;
    cur.querySelector('.ring circle').style.strokeDashoffset = String(113 * (1 - prog));
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
new ResizeObserver(() => { dw = desk.clientWidth; dh = desk.clientHeight; wand.aspect = dh / dw; }).observe(desk);

// ---------- readouts and settings ----------
function status() {
  const on = live();
  $('pSrc').textContent = on ? linkName || 'Устройство' : 'Мишка';
  $('pSrc').className = 'pill' + (on ? ' ok' : '');
  $('pHz').textContent = (on ? wand.hz : 0) + ' Hz';
  $('pLaser').textContent = on && wand.dist != null ? `Лазер ${(wand.dist / 1000).toFixed(2)} m` : 'Лазер —';
  $('pLaser').className = 'pill' + (on && wand.dist != null ? ' ok' : '');
  $('hint').textContent = on ? 'Насочи към бутон и почукай, бутни или задръж. Флик сменя слайда под курсора.'
    : 'Няма устройство: мишката е курсорът. Задръж бутона и замахни за флик или кръг; колелото е лупата.';
}
setInterval(status, 300); status();
$('bCenter').onclick = () => { recenter(); note('tap', 'Центрирано от бутона'); };
$('bFull').onclick = () => document.fullscreenElement ? document.exitFullscreen() : desk.requestFullscreen?.();
$('iSpan').value = wand.span; $('oSpan').textContent = wand.span + '°';
$('iSpan').oninput = e => { wand.span = +e.target.value; $('oSpan').textContent = wand.span + '°'; wand.save(); };
$('iFlipX').checked = wand.flipX; $('iFlipY').checked = wand.flipY;
$('iFlipX').onchange = e => { wand.flipX = e.target.checked; wand.save(); };
$('iFlipY').onchange = e => { wand.flipY = e.target.checked; wand.save(); };
$('iDwell').checked = opt.dwell; $('iPush').checked = opt.push;
$('iDwell').onchange = e => { opt.dwell = e.target.checked; localStorage.setItem('vbt.mouse.dwell', opt.dwell ? '1' : '0'); };
$('iPush').onchange = e => { opt.push = e.target.checked; localStorage.setItem('vbt.mouse.push', opt.push ? '1' : '0'); };
addEventListener('keydown', e => {   // the page is shared: only while #mouse is shown
  if (running && (e.key === 'c' || e.key === 'C') && !e.composedPath()[0].closest?.('input, textarea')) $('bCenter').click();
});

renderSlides(); renderPlayer(); renderVol();
