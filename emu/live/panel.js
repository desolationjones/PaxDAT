// Virtual Hapax panel: draws the controls from panel-layout.js, shows the emulated
// screens, applies LED state, and sends control events to the page server.
//
// Server endpoints (emu/live/serve.mjs):
//   GET  frame.pgm   both screens side by side (PaxSSD1322.LiveFramePath)
//   GET  leds.json   { on: [bool, bool], ram: [[224 bytes], [224 bytes]] }  (PaxHT16D35A.LedStatePath)
//   POST input       { type: 'press' | 'release' | 'turn', id, delta? }

import { BUTTONS, DPAD, ENCODERS, PADS, RGB_LEDS, WHITE_LEDS, padLed } from './panel-layout.js';

const $ = (id) => document.getElementById(id);
const grid = $('grid');
const logList = $('log');
const status = $('status');

// css grid: layout column → css column (gaps sit between groups; see panel.css)
const cssCol = (c) => (c === 0 ? 1 : c <= 16 ? c + 2 : c === 17 ? 20 : c + 4);
const cssRow = (r) => r + 1;

// ------------------------------------------------------------------ input transport

let sent = 0;
let failed = 0;

async function send(event) {
  log(event);
  try {
    const res = await fetch('input', { method: 'POST', body: JSON.stringify(event) });
    if (!res.ok) throw new Error(res.status);
    sent++;
  } catch {
    failed++;
  }
}

function log(e) {
  const li = document.createElement('li');
  li.textContent = e.type === 'turn' ? `${e.id} turn ${e.delta > 0 ? '+' : ''}${e.delta}` : `${e.id} ${e.type}`;
  logList.prepend(li);
  while (logList.children.length > 100) logList.lastChild.remove();
}

// ------------------------------------------------------------------ press / release

const down = new Set();
const latched = new Set();

function setDown(id, el, isDown) {
  if (isDown === down.has(id)) return;
  if (isDown) down.add(id);
  else down.delete(id);
  el.classList.toggle('pressed', isDown);
  send({ type: isDown ? 'press' : 'release', id });
}

/** Press while held; Shift-click toggles a latch so chords work with one mouse. */
function bindPress(el, id) {
  el.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    if (ev.shiftKey) {
      const on = !latched.has(id);
      if (on) latched.add(id);
      else latched.delete(id);
      el.classList.toggle('latched', on);
      setDown(id, el, on);
      return;
    }
    if (latched.has(id)) return;
    el.setPointerCapture?.(ev.pointerId);
    setDown(id, el, true);
  });
  const up = () => !latched.has(id) && setDown(id, el, false);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('keydown', (ev) => {
    if ((ev.key === ' ' || ev.key === 'Enter') && !ev.repeat) {
      ev.preventDefault();
      setDown(id, el, true);
    }
  });
  el.addEventListener('keyup', (ev) => {
    if (ev.key === ' ' || ev.key === 'Enter') up();
  });
}

// ------------------------------------------------------------------ build: buttons and pads

const ledTargets = new Map(); // LED designator → element
const padTargets = new Map(); // pad id → element

for (const b of BUTTONS) {
  const el = document.createElement('button');
  el.className = 'btn';
  if (b.row === 0 && b.col >= 1 && b.col <= 16) el.classList.add('track');
  if (b.group) el.classList.add('group');
  if (b.modifier) el.classList.add('modifier');
  if (b.tone === 'red') el.classList.add('red');
  if (/^[▶■●←−+]$/.test(b.label)) el.classList.add('icon');
  el.style.gridColumn = cssCol(b.col);
  el.style.gridRow = cssRow(b.row);
  el.setAttribute('aria-label', b.name ?? b.label);
  el.title = `${b.name ?? b.label} · LED ${b.led}`;
  const lbl = document.createElement('span');
  lbl.className = 'lbl';
  lbl.textContent = b.label;
  el.append(lbl);
  if (b.alt) {
    const alt = document.createElement('span');
    alt.className = 'alt';
    alt.textContent = b.alt;
    el.append(alt);
  }
  bindPress(el, b.id);
  grid.append(el);
  ledTargets.set(b.led, el);
}

for (const p of PADS) {
  const el = document.createElement('button');
  el.className = 'pad';
  el.style.gridColumn = cssCol(p.col);
  el.style.gridRow = cssRow(p.row);
  el.setAttribute('aria-label', `Pad ${p.id}`);
  el.title = p.id;
  bindPress(el, p.id);
  grid.append(el);
  padTargets.set(p.id, el);
}

// D-pad: four triangles meeting in the centre (an X), in a 100×100 box.
{
  const wrap = document.createElement('div');
  wrap.className = 'dpad';
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  const shapes = {
    up: 'M6 4 H94 L50 46 Z',
    down: 'M6 96 H94 L50 54 Z',
    left: 'M3 8 V92 L44 50 Z',
    right: 'M97 8 V92 L56 50 Z',
  };
  for (const d of DPAD) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', shapes[d.id]);
    path.setAttribute('tabindex', '0');
    path.setAttribute('role', 'button');
    path.setAttribute('aria-label', d.name);
    const title = document.createElementNS(ns, 'title');
    title.textContent = `${d.name} · LED ${d.led}`;
    path.append(title);
    bindPress(path, d.id);
    svg.append(path);
    ledTargets.set(d.led, path);
  }
  wrap.append(svg);
  grid.append(wrap);
}

// ------------------------------------------------------------------ build: encoders

const angles = new Map();

function makeEncoder(e) {
  const el = document.createElement('button');
  el.className = 'encoder';
  el.setAttribute('aria-label', `Encoder ${e.label}`);
  el.title = `${e.label}: scroll or drag to turn, click to push`;
  const num = document.createElement('span');
  num.className = 'num';
  num.textContent = e.label;
  el.append(num);
  angles.set(e.id, 0);

  const turn = (delta) => {
    angles.set(e.id, angles.get(e.id) + delta * 15);
    el.style.setProperty('--angle', `${angles.get(e.id)}deg`);
    send({ type: 'turn', id: e.id, delta });
  };

  el.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    turn(ev.deltaY < 0 ? 1 : -1);
  }, { passive: false });

  // Drag up/down to turn (one detent per 8 px); a click without a drag is a push.
  // Shift-click latches the push down (for push-and-turn); Shift-click again releases it.
  let startY = null;
  let moved = false;
  let acc = 0;
  let latchedPush = false;
  el.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    if (ev.shiftKey) {
      latchedPush = !latchedPush;
      el.classList.toggle('pressed', latchedPush);
      el.classList.toggle('latched', latchedPush);
      send({ type: latchedPush ? 'press' : 'release', id: e.id });
      return;
    }
    el.setPointerCapture?.(ev.pointerId);
    startY = ev.clientY;
    moved = false;
    acc = 0;
  });
  el.addEventListener('pointermove', (ev) => {
    if (startY === null) return;
    acc += startY - ev.clientY;
    startY = ev.clientY;
    while (Math.abs(acc) >= 8) {
      moved = true;
      const d = Math.sign(acc);
      acc -= d * 8;
      turn(d);
    }
  });
  const end = () => {
    // A plain click while the push is latched is ignored, so it can't release the latch.
    if (startY !== null && !moved && !latchedPush) {
      el.classList.add('pressed');
      send({ type: 'press', id: e.id });
      setTimeout(() => {
        el.classList.remove('pressed');
        send({ type: 'release', id: e.id });
      }, 120);
    }
    startY = null;
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', () => (startY = null));
  el.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowUp' || ev.key === 'ArrowRight') { ev.preventDefault(); turn(1); }
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowLeft') { ev.preventDefault(); turn(-1); }
    if ((ev.key === 'Enter' || ev.key === ' ') && !ev.repeat) {
      ev.preventDefault();
      el.classList.add('pressed');
      send({ type: 'press', id: e.id });
    }
  });
  el.addEventListener('keyup', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      el.classList.remove('pressed');
      send({ type: 'release', id: e.id });
    }
  });
  return el;
}

// E1–E4 left of the left screen, E5–E8 between the screens, both 2×2 in reading order.
ENCODERS.slice(0, 4).forEach((e) => $('enc-left').append(makeEncoder(e)));
ENCODERS.slice(4, 8).forEach((e) => $('enc-mid').append(makeEncoder(e)));
$('enc-menu').append(makeEncoder(ENCODERS[8]));

// ------------------------------------------------------------------ screens

const screens = [$('screen-left'), $('screen-right')].map((c) => c.getContext('2d'));
let frames = 0;
let lastStamp = '';
let lastReport = performance.now();
let haveFrame = false;

function parsePgm(buf) {
  const bytes = new Uint8Array(buf);
  const tokens = [];
  let pos = 0;
  while (tokens.length < 4) {
    while (bytes[pos] === 0x20 || bytes[pos] === 0x0a || bytes[pos] === 0x0d) pos++;
    const start = pos;
    while (bytes[pos] !== 0x20 && bytes[pos] !== 0x0a && bytes[pos] !== 0x0d) pos++;
    tokens.push(new TextDecoder().decode(bytes.subarray(start, pos)));
  }
  if (tokens[0] !== 'P5') throw new Error('not a binary PGM');
  const w = +tokens[1];
  const h = +tokens[2];
  return { w, h, px: bytes.subarray(pos + 1, pos + 1 + w * h) };
}

// frame.pgm holds the left screen at x 0–127 and the right screen at x 136–263.
function draw({ w, h, px }) {
  [0, 136].forEach((x0, i) => {
    const img = screens[i].createImageData(128, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < 128; x++) {
        const v = px[y * w + x0 + x];
        const o = (y * 128 + x) * 4;
        img.data[o] = img.data[o + 1] = img.data[o + 2] = v;
        img.data[o + 3] = 255;
      }
    }
    screens[i].putImageData(img, 0, 0);
  });
}

async function pollFrame() {
  try {
    const res = await fetch(`frame.pgm?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) {
      const stamp = res.headers.get('x-mtime') ?? '';
      if (stamp !== lastStamp) {
        draw(parsePgm(await res.arrayBuffer()));
        frames++;
        lastStamp = stamp;
        haveFrame = true;
      }
    }
  } catch {
    // emulator or server not running yet
  }
  const now = performance.now();
  if (now - lastReport > 1000) {
    status.textContent = haveFrame
      ? `screens: ${frames} updates/s · input events sent ${sent}${failed ? `, failed ${failed}` : ''}`
      : 'waiting for the emulator…';
    frames = 0;
    lastReport = now;
  }
  setTimeout(pollFrame, 40);
}

// ------------------------------------------------------------------ LEDs

async function pollLeds() {
  try {
    const res = await fetch(`leds.json?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) applyLeds(await res.json());
  } catch {
    // no LED model yet
  }
  setTimeout(pollLeds, 100);
}

// LED levels are 0–63. A square-root curve keeps dim levels visible, roughly as on the panel.
const level = (v) => Math.sqrt(Math.min(v, 63) / 63);

function applyLeds({ on = [false, false], ram }) {
  if (!ram) return;
  const byte = (chip, offset) => (on[chip] ? ram[chip][offset] ?? 0 : 0);
  const rgbAt = ({ chip, offset }) => {
    // stored G, B, R
    const [g, b, r] = [byte(chip, offset), byte(chip, offset + 1), byte(chip, offset + 2)];
    return [r, g, b].map((v) => Math.round(level(v) * 255));
  };
  for (const [led, el] of ledTargets) {
    if (WHITE_LEDS[led]) {
      const { chip, offset } = WHITE_LEDS[led];
      el.style.setProperty('--glow', level(byte(chip, offset)).toFixed(3));
    } else if (RGB_LEDS[led]) {
      const [r, g, b] = rgbAt(RGB_LEDS[led]);
      el.style.setProperty('--led-white', `${r} ${g} ${b}`);
      el.style.setProperty('--glow', (Math.max(r, g, b) / 255).toFixed(3));
    }
  }
  for (const [id, el] of padTargets) {
    const [r, g, b] = rgbAt(padLed(Number(id.slice(1))));
    const lit = r + g + b > 0;
    // Unlit pads keep the silicone grey; lit pads show the LED colour over it.
    el.style.setProperty('--r', lit ? Math.max(r, 58) : 58);
    el.style.setProperty('--g', lit ? Math.max(g, 58) : 58);
    el.style.setProperty('--b', lit ? Math.max(b, 63) : 63);
    el.style.setProperty('--lit', lit ? (Math.max(r, g, b) / 255).toFixed(3) : 0);
  }
}

// Raw-index tester: presses button index N directly (id "rawN"), bypassing the map.
{
  const btn = $('raw-press');
  const idOf = () => `raw${Math.max(0, Math.min(79, Number($('raw-index').value) | 0))}`;
  let held = null;
  btn.addEventListener('pointerdown', () => { held = idOf(); send({ type: 'press', id: held }); });
  const up = () => { if (held) { send({ type: 'release', id: held }); held = null; } };
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointerleave', up);
}

pollFrame();
pollLeds();
