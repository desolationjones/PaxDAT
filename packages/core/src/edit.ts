// Editing layer: a project as one mutable document, helpers that keep the files in the
// shape the device writes them, and a save path that refuses to emit anything it can't
// read back identically.

import { hex } from './bytes';
import type { LoadedProject } from './card';
import { diff } from './diff';
import { INPUT_CHOICES, MATH_OFF, OUTPUT_CHOICES, TICKS_PER_STEP } from './enums';
import {
  readAutom, readDrums, readMpe, readNotes, writeAutom, writeDrums, writeMpe, writeNotes,
  type AutomFile, type AutomationLane, type DecodedPayload, type DrumsFile, type EventFile, type MpeEvent,
  type MpeFile, type NoteEvent, type NotesFile, type PointList,
} from './events';
import { readProject, writeProject, type Project, type Target, type Track } from './project';

/** Everything in one project folder, as an editable model. */
export interface ProjectDoc {
  name: string; // folder name = project name
  project: Project;
  notes: NotesFile;
  drums: DrumsFile;
  mpe: MpeFile;
  autom: AutomFile;
}

export const emptyEvents = <E>(): EventFile<E> => ({ tracks: [] });
export const emptyAutom = (): AutomFile => ({ tracks: [] });

/** A deep copy that keeps byte arrays as byte arrays. */
export const cloneDoc = (d: ProjectDoc): ProjectDoc => structuredClone(d);

export const docFromLoaded = (lp: LoadedProject): ProjectDoc | null =>
  lp.project
    ? {
        name: lp.name,
        project: lp.project,
        notes: lp.notes ?? emptyEvents(),
        drums: lp.drums ?? emptyEvents(),
        mpe: lp.mpe ?? emptyEvents(),
        autom: lp.autom ?? emptyAutom(),
      }
    : null;

// ------------------------------------------------------------------ events

/** Which event file a track's notes live in. */
export type EventKind = 'notes' | 'drums' | 'mpe';
export const eventKind = (t: Track): EventKind => (t.type === 2 ? 'drums' : t.type === 1 ? 'mpe' : 'notes');

export const getEvents = <E>(f: EventFile<E>, track: number, pattern: number): E[] =>
  f.tracks.find((t) => t.track === track)?.patterns.find((p) => p.pattern === pattern)?.events ?? [];

/**
 * Replace one pattern's events. Keeps the file sparse and ordered, as the device
 * writes it: only tracks and patterns that hold events, in index order, events
 * sorted by position (stable, so duplicates keep their order).
 */
export const setEvents = <E extends { position: number }>(f: EventFile<E>, track: number, pattern: number, events: E[]): void => {
  const sorted = events.map((e, i) => [e, i] as const).sort((a, b) => a[0].position - b[0].position || a[1] - b[1]).map(([e]) => e);
  let t = f.tracks.find((x) => x.track === track);
  if (!t) {
    if (!sorted.length) return;
    t = { track, patterns: [] };
    f.tracks.push(t);
    f.tracks.sort((a, b) => a.track - b.track);
  }
  const i = t.patterns.findIndex((p) => p.pattern === pattern);
  if (!sorted.length) {
    if (i >= 0) t.patterns.splice(i, 1);
    if (!t.patterns.length) f.tracks.splice(f.tracks.indexOf(t), 1);
    return;
  }
  if (i >= 0) t.patterns[i].events = sorted;
  else {
    t.patterns.push({ pattern, events: sorted });
    t.patterns.sort((a, b) => a.pattern - b.pattern);
  }
};

/** Write decoded fields into a payload, leaving every other bit (padding included) alone. */
export const encodePayload = (base: Uint8Array, d: Partial<DecodedPayload>): Uint8Array => {
  const b = base.slice();
  if (d.selected !== undefined) b[0] = (b[0] & ~1) | (d.selected ? 1 : 0);
  if (d.pitch !== undefined) b[1] = (b[1] & 0x80) | (clamp(d.pitch, 0, 127) & 0x7f);
  if (d.disabled !== undefined) b[1] = (b[1] & 0x7f) | (d.disabled ? 0x80 : 0);
  if (d.velocity !== undefined) b[2] = clamp(d.velocity, 1, 127);
  if (d.releaseVelocity !== undefined) b[3] = clamp(d.releaseVelocity, 0, 127);
  if (d.laneOrPad !== undefined) b[4] = clamp(d.laneOrPad, 0, 255);
  if (d.chance !== undefined) b[5] = clamp(d.chance, 0, 100);
  if (d.math !== undefined) b[6] = clamp(d.math, 0, 68);
  if (d.roll !== undefined) b[7] = clamp(d.roll, 0, 10);
  if (d.length !== undefined) {
    const l = clamp(d.length, 1, 0xffff);
    b[8] = l & 0xff;
    b[9] = l >> 8;
  }
  return b;
};

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.round(v)));

export interface NewNote {
  position: number;
  pitch?: number;
  velocity?: number;
  length?: number;
  chance?: number;
  math?: number;
  roll?: number;
  lane?: number; // drum lane index
}

/** A note as the device creates one by hand: chance 100, no Math, no Roll. */
export const newNote = (track: Track, n: NewNote): NoteEvent => {
  const drum = track.type === 2;
  const base = new Uint8Array(10);
  base[3] = drum ? 100 : 0; // drum hits carry release velocity 100 (FORMAT §6)
  return {
    position: clamp(n.position, 0, 0xffff),
    payload: {
      raw: encodePayload(base, {
        pitch: drum ? 0 : n.pitch ?? 60,
        velocity: n.velocity ?? (track.newVelocity || 100),
        length: n.length ?? (track.newNoteLength || TICKS_PER_STEP),
        chance: n.chance ?? 100,
        math: n.math ?? MATH_OFF,
        roll: n.roll ?? 0,
        laneOrPad: drum ? n.lane ?? 7 : 0,
      }),
    },
  };
};

/** An MPE note with the three one-point curves a hand-placed note gets (FORMAT §6). */
export const newMpeNote = (track: Track, n: NewNote): MpeEvent => ({
  ...newNote(track, n),
  curves: [8192, 110, 64].map((value) => ({ u_flag: 0, points: [{ position: 0, value }] })),
});

export const patternTicks = (track: Track, pattern: number): number =>
  (track.patterns[pattern]?.length ?? 16) * TICKS_PER_STEP;

// ------------------------------------------------------------------ automation

export const emptyPointList = (): PointList => ({ u_a: 0, flag: 1, u_b: 0, u_c: 4, points: [] });

/** A CC target (`16 31`, type 0, CC number in byte 5). */
export const ccTarget = (cc: number): Target => {
  const bytes = new Uint8Array(8);
  bytes[5] = cc;
  return { bytes };
};

export const sameTarget = (a: Target, b: Target): boolean => hex(a.bytes) === hex(b.bytes);

export const automLanes = (f: AutomFile, track: number): AutomationLane[] => f.tracks.find((t) => t.track === track)?.lanes ?? [];

export const addAutomLane = (f: AutomFile, track: number, target: Target, defaultValue: number | null): AutomationLane => {
  let t = f.tracks.find((x) => x.track === track);
  if (!t) {
    t = { track, lanes: [] };
    f.tracks.push(t);
    f.tracks.sort((a, b) => a.track - b.track);
  }
  const lane: AutomationLane = {
    target,
    defaultValue,
    patterns: Array.from({ length: 17 }, emptyPointList),
    rowSnap: null,
  };
  t.lanes.push(lane);
  return lane;
};

export const removeAutomLane = (f: AutomFile, track: number, index: number): void => {
  const t = f.tracks.find((x) => x.track === track);
  if (!t) return;
  t.lanes.splice(index, 1);
  if (!t.lanes.length) f.tracks.splice(f.tracks.indexOf(t), 1);
};

/** Value range of an automation target. */
export const targetRange = (t: Target): [number, number] => {
  switch (t.bytes[0]) {
    case 0x06:
      return [0, 16383]; // pitch bend, centre 8192
    case 0x03:
    case 0x0a:
      return [0, 0xffff]; // FX parameter / mod target: raw
    default:
      return [0, 127];
  }
};

// ------------------------------------------------------------------ routing

export const outputChoiceIndex = (t: Track): number =>
  OUTPUT_CHOICES.findIndex((c) =>
    t.output.outType === 0
      ? c.outType === 0 && c.portKind === t.output.port?.kind && (c.portKind !== 0 ? true : c.portIndex === t.output.port?.index)
      : c.outType === t.output.outType && c.cv === t.output.u_cvIndex,
  );

/** Set a track's output. USB keeps its cable number; DIN uses the port letter. */
export const setOutputChoice = (t: Track, index: number): void => {
  const c = OUTPUT_CHOICES[index];
  if (!c) return;
  if (c.outType === 0) {
    const keepCable = t.output.outType === 0 && t.output.port && t.output.port.kind === c.portKind && c.portKind !== 0;
    t.output.outType = 0;
    t.output.port = { kind: c.portKind!, index: keepCable ? t.output.port!.index : c.portIndex! };
    t.output.u_cvIndex = 0;
    t.output.u_portCode = 0x0f00; // every MIDI output seen, including device-made ones
  } else {
    t.output.outType = c.outType;
    t.output.port = null;
    t.output.u_cvIndex = c.cv!;
    t.output.u_portCode = 0;
  }
};

export const inputChoiceIndex = (t: Track): number =>
  INPUT_CHOICES.findIndex((c) =>
    t.input.mode === 2
      ? c.mode === 2 && c.portKind === t.input.port?.kind && (c.portKind !== 0 ? true : c.portIndex === t.input.port?.index)
      : c.mode === t.input.mode,
  );

export const setInputChoice = (t: Track, index: number): void => {
  const c = INPUT_CHOICES[index];
  if (!c) return;
  if (c.mode === 2) {
    const keepCable = t.input.mode === 2 && t.input.port && t.input.port.kind === c.portKind && c.portKind !== 0;
    t.input.port = { kind: c.portKind!, index: keepCable ? t.input.port!.index : c.portIndex! };
  } else t.input.port = null;
  t.input.mode = c.mode;
};

// ------------------------------------------------------------------ save

export const PROJECT_FILE_NAMES = ['project.dat', 'notes.dat', 'drums.dat', 'mpe.dat', 'autom.dat'] as const;

export class SaveError extends Error {}

/**
 * Serialise a project. Each file is read back and must give the same model and the
 * same bytes again, so a file is never emitted that the codec doesn't fully understand.
 */
export const serializeDoc = (d: ProjectDoc): Record<string, Uint8Array> => {
  const out: Record<string, Uint8Array> = {
    'project.dat': writeProject(d.project),
    'notes.dat': writeNotes(d.notes),
    'drums.dat': writeDrums(d.drums),
    'mpe.dat': writeMpe(d.mpe),
    'autom.dat': writeAutom(d.autom),
  };
  const check = <T>(name: string, model: T, read: (b: Uint8Array) => T, write: (m: T) => Uint8Array) => {
    let again: T;
    try {
      again = read(out[name]);
    } catch (e) {
      throw new SaveError(`${name}: the written file doesn't read back (${String(e)})`);
    }
    const changes = diff(model, again);
    if (changes.length) throw new SaveError(`${name}: reads back differently at ${changes[0].path}`);
    if (hex(write(again)) !== hex(out[name])) throw new SaveError(`${name}: not stable on a second write`);
  };
  check('project.dat', d.project, readProject, writeProject);
  check('notes.dat', d.notes, readNotes, writeNotes);
  check('drums.dat', d.drums, readDrums, writeDrums);
  check('mpe.dat', d.mpe, readMpe, writeMpe);
  check('autom.dat', d.autom, readAutom, writeAutom);
  return out;
};

/**
 * Project folder names: the device's name editor offers `A–Z 0–9 _ - +` and SPACE
 * (firmware string at 0x08189220; seen on the emulated device). 16 characters is the
 * longest name seen, not a known limit.
 */
export const PROJECT_NAME_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-+ ';
export const PROJECT_NAME_MAX = 16;
export const validProjectName = (n: string): boolean => /^[A-Z0-9_+-][A-Z0-9_+ -]{0,15}$/.test(n) && !n.endsWith(' ');
