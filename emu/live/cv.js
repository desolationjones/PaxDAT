// CV and gate for the virtual panel.
// Outputs: polls cv.json (PaxDAC8554.CvStatePath)
//   { cv: [code x4], gate: [bool x4], pulses: [rising edges x4] }
// and shows each channel as a bipolar meter (nominal -5 to +5 V) plus a gate lamp.
// Inputs: a slider and a hold-for-gate button per CV IN, sent as POST /cv-in {input, volts}
// (PaxCvIn.cs applies them to ADC2).

const MID = 32767;
const CODES_PER_VOLT = 6553.25;
const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const container = document.getElementById('cv-outs');
const rows = [];
for (let i = 0; i < 4; i++) {
  const row = document.createElement('div');
  row.className = 'cv-row';
  const name = document.createElement('span');
  name.textContent = `CV ${i + 1}`;
  const meter = document.createElement('div');
  meter.className = 'cv-meter';
  meter.setAttribute('role', 'meter');
  meter.setAttribute('aria-label', `CV ${i + 1}`);
  meter.setAttribute('aria-valuemin', '-5');
  meter.setAttribute('aria-valuemax', '5');
  const bar = document.createElement('i');
  meter.append(bar);
  const value = document.createElement('output');
  const gate = document.createElement('span');
  gate.className = 'cv-gate';
  const lamp = document.createElement('i');
  lamp.className = 'act';
  gate.append(lamp, `gate ${i + 1}`);
  row.append(name, meter, value, gate);
  container.append(row);
  rows.push({ meter, bar, value, lamp, pulses: null, timer: 0 });
}

// 1 V per octave with 0 V shown as C5 (MIDI note 60, Hapax naming), as a hint only:
// the track's own CV settings decide what a voltage means.
function pitch(volts) {
  const n = Math.round(60 + volts * 12);
  return n >= 0 && n < 128 ? `${NOTE[n % 12]}${Math.floor(n / 12)}` : '';
}

function apply({ cv = [], gate = [], pulses = [] }) {
  rows.forEach((r, i) => {
    const volts = ((cv[i] ?? MID) - MID) / CODES_PER_VOLT;
    const clamped = Math.max(-5, Math.min(5, volts));
    // The bar grows from the centre (0 V) towards the end for its sign.
    r.bar.style.left = `${50 + Math.min(0, clamped) * 10}%`;
    r.bar.style.width = `${Math.abs(clamped) * 10}%`;
    r.meter.setAttribute('aria-valuenow', volts.toFixed(3));
    r.value.textContent = `${volts >= 0 ? '+' : '−'}${Math.abs(volts).toFixed(3)} V  ${pitch(volts)}`;
    // A pulse shorter than the polling interval still lights the lamp briefly.
    const pulsed = r.pulses !== null && (pulses[i] ?? 0) !== r.pulses;
    r.pulses = pulses[i] ?? 0;
    if (gate[i] || pulsed) {
      clearTimeout(r.timer);
      r.lamp.classList.add('on');
      r.timer = gate[i] ? 0 : setTimeout(() => {
        r.timer = 0;
        r.lamp.classList.remove('on');
      }, 80);
    } else if (!r.timer) {
      r.lamp.classList.remove('on');
    }
  });
}
apply({});

async function poll() {
  try {
    const res = await fetch(`cv.json?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) apply(await res.json());
  } catch {
    // emulator not started yet
  }
  setTimeout(poll, 50);
}
poll();

// ------------------------------------------------------------------ inputs

const insEl = document.getElementById('cv-ins');
const inputs = [];
const volt = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)} V`;

async function sendIn(input, volts) {
  try {
    await fetch('cv-in', { method: 'POST', body: JSON.stringify({ input, volts }) });
  } catch {
    // panel server restarting
  }
}

for (let n = 1; n <= 2; n++) {
  const row = document.createElement('div');
  row.className = 'cv-row cv-in';
  const name = document.createElement('label');
  name.textContent = `IN ${n}`;
  name.htmlFor = `cv-in-${n}`;
  const slider = document.createElement('input');
  Object.assign(slider, { type: 'range', id: `cv-in-${n}`, min: -5, max: 5, step: 0.01, value: 0 });
  const value = document.createElement('output');
  value.textContent = volt(0);
  const buttons = document.createElement('span');
  const gate = document.createElement('button');
  gate.type = 'button';
  gate.textContent = 'gate';
  gate.title = `Hold CV IN ${n} at +5 V while pressed`;
  const zero = document.createElement('button');
  zero.type = 'button';
  zero.textContent = '0 V';
  zero.title = `Set CV IN ${n} to 0 V`;
  buttons.append(gate, ' ', zero);
  row.append(name, slider, value, buttons);
  insEl.append(row);

  const set = (v) => {
    slider.value = v;
    value.textContent = volt(Number(v));
    sendIn(n, Number(v));
  };
  slider.addEventListener('input', () => set(slider.value));
  zero.addEventListener('click', () => set(0));
  // While held the input reads +5 V; on release it returns to the slider's setting.
  gate.addEventListener('pointerdown', (e) => {
    gate.setPointerCapture(e.pointerId);
    gate.classList.add('down');
    value.textContent = volt(5);
    sendIn(n, 5);
  });
  const release = () => {
    if (!gate.classList.contains('down')) return;
    gate.classList.remove('down');
    set(slider.value);
  };
  gate.addEventListener('pointerup', release);
  gate.addEventListener('pointercancel', release);
  inputs.push({ slider, value });
}

// Pick up the server's state, e.g. after a page reload.
fetch('cv-in', { cache: 'no-store' }).then((r) => r.json()).then(({ volts }) => {
  volts.forEach((v, i) => {
    inputs[i].slider.value = v;
    inputs[i].value.textContent = volt(v);
  });
}, () => {});
