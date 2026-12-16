// MIDI bridge for the virtual panel: connects the emulated Hapax's MIDI ports to the
// host's devices through Web MIDI (Chrome, Edge, Firefox; localhost counts as secure).
// Input: device messages are POSTed to /midi and reach the firmware through the link
// model (emu/peripherals/PaxCoprocLink.cs). Output: /midi-out is polled for what the
// firmware sent, which is forwarded to the chosen device per port.

const $ = (id) => document.getElementById(id);
const statusEl = $('midi-status');
const logList = $('midi-log');

// Emulated ports. USB rows carry every cable; the device side sees cable 1 only.
const INS = [
  { key: 'A', label: 'MIDI IN A' },
  { key: 'B', label: 'MIDI IN B' },
  { key: 'usbd1', label: 'USB DEVICE' },
  { key: 'usbh1', label: 'USB HOST' },
];
const OUTS = [
  { key: 'A', label: 'MIDI OUT A' },
  { key: 'B', label: 'MIDI OUT B' },
  { key: 'C', label: 'MIDI OUT C' },
  { key: 'D', label: 'MIDI OUT D' },
  { key: 'usbd', label: 'USB DEVICE' },
  { key: 'usbh', label: 'USB HOST' },
];
const outRow = (port) => (port.startsWith('usbd') ? 'usbd' : port.startsWith('usbh') ? 'usbh' : port);

const store = {
  get(k) { try { return localStorage.getItem(`hapax-midi-${k}`) ?? ''; } catch { return ''; } },
  set(k, v) { try { localStorage.setItem(`hapax-midi-${k}`, v); } catch { /* private mode */ } },
};

// ------------------------------------------------------------------ monitor

const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12)}`; // Hapax naming: 60 = C5

function describe([s, a = 0, b = 0]) {
  const ch = `ch${(s & 15) + 1}`;
  switch (s & 0xf0) {
    case 0x80: return `${ch} note off ${noteName(a)}`;
    case 0x90: return b ? `${ch} note on ${noteName(a)} ${b}` : `${ch} note off ${noteName(a)}`;
    case 0xa0: return `${ch} poly AT ${noteName(a)} ${b}`;
    case 0xb0: return `${ch} CC${a} ${b}`;
    case 0xc0: return `${ch} program ${a}`;
    case 0xd0: return `${ch} aftertouch ${a}`;
    case 0xe0: return `${ch} pitch bend ${(a | (b << 7)) - 8192}`;
  }
  return { 0xf8: 'clock', 0xfa: 'start', 0xfb: 'continue', 0xfc: 'stop', 0xf2: `song position ${a | (b << 7)}` }[s] ??
    `system ${s.toString(16)}`;
}

let clocks = { in: 0, out: 0 };
function log(dir, port, data) {
  if (data[0] === 0xf8) {
    clocks[dir]++;
    return; // too frequent to list
  }
  const li = document.createElement('li');
  li.className = dir;
  const hex = data.map((b) => b.toString(16).padStart(2, '0')).join(' ');
  li.textContent = `${dir === 'in' ? '→' : '←'} ${port.padEnd(6)} ${hex.padEnd(9)} ${describe(data)}`;
  logList.prepend(li);
  while (logList.children.length > 200) logList.lastChild.remove();
}

const dots = new Map();
function blink(key) {
  const d = dots.get(key);
  if (!d) return;
  d.classList.add('on');
  clearTimeout(d.timer);
  d.timer = setTimeout(() => d.classList.remove('on'), 80);
}

// ------------------------------------------------------------------ transport

const counts = { in: 0, out: 0, delivered: 0, unrouted: 0, failed: 0 };
let lastError = '';
const countsEl = document.createElement('p');
countsEl.className = 'help';
statusEl.after(countsEl);
function showCounts() {
  countsEl.textContent = `From the Hapax: ${counts.out} messages (${counts.delivered} sent to a device, ` +
    `${counts.unrouted} on ports with no device${counts.failed ? `, ${counts.failed} failed: ${lastError}` : ''}). ` +
    `Into the Hapax: ${counts.in}.`;
}
showCounts();

async function sendIn(port, data) {
  counts.in++;
  showCounts();
  log('in', port, data);
  blink(`in-${port}`);
  try {
    await fetch('midi', { method: 'POST', body: JSON.stringify({ port, data }) });
  } catch {
    statusEl.textContent = 'Could not reach the panel server.';
  }
}

const outTargets = new Map(); // row key → MIDIOutput
function deliver({ port, data }) {
  const row = outRow(port);
  counts.out++;
  log('out', port, data);
  blink(`out-${row}`);
  const target = outTargets.get(row);
  if (!target) {
    counts.unrouted++;
    return;
  }
  try {
    target.send(data);
    counts.delivered++;
  } catch (err) {
    counts.failed++;
    lastError = `${err.name}: ${err.message}`;
  }
}

let next = -1; // first poll only learns the current position
async function pollOut() {
  try {
    const res = await fetch(`midi-out?from=${next}&t=${Date.now()}`, { cache: 'no-store' });
    const body = await res.json();
    if (next >= 0) body.lines.forEach(deliver);
    if (body.lines.length || next < 0) showCounts();
    next = body.next;
  } catch {
    // server restarting
  }
  setTimeout(pollOut, 15);
}
pollOut();

// ------------------------------------------------------------------ device selection

const selects = new Map(); // `in-A` / `out-usbd` → <select>
const states = new Map(); // out row key → port state text

function showState(key) {
  const out = outTargets.get(key);
  const el = states.get(key);
  if (el) el.textContent = out ? `${out.state}, ${out.connection}` : '';
}

function testDevice(key) {
  const out = outTargets.get(key);
  if (!out) {
    states.get(key).textContent = 'pick a device first';
    return;
  }
  try {
    out.send([0x90, 60, 100]);
    out.send([0x80, 60, 0], performance.now() + 400);
    states.get(key).textContent = `sent test note (${out.state}, ${out.connection})`;
  } catch (err) {
    states.get(key).textContent = `${err.name}: ${err.message}`;
  }
}

function buildRows(container, ports, dir) {
  for (const p of ports) {
    const row = document.createElement('div');
    row.className = 'midi-row';
    const name = document.createElement('span');
    const dot = document.createElement('i');
    dot.className = 'act';
    name.append(dot, p.label);
    const sel = document.createElement('select');
    sel.setAttribute('aria-label', `${p.label} ${dir === 'in' ? 'source' : 'destination'}`);
    row.append(name, sel);
    const key = `${dir}-${p.key}`;
    if (dir === 'out') {
      // Sends straight to the chosen device, bypassing the emulator, to check that hop.
      const test = document.createElement('button');
      test.type = 'button';
      test.textContent = 'test';
      test.title = 'Play C5 on channel 1 straight to this device';
      test.setAttribute('aria-label', `Test ${p.label} device`);
      test.addEventListener('click', () => testDevice(p.key));
      const state = document.createElement('small');
      state.className = 'midi-state';
      states.set(p.key, state);
      row.append(test, state);
    }
    container.append(row);
    selects.set(key, sel);
    dots.set(key, dot);
  }
}
buildRows($('midi-ins'), INS, 'in');
buildRows($('midi-outs'), OUTS, 'out');

let access = null;
const inHandlers = new Map(); // MIDIInput → handler

function fill(sel, devices, saved) {
  const current = sel.value || saved;
  sel.replaceChildren(new Option('— none —', ''));
  for (const d of devices) sel.add(new Option(d.name, d.id));
  sel.value = [...devices].some((d) => d.id === current) ? current :
    ([...devices].find((d) => d.name === saved)?.id ?? '');
}

function apply() {
  const inputs = [...access.inputs.values()];
  const outputs = [...access.outputs.values()];
  for (const p of INS) fill(selects.get(`in-${p.key}`), inputs, store.get(`in-${p.key}`));
  for (const p of OUTS) fill(selects.get(`out-${p.key}`), outputs, store.get(`out-${p.key}`));
  connect();
  statusEl.textContent = `Web MIDI: ${inputs.length} input(s), ${outputs.length} output(s). ` +
    'Pick a device per port; choices are remembered in this browser.';
}

function connect() {
  for (const [input, h] of inHandlers) input.removeEventListener('midimessage', h);
  inHandlers.clear();
  for (const p of INS) {
    const input = access.inputs.get(selects.get(`in-${p.key}`).value);
    if (!input) continue;
    const h = (e) => {
      const data = [...e.data];
      if (data.length > 3 || data[0] === 0xf0 || data[0] === 0xfe) return; // SysEx, active sensing
      sendIn(p.key, data);
    };
    input.addEventListener('midimessage', h);
    inHandlers.set(input, h);
  }
  outTargets.clear();
  for (const p of OUTS) {
    const output = access.outputs.get(selects.get(`out-${p.key}`).value);
    if (output) {
      outTargets.set(p.key, output);
      if (output.connection !== 'open') {
        output.open().then(() => showState(p.key), (err) => {
          states.get(p.key).textContent = `could not open: ${err.name}: ${err.message}`;
        });
      }
    }
    showState(p.key);
  }
}

for (const [key, sel] of selects) {
  sel.addEventListener('change', () => {
    store.set(key, sel.value ? sel.selectedOptions[0].text : '');
    if (access) connect();
  });
}

if (navigator.requestMIDIAccess) {
  statusEl.textContent = 'Asking the browser for MIDI access… (look for a permission prompt; Firefox stays silent if it sees no MIDI devices).';
  navigator.requestMIDIAccess({ sysex: false }).then((a) => {
    access = a;
    a.onstatechange = apply;
    apply();
  }, (err) => {
    noDevices(`Web MIDI unavailable (${err.name}). The test note and the monitor still work.`);
  });
} else {
  noDevices('This browser has no Web MIDI. The test note and the monitor still work.');
}

function noDevices(text) {
  statusEl.textContent = text;
  for (const sel of selects.values()) {
    sel.replaceChildren(new Option('no Web MIDI', ''));
    sel.disabled = true;
  }
}

// ------------------------------------------------------------------ test note

const testBtn = $('midi-test');
const testPort = $('midi-test-port');
let testing = null;
testBtn.addEventListener('pointerdown', (e) => {
  testBtn.setPointerCapture(e.pointerId);
  testing = testPort.value;
  sendIn(testing, [0x90, 60, 100]);
});
const testOff = () => {
  if (testing === null) return;
  sendIn(testing, [0x80, 60, 0]);
  testing = null;
};
testBtn.addEventListener('pointerup', testOff);
testBtn.addEventListener('pointercancel', testOff);
