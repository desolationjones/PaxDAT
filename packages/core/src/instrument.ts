// Instrument definitions: a syntax check that follows the notes Squarp puts in every
// definition file, and applying a definition to a track the way the device does.
// The device's behaviour was captured on the emulator (2026-12-16): loading a
// definition through 2ND + track → INSTRUM, then saving.

import { addAutomLane, automLanes, sameTarget, type ProjectDoc } from './edit';
import type { InstrumentDef } from './device';
import type { Target } from './project';

export interface DefProblem {
  line: number; // 1-based, as the device reports "SYNTAX ERROR line N"
  message: string;
}

const NAME = /^[A-Za-z0-9 _+-]+$/;
const num = (s: string, lo: number, hi: number) => /^\d+$/.test(s) && +s >= lo && +s <= hi;
const cvOut = /^(CVG|CV|G)([1-4])$/;

const HEADER: Record<string, (v: string) => boolean> = {
  VERSION: (v) => v === '1',
  TRACKNAME: (v) => v === '' || v === 'NULL' || NAME.test(v),
  TYPE: (v) => ['', 'POLY', 'DRUM', 'MPE', 'NULL'].includes(v),
  OUTPORT: (v) => v === '' || /^(A|B|C|D|NULL)$/.test(v) || cvOut.test(v) || /^USB[DH]([1-9]|1[0-6])?$/.test(v),
  OUTCHAN: (v) => v === '' || v === 'NULL' || num(v, 1, 16),
  INPORT: (v) => v === '' || /^(NONE|ALLACTIVE|A|B|CVG|NULL)$/.test(v) || /^USB[DH]([1-9]|1[0-6])?$/.test(v),
  INCHAN: (v) => v === '' || v === 'NULL' || v === 'ALL' || num(v, 1, 16),
};

const nul = (s: string, lo: number, hi: number) => s === 'NULL' || num(s, lo, hi);
const nrpn = (s: string) => {
  const m = s.match(/^(\d+):(\d+):(7|14)$/);
  return !!m && num(m[1], 0, 127) && num(m[2], 0, 127);
};

const SECTION_LINE: Record<string, (l: string) => string | null> = {
  DRUMLANES: (l) => {
    const m = l.match(/^(\S+):(\S+):(\S+):(\S+)\s+(.+)$/);
    if (!m) return 'expected ROW:TRIG:CHAN:NOTENUMBER NAME (the NAME, or NULL, is required)';
    const [, row, trig, chan, note, name] = m;
    if (!num(row, 1, 8)) return 'ROW must be 1–8';
    if (!nul(trig, 0, 127)) return 'TRIG must be 0–127 or NULL';
    if (!(chan === 'NULL' || num(chan, 1, 16) || cvOut.test(chan))) return 'CHAN must be 1–16, Gx, CVx, CVGx or NULL';
    if (!nul(note, 0, 127)) return 'NOTENUMBER must be 0–127 or NULL';
    if (name !== 'NULL' && !NAME.test(name)) return 'NAME: letters, digits, space, _ - + only';
    return null;
  },
  PC: (l) => {
    const m = l.match(/^(\S+)\s+(.+)$/);
    if (!m) return 'expected NUMBER NAME';
    const parts = m[1].split(':');
    if (!num(parts[0], 1, 128)) return 'PC must be 1–128';
    if (parts.length === 3 && !(nul(parts[1], 0, 127) && nul(parts[2], 0, 127))) return 'MSB/LSB must be 0–127 or NULL';
    if (parts.length !== 1 && parts.length !== 3) return 'expected PC or PC:MSB:LSB';
    return null;
  },
  CC: (l) => {
    const m = l.match(/^(\d+)(?::DEFAULT=(\d+))?\s+(.+)$/);
    if (!m) return 'expected CC_NUMBER NAME or CC_NUMBER:DEFAULT=xx NAME';
    if (!num(m[1], 0, 127)) return 'CC number must be 0–127';
    if (m[2] !== undefined && !num(m[2], 0, 127)) return 'DEFAULT must be 0–127';
    return null;
  },
  NRPN: (l) => {
    const m = l.match(/^(\d+:\d+:\d+)(?::DEFAULT=(\d+))?\s+(.+)$/);
    if (!m || !nrpn(m[1])) return 'expected MSB:LSB:DEPTH NAME (DEPTH 7 or 14)';
    return null;
  },
  ASSIGN: (l) => {
    const m = l.match(/^(\d+)\s+(\S+)(?:\s+DEFAULT=(\S+))?$/);
    if (!m) return 'expected POT_NUMBER TYPE:VALUE [DEFAULT=x]';
    if (!num(m[1], 1, 8)) return 'POT_NUMBER must be 1–8';
    return assignTarget(m[2]) === undefined ? 'TYPE:VALUE: CC:0–119, PB, AT, CV:1–4, NRPN:MSB:LSB:DEPTH or NULL' : null;
  },
  AUTOMATION: (l) => {
    const t = assignTarget(l);
    return t === undefined || t === null ? 'TYPE:VALUE: CC:0–119, PB, AT, CV:1–4 or NRPN:MSB:LSB:DEPTH' : null;
  },
};

/** Problems in a definition file. An empty list means it follows the documented syntax. */
export const checkInstrumentDef = (text: string): DefProblem[] => {
  const out: DefProblem[] = [];
  let section: string | null = null;
  let sectionLine = 0;
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    const open = raw.match(/^\s*\[([A-Z]+)\]\s*$/);
    const close = raw.match(/^\s*\[\/([A-Z]+)\]\s*$/);
    if (open) {
      if (section) out.push({ line, message: `[${open[1]}] opened inside [${section}]` });
      section = open[1];
      sectionLine = line;
      if (!(section in SECTION_LINE) && section !== 'COMMENT') out.push({ line, message: `unknown section [${section}]` });
      return;
    }
    if (close) {
      if (close[1] !== section) out.push({ line, message: `[/${close[1]}] doesn't close [${section ?? 'nothing'}]` });
      section = null;
      return;
    }
    if (section === 'COMMENT') return;
    const l = raw.replace(/#.*$/, '').trim();
    if (!l) return;
    if (section) {
      const check = SECTION_LINE[section];
      const msg = check ? check(l) : null;
      if (msg) out.push({ line, message: msg });
      return;
    }
    const m = l.match(/^([A-Z]+)\s*(.*)$/);
    if (!m || !(m[1] in HEADER)) out.push({ line, message: `unknown line "${l}"` });
    else if (!HEADER[m[1]](m[2].trim())) out.push({ line, message: `${m[1]}: "${m[2].trim()}" isn't allowed` });
  });
  if (section) out.push({ line: sectionLine, message: `[${section}] is never closed` });
  return out;
};

// ------------------------------------------------------------------ targets

const target = (...b: number[]): Target => {
  const bytes = new Uint8Array(8);
  b.forEach((v, i) => (bytes[i] = v));
  return { bytes };
};

/**
 * A knob or lane target from `TYPE:VALUE` (emulated device): CC = type 0, number in
 * byte 5; PB = 6; AT = 5; CV = 2, jack 1–4 in byte 4; NRPN = 9, byte 4 = MSB×2 +
 * (14-bit), byte 5 = LSB. `null` for NULL, `undefined` when it doesn't parse.
 */
export const assignTarget = (s: string): Target | null | undefined => {
  if (s === 'NULL') return null;
  if (/^PB\b/.test(s)) return target(6);
  if (/^AT\b/.test(s)) return target(5);
  let m = s.match(/^CC:(\d+)$/);
  if (m && num(m[1], 0, 119)) return target(0, 0, 0, 0, 0, +m[1]);
  m = s.match(/^CV:([1-4])$/);
  if (m) return target(2, 0, 0, 0, +m[1]);
  m = s.match(/^NRPN:(\d+):(\d+):(7|14)$/);
  if (m && num(m[1], 0, 127) && num(m[2], 0, 127)) return target(9, 0, 0, 0, (+m[1] << 1) | (m[3] === '14' ? 1 : 0), +m[2]);
  return undefined;
};

/** Default value the device gives a new automation lane of this target type. */
const laneDefault = (t: Target): number | null => ({ 6: 8192, 5: 0, 2: 32768 } as Record<number, number>)[t.bytes[0]] ?? null;

/** CV output code in drum lane records: Gx = 20+x, CVx = 24+x, CVGx = 28+x. */
const laneCvCode = (s: string): number | null => {
  const m = s.match(cvOut);
  return m ? ({ G: 20, CV: 24, CVG: 28 } as Record<string, number>)[m[1]] + +m[2] : null;
};

// ------------------------------------------------------------------ apply

/**
 * Apply a definition to a track, as loading it on the device does: track name, file
 * name, output and input, drum lanes, the 8 assignable knobs, and new automation
 * lanes. Returns what couldn't be applied.
 */
export const applyInstrumentDef = (d: ProjectDoc, track: number, fileName: string, def: InstrumentDef): string[] => {
  const notes: string[] = [];
  const t = d.project.tracks[track];
  const f = def.fields;
  const val = (k: string) => (f[k] ?? '').trim();

  if (val('TRACKNAME') && val('TRACKNAME') !== 'NULL') t.name = val('TRACKNAME');
  t.instrumentFile = fileName.toUpperCase();

  const type = val('TYPE');
  const want = { POLY: 0, MPE: 1, DRUM: 2 }[type];
  if (want !== undefined && want !== t.type) notes.push(`TYPE ${type}: change the track type on the device (PaxDAT keeps notes where they are)`);

  // output
  const op = val('OUTPORT');
  let m: RegExpMatchArray | null;
  if (/^[ABCD]$/.test(op)) {
    t.output = { ...t.output, outType: 0, port: { kind: 0, index: 'ABCD'.indexOf(op) }, u_cvIndex: 0, u_portCode: 0x0f00 };
  } else if ((m = op.match(/^USB([DH])(\d*)$/))) {
    t.output = { ...t.output, outType: 0, port: { kind: m[1] === 'D' ? 1 : 2, index: m[2] ? +m[2] - 1 : 0 }, u_cvIndex: 0, u_portCode: 0x0f00 };
  } else if ((m = op.match(cvOut))) {
    t.output = { ...t.output, outType: { CVG: 1, CV: 2, G: 3 }[m[1]]!, port: null, u_cvIndex: +m[2] - 1, u_portCode: 0 };
  }
  if (num(val('OUTCHAN'), 1, 16)) t.output.channel = +val('OUTCHAN') - 1; // stored even for CV outputs, like the device

  // input
  const ip = val('INPORT');
  const setIn = (mode: number, port: { kind: number; index: number } | null) => {
    t.input.mode = mode;
    t.input.port = port;
  };
  if (ip === 'NONE') setIn(0, null);
  else if (ip === 'ALLACTIVE') setIn(1, null);
  else if (ip === 'CVG') setIn(3, null);
  else if (ip === 'A' || ip === 'B') setIn(2, { kind: 0, index: ip === 'A' ? 0 : 1 });
  else if ((m = ip.match(/^USB([DH])(\d*)$/))) setIn(2, { kind: m[1] === 'D' ? 1 : 2, index: m[2] ? +m[2] - 1 : 0 });
  if (t.input.mode === 2) {
    if (val('INCHAN') === 'ALL') t.input.channel = 16;
    else if (num(val('INCHAN'), 1, 16)) t.input.channel = +val('INCHAN') - 1;
  }

  // drum lanes: ROW 1–8 → lane index 8 − ROW; record [note, ch−1, ch set, cv code, cv set, trig, trig set]
  for (const line of def.sections.DRUMLANES ?? []) {
    const lm = line.match(/^(\d+):(\S+):(\S+):(\S+)\s+(.+)$/);
    if (!lm || !num(lm[1], 1, 8)) continue;
    const [, row, trig, chan, note, name] = lm;
    const lane = t.lanes[8 - +row];
    const r = lane.record.slice();
    if (note !== 'NULL') r[0] = +note;
    r[1] = r[2] = r[3] = r[4] = 0;
    const cv = laneCvCode(chan);
    if (cv !== null) {
      r[3] = cv;
      r[4] = 1;
    } else if (chan !== 'NULL') {
      r[1] = +chan - 1;
      r[2] = 1;
    }
    r[5] = trig === 'NULL' ? 0 : +trig;
    r[6] = trig === 'NULL' ? 0 : 1;
    lane.record = r;
    lane.name = name === 'NULL' ? '' : name;
  }

  // assignable knobs: pots that aren't listed are cleared
  if (def.sections.ASSIGN) {
    const knobs: (Target | null)[] = Array(8).fill(null);
    for (const line of def.sections.ASSIGN) {
      const am = line.match(/^(\d+)\s+(\S+)(?:\s+DEFAULT=(\S+))?$/);
      if (!am || !num(am[1], 1, 8)) continue;
      const tg = assignTarget(am[2]);
      if (!tg) continue;
      if (tg.bytes[0] === 0 && am[3] !== undefined) tg.bytes[6] = 1; // a CC knob with a default
      knobs[+am[1] - 1] = tg;
    }
    t.fx.ccKnobs = knobs;
    if (def.sections.ASSIGN.some((l) => /DEFAULT=/.test(l)) || (def.sections.CC ?? []).some((l) => /DEFAULT=/.test(l))) {
      notes.push('DEFAULT values: PaxDAT doesn\'t store them; load the definition on the device to set them');
    }
  }

  // automation lanes the track doesn't have yet
  for (const line of def.sections.AUTOMATION ?? []) {
    const tg = assignTarget(line);
    if (!tg) continue;
    if (automLanes(d.autom, track).some((l) => sameTarget(l.target, tg))) continue;
    addAutomLane(d.autom, track, tg, laneDefault(tg));
  }
  return notes;
};
