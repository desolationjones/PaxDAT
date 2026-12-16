// Instrument definitions: the syntax check, and applying a definition compared with
// what the emulated device did (captures in re-work/captures/instrument-apply, local).

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyInstrumentDef, checkInstrumentDef, diff, emptyAutom, parseInstrumentDef, readAutom, readProject, type ProjectDoc,
} from '../src';

const CAP = resolve(__dirname, '../../../re-work/captures/instrument-apply');
const have = existsSync(CAP);
const bytes = (f: string) => new Uint8Array(readFileSync(join(CAP, f)));
const text = (f: string) => readFileSync(join(CAP, f), 'utf8');

describe('syntax check', () => {
  it('accepts the documented forms', () => {
    const ok = `VERSION 1\nTRACKNAME MY SYNTH\nTYPE DRUM\nOUTPORT USBD3\nOUTCHAN\nINPORT CVG\nINCHAN ALL\n[DRUMLANES]\n1:36:NULL:48 KICK\n2:NULL:G2:NULL NULL\n[/DRUMLANES]\n[PC]\n1 A 01\n2:0:NULL B\n[/PC]\n[CC]\n74:DEFAULT=64 CUTOFF\n[/CC]\n[NRPN]\n1:2:14 FINE\n[/NRPN]\n[ASSIGN]\n1 CC:74 DEFAULT=10\n2 PB\n3 NULL\n4 NRPN:1:2:7\n[/ASSIGN]\n[AUTOMATION]\nCV:2\n[/AUTOMATION]\n[COMMENT]\nanything: at all\n[/COMMENT]\n`;
    expect(checkInstrumentDef(ok)).toEqual([]);
  });
  it('finds what the device rejects, with line numbers', () => {
    // the emulated device reported "SYNTAX ERROR line 3" for a lane without a NAME
    expect(checkInstrumentDef('VERSION 1\n[DRUMLANES]\n7:NULL:NULL:NULL\n[/DRUMLANES]\n').map((p) => p.line)).toEqual([3]);
    expect(checkInstrumentDef('VERSION 1\nOUTPORT E\n[CC]\n200 X\n[/CC]\n[ASSIGN]\n9 CC:1\n').map((p) => p.line)).toEqual([2, 4, 7, 6]);
  });
  it.skipIf(!have)("accepts Squarp's own files", () => {
    expect(checkInstrumentDef(text('TEO5.txt'))).toEqual([]);
    expect(checkInstrumentDef(text('Elektron_Octatrack.txt'))).toEqual([]);
  });
});

describe.skipIf(!have)('apply, compared with the emulated device', () => {
  const doc = (project: string, autom?: string): ProjectDoc => ({
    name: 'PAXDAT TEST', project: readProject(bytes(project)), notes: { tracks: [] }, drums: { tracks: [] }, mpe: { tracks: [] },
    autom: autom ? readAutom(bytes(autom)) : emptyAutom(),
  });
  const cases: [string, string, string, number, string?, string?][] = [
    ['TEO5.txt', '0-before.project.dat', '1-teo5-track6.project.dat', 5],
    ['Elektron_Octatrack.txt', '1-teo5-track6.project.dat', '2-octatrack-track7.project.dat', 6, '2-octatrack-track7.autom.dat', '2-octatrack-track7.autom.dat'],
    ['PAXTEST.txt', '2-octatrack-track7.project.dat', '3-paxtest-track8.project.dat', 7, '2-octatrack-track7.autom.dat', '3-paxtest-track8.autom.dat'],
  ];
  for (const [def, before, after, track, automBefore, automAfter] of cases) {
    it(`${def} on track ${track + 1}`, () => {
      const d = doc(before, automBefore);
      applyInstrumentDef(d, track, def, parseInstrumentDef(text(def)));
      const want = readProject(bytes(after));
      expect(diff(d.project.tracks[track], want.tracks[track])).toEqual([]);
      if (automAfter) expect(diff(d.autom, readAutom(bytes(automAfter)))).toEqual([]);
    });
  }
});
