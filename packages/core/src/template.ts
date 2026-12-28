// A new, empty project exactly as OS 3.22 creates one (proA → NEW → SAVE on the emulated
// device, 2026-12-16). `test/template.test.ts` compares the bytes with that capture.

import { emptyAutom, emptyEvents, type ProjectDoc } from './edit';
import type { FxChain, FxSlot, PatternHeader, Project, Track } from './project';

const noLocks = (): null[] => Array(16).fill(null);

/** The ModMatrix every new track starts with in FX slot 1. */
export const newModMatrix = (): FxSlot => ({
  position: 0,
  type: 0,
  u_hdr: new Uint8Array(3),
  liveOff: 0,
  u_subVersion: 0x31,
  params: [
    ...[1, 2, 3, 4].map((n, idx) => ({ idx, value: 0, liveValue: 0, locks: noLocks(), name: `Mod Depth ${n}` })),
    { idx: 0xff, value: 1, liveValue: 1, locks: noLocks(), name: 'ON/OFF' },
  ],
  modRoutes: Array.from({ length: 4 }, () => ({ source: null, target: null, depth: 1, u_a: 1, u_b: 500 })),
  destination: null,
});

export const newPatternHeader = (index: number): PatternHeader => ({
  index, run: 0, trig: 1, viewNote: 60, length: 16, u_flag6: 0, loopStart: 0, loopEnd: 0xffff,
  pc: 0xff, msb: 0xff, lsb: 0xff, u_flag14: 0, follow1: 0, follow2: 0, u_nibble17: 0, followChance: 100, followLength: 0,
});

/** Default drum lanes, highest first: GM-style names, output notes 48–63. */
export const DEFAULT_DRUM_LANES: readonly [string, number][] = [
  ['COWBELL', 0x37], ['HAND CLAP', 0x36], ['HI TOM', 0x35], ['LOW TOM', 0x34],
  ['OPEN HH', 0x33], ['CLOSE HH', 0x32], ['SNARE', 0x31], ['KICK', 0x30],
  ['D8', 0x3f], ['D7', 0x3e], ['D6', 0x3d], ['D5', 0x3c], ['D4', 0x3b], ['D3', 0x3a], ['D2', 0x39], ['D1', 0x38],
];

const newFxChain = (leader: boolean): FxChain => ({
  // track 16 carries the TR16 TRSP mode in its chain head (FORMAT §3.3)
  headClass: leader ? 0x13 : 0x14,
  headVersion: leader ? 2 : 1,
  headValue: leader ? 0 : 1,
  slots: [newModMatrix(), null, null, null, null, null, null, null],
  ccKnobs: Array(8).fill(null),
  quantize: 0,
  strength: 100,
});

export const newTrack = (i: number): Track => ({
  version: 19,
  type: 0,
  output: { channel: i, outType: 0, port: { kind: 0, index: 0 }, u_portCode: 0x0f00, u_cvIndex: 0 },
  input: { channel: 0, u_modeA: 2, u_portA: { kind: 2, index: 0 }, mode: 1, port: null },
  f_0x18: 60, f_0x19: 0, f_0x1a: 0, f_0x1b: 3, f_0x1d: 0, f_0x1c: 100, f_0x1e: 127, f_0x2b: 64,
  lastMicroTime: 0, newNoteLength: 48, newVelocity: 100, newChance: 100, newMath: 23, newRoll: 0,
  elasticity: 10000, f_0x14: 0, indexAgain: i, monoEdit: 0, name: null, f_0x4a: 4, u_0x284: 0, u_0x280: 0,
  instrumentFile: null, pScale: 1, pTrsp: 0, u_0x289: 0,
  patterns: Array.from({ length: 16 }, (_, p) => newPatternHeader(p)),
  fx: newFxChain(i === 15),
  lanes: DEFAULT_DRUM_LANES.map(([name, note]) => ({ name, record: Uint8Array.of(note, 0, 0, 0, 0, 0, 0) })),
  u_laneTail: 0,
  u_1f: { a: 0, b: 0 },
  u_2a: Array(8).fill(0),
  aftr: 0,
});

export const newProject = (): Project => ({
  tempoX10: 1300,
  pScaleMode: 0,
  key: 0,
  scale: 1,
  signatureUpper: 4,
  signatureLowerIndex: 2,
  pQuant: 0,
  u_global11: 3,
  u_global12: 0,
  tracks: Array.from({ length: 16 }, (_, i) => newTrack(i)),
  trackOrder: Array.from({ length: 16 }, (_, i) => i),
  sections: [],
  song: [],
  lfos: Array.from({ length: 2 }, () => ({ wave: 0, sync: 1, rate: 60, u_3: 10, phase: 0, level: 50 })),
  u_25: Array.from({ length: 16 }, () => []),
  u_perTrack: Array(16).fill(0),
  mpePorts: [],
});

export const newDoc = (name: string): ProjectDoc => ({
  name,
  project: newProject(),
  notes: emptyEvents(),
  drums: emptyEvents(),
  mpe: emptyEvents(),
  autom: emptyAutom(),
});
