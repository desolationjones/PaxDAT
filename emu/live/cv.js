// CV and gate outputs for the virtual panel: polls cv.json (PaxDAC8554.CvStatePath)
//   { cv: [code x4], gate: [bool x4], pulses: [rising edges x4] }
// and shows each channel as a bipolar meter (nominal -5 to +5 V) plus a gate lamp.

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
