// Editing helpers, the new-project template and the zip writer. These don't need the
// local samples, except the byte comparison with the device's own new project.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  INPUT_CHOICES, OUTPUT_CHOICES, decodePayload, encodePayload, getEvents, hex, inputChoiceIndex, newDoc, newNote,
  newProject, outputChoiceIndex, readProject, serializeDoc, setEvents, setInputChoice, setOutputChoice, validProjectName,
  validateDoc, writeProject, zip, type NoteEvent,
} from '../src';

const CAPTURE = resolve(__dirname, '../../../re-work/captures/new-project/project.dat');

describe('new project template', () => {
  it('writes and reads back', () => {
    const bytes = writeProject(newProject());
    expect(hex(writeProject(readProject(bytes)))).toBe(hex(bytes));
  });
  it.skipIf(!existsSync(CAPTURE))('matches the project OS 3.22 creates, byte for byte', () => {
    expect(hex(writeProject(newProject()))).toBe(hex(new Uint8Array(readFileSync(CAPTURE))));
  });
  it('validates clean and serialises', () => {
    const d = newDoc('NEW PROJECT');
    expect(validateDoc(d)).toEqual([]);
    const files = serializeDoc(d);
    expect(Object.keys(files).sort()).toEqual(['autom.dat', 'drums.dat', 'mpe.dat', 'notes.dat', 'project.dat']);
    expect(files['notes.dat'].length).toBe(3); // tag + empty track count, as the device writes it
  });
});

describe('LFO effect', () => {
  const withLfo = (destination: Uint8Array | null) => {
    const p = newProject();
    p.tracks[3].fx.slots[1] = {
      position: 1, type: 6, u_hdr: new Uint8Array(3), liveOff: 0, u_subVersion: 0x31, modRoutes: [],
      params: [{ idx: 0xff, value: 1, liveValue: 1, locks: Array(16).fill(null), name: 'ON/OFF' }],
      destination: destination && { bytes: destination },
    };
    return readProject(writeProject(p));
  };
  it('keeps its destination, and the knobs after it', () => {
    const cv2 = Uint8Array.of(2, 0, 0, 0, 2, 0, 0, 0);
    const p = withLfo(cv2);
    expect(hex(p.tracks[3].fx.slots[1]!.destination!.bytes)).toBe(hex(cv2));
    expect(p.tracks[3].fx.ccKnobs).toEqual(Array(8).fill(null));
  });
  it('reads an LFO without a destination', () => {
    expect(withLfo(null).tracks[3].fx.slots[1]!.destination).toBeNull();
  });
});

describe('events', () => {
  it('keeps files sparse and sorted', () => {
    const d = newDoc('X');
    const t = d.project.tracks[2];
    setEvents(d.notes, 5, 3, [newNote(t, { position: 96 }), newNote(t, { position: 0 })]);
    setEvents(d.notes, 2, 0, [newNote(t, { position: 48 })]);
    expect(d.notes.tracks.map((x) => x.track)).toEqual([2, 5]);
    expect(getEvents<NoteEvent>(d.notes, 5, 3).map((e) => e.position)).toEqual([0, 96]);
    setEvents(d.notes, 5, 3, []);
    expect(d.notes.tracks.map((x) => x.track)).toEqual([2]);
    expect(() => serializeDoc(d)).not.toThrow();
  });
  it('edits payload fields without touching padding bits', () => {
    const raw = Uint8Array.from([0x94, 0x80 | 60, 100, 0xb0, 0x60, 100, 23, 0, 48, 0]);
    const out = encodePayload(raw, { pitch: 72, velocity: 90, length: 300 });
    const d = decodePayload({ raw: out });
    expect([d.pitch, d.disabled, d.velocity, d.length]).toEqual([72, true, 90, 300]);
    expect([out[0], out[3], out[4]]).toEqual([0x94, 0xb0, 0x60]);
  });
  it('creates drum hits on a lane', () => {
    const t = newProject().tracks[0];
    t.type = 2;
    const d = decodePayload(newNote(t, { position: 0, lane: 6 }).payload);
    expect([d.pitch, d.laneOrPad, d.releaseVelocity, d.chance, d.math]).toEqual([0, 6, 100, 100, 23]);
  });
});

describe('routing', () => {
  it('round-trips every output choice', () => {
    const t = newProject().tracks[0];
    OUTPUT_CHOICES.forEach((_, i) => {
      setOutputChoice(t, i);
      expect(outputChoiceIndex(t)).toBe(i);
    });
    setOutputChoice(t, 8); // CV/GATE 3
    expect([t.output.outType, t.output.u_cvIndex, t.output.port, t.output.u_portCode]).toEqual([1, 2, null, 0]);
  });
  it('round-trips every input choice', () => {
    const t = newProject().tracks[0];
    INPUT_CHOICES.forEach((_, i) => {
      setInputChoice(t, i);
      expect(inputChoiceIndex(t)).toBe(i);
    });
  });
});

describe('names', () => {
  it('follows the device alphabet', () => {
    expect(validProjectName('OT_REDUX-101026C')).toBe(true);
    expect(validProjectName('MY SONG')).toBe(true);
    expect(validProjectName('lower')).toBe(false);
    expect(validProjectName(' LEAD')).toBe(false);
    expect(validProjectName('A'.repeat(17))).toBe(false);
  });
});

describe('zip', () => {
  it('produces an archive other tools read', () => {
    const dir = mkdtempSync(join(tmpdir(), 'paxzip-'));
    const path = join(dir, 'x.zip');
    writeFileSync(path, zip([{ path: 'A/project.dat', data: Uint8Array.of(1, 2, 3) }, { path: 'AUTO.LOAD', data: Uint8Array.of(65, 0) }]));
    const out = execFileSync('python3', ['-I', '-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(sorted(z.namelist()), z.read("A/project.dat").hex())', path]).toString();
    expect(out.trim()).toBe("['A/project.dat', 'AUTO.LOAD'] 010203");
  });
});
