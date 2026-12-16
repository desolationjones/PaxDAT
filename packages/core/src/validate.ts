// Checks run before saving. Errors block a save; warnings are shown but allowed.

import { getEvents, patternTicks, targetRange, validProjectName, type ProjectDoc } from './edit';
import { decodePayload, type NoteEvent } from './events';
import { MATH } from './enums';

export interface Issue {
  level: 'error' | 'warning';
  where: string; // e.g. "Track 3 · Pattern 2"
  message: string;
}

/**
 * The note and automation memory is one shared arena whose size isn't known yet
 * (FORMAT §13 item 6). Warn well before plausible limits instead of guessing a hard one.
 */
export const EVENT_WARN_TOTAL = 20000;

export const validateDoc = (d: ProjectDoc): Issue[] => {
  const out: Issue[] = [];
  const err = (where: string, message: string) => out.push({ level: 'error', where, message });
  const warn = (where: string, message: string) => out.push({ level: 'warning', where, message });

  if (!validProjectName(d.name)) err('Project', `name "${d.name}": use 1–16 of A–Z 0–9 _ - +`);

  const p = d.project;
  if (p.tempoX10 < 200 || p.tempoX10 > 3000) err('Project', `tempo ${p.tempoX10 / 10} outside 20–300 BPM`);

  let total = 0;
  p.tracks.forEach((t, ti) => {
    const T = `Track ${ti + 1}`;
    if (t.output.channel > 15) err(T, `output channel ${t.output.channel + 1}`);
    if (t.input.channel > 16) err(T, `input channel ${t.input.channel + 1}`);
    t.patterns.forEach((ph, pi) => {
      if (ph.length < 1 || ph.length > 1024) err(`${T} · Pattern ${pi + 1}`, `length ${ph.length} steps`);
    });
    const file = t.type === 2 ? d.drums : t.type === 1 ? d.mpe : d.notes;
    for (let pi = 0; pi < 17; pi++) {
      const events = getEvents<NoteEvent>(file, ti, pi);
      total += events.length;
      const W = `${T} · Pattern ${pi + 1}`;
      const end = patternTicks(t, pi);
      let late = 0;
      for (const e of events) {
        const n = decodePayload(e.payload);
        if (e.position >= end) late++;
        if (n.velocity < 1 || n.velocity > 127) err(W, `velocity ${n.velocity}`);
        if (n.chance > 100) err(W, `chance ${n.chance}`);
        if (n.math >= MATH.length) err(W, `Math index ${n.math}`);
        if (n.roll > 10) err(W, `Roll index ${n.roll}`);
        if (n.length < 1) err(W, 'a note of zero length');
        if (t.type === 2 && n.laneOrPad > 15) err(W, `drum lane ${n.laneOrPad}`);
      }
      if (late && pi < 16) warn(W, `${late} note(s) start after the pattern's end and won't play`);
    }
    // events stored for a track type that won't read them
    const elsewhere = (['notes', 'drums', 'mpe'] as const).filter((k) => d[k] !== file && d[k].tracks.some((x) => x.track === ti));
    for (const k of elsewhere) warn(T, `has events in ${k}.dat, which a ${['POLY', 'MPE', 'DRUM'][t.type]} track doesn't use`);
  });

  for (const at of d.autom.tracks) {
    at.lanes.forEach((lane, li) => {
      const [lo, hi] = targetRange(lane.target);
      lane.patterns.forEach((pl, pi) => {
        for (const pt of pl.points) {
          if (pt.value < lo || pt.value > hi) {
            err(`Track ${at.track + 1} · lane ${li + 1} · Pattern ${pi + 1}`, `value ${pt.value} outside ${lo}–${hi}`);
            break;
          }
        }
        for (let i = 1; i < pl.points.length; i++) {
          if (pl.points[i].position < pl.points[i - 1].position) {
            err(`Track ${at.track + 1} · lane ${li + 1} · Pattern ${pi + 1}`, 'points out of order');
            break;
          }
        }
        total += pl.points.length;
      });
    });
  }

  p.sections.forEach((s, i) => {
    if (s.patterns.some((x) => x > 15)) err(`Section ${i + 1}`, 'pattern index above 16');
  });
  p.song.forEach((e, i) => {
    if (e.section >= p.sections.length) err(`Song entry ${i + 1}`, `refers to section ${e.section + 1}, which doesn't exist`);
  });

  if (total > EVENT_WARN_TOTAL) warn('Project', `${total} notes and points: the device's memory limit isn't known, test on the device`);
  return out;
};
