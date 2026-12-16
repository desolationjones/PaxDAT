#!/usr/bin/env python3
"""Dump a Standard MIDI File as text, one event per line (no dependencies).

usage: python3 tools/midi_dump.py file.mid [--json]

Each line: track, absolute tick, beat (ticks / PPQ, 1-based), channel and event.
Used to check what the Hapax's MIDI-file exporter writes (docs/FORMAT.md).
"""
import json
import struct
import sys

NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
META = {0x00: 'seq-number', 0x01: 'text', 0x02: 'copyright', 0x03: 'track-name', 0x04: 'instrument',
        0x05: 'lyric', 0x06: 'marker', 0x07: 'cue', 0x20: 'channel-prefix', 0x21: 'port',
        0x2F: 'end-of-track', 0x51: 'tempo', 0x54: 'smpte-offset', 0x58: 'time-signature',
        0x59: 'key-signature', 0x7F: 'sequencer-specific'}


def note_name(n):
    """Hapax naming: C0 = 0, so 60 = C5."""
    return f'{NOTE_NAMES[n % 12]}{n // 12}'


def read_vlq(d, i):
    v = 0
    while True:
        b = d[i]
        i += 1
        v = (v << 7) | (b & 0x7F)
        if not b & 0x80:
            return v, i


def parse(data):
    if data[:4] != b'MThd':
        raise ValueError('not a MIDI file')
    hlen, fmt, ntrks, division = struct.unpack('>IHHH', data[4:14])
    pos = 8 + hlen
    tracks = []
    while pos < len(data) and len(tracks) < ntrks:
        cid, clen = data[pos:pos + 4], struct.unpack('>I', data[pos + 4:pos + 8])[0]
        chunk = data[pos + 8:pos + 8 + clen]
        pos += 8 + clen
        if cid != b'MTrk':
            continue
        events, i, tick, running = [], 0, 0, None
        while i < len(chunk):
            delta, i = read_vlq(chunk, i)
            tick += delta
            status = chunk[i]
            if status & 0x80:
                i += 1
            else:
                status = running
            if status == 0xFF:
                mtype = chunk[i]
                mlen, i = read_vlq(chunk, i + 1)
                body = chunk[i:i + mlen]
                i += mlen
                e = {'tick': tick, 'type': META.get(mtype, f'meta-{mtype:02x}')}
                if mtype == 0x51:
                    us = int.from_bytes(body, 'big')
                    e['bpm'] = round(60_000_000 / us, 3)
                elif mtype == 0x58:
                    e['signature'] = f'{body[0]}/{2 ** body[1]}'
                elif mtype in (0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07):
                    e['text'] = body.decode('latin-1')
                elif body:
                    e['data'] = body.hex(' ')
                events.append(e)
            elif status in (0xF0, 0xF7):
                slen, i = read_vlq(chunk, i)
                events.append({'tick': tick, 'type': 'sysex', 'data': chunk[i:i + slen].hex(' ')})
                i += slen
            else:
                running = status
                kind, ch = status & 0xF0, status & 0x0F
                n = 1 if kind in (0xC0, 0xD0) else 2
                a = chunk[i:i + n]
                i += n
                e = {'tick': tick, 'ch': ch + 1}
                if kind == 0x90 and a[1] > 0:
                    e.update(type='note-on', note=a[0], name=note_name(a[0]), vel=a[1])
                elif kind in (0x80, 0x90):
                    e.update(type='note-off', note=a[0], name=note_name(a[0]), vel=a[1])
                elif kind == 0xA0:
                    e.update(type='poly-aftertouch', note=a[0], value=a[1])
                elif kind == 0xB0:
                    e.update(type='cc', cc=a[0], value=a[1])
                elif kind == 0xC0:
                    e.update(type='program', value=a[0])
                elif kind == 0xD0:
                    e.update(type='aftertouch', value=a[0])
                elif kind == 0xE0:
                    e.update(type='pitch-bend', value=a[0] | (a[1] << 7))
                events.append(e)
        tracks.append(events)
    return {'format': fmt, 'ppq': division, 'tracks': tracks}


def main():
    path = sys.argv[1]
    m = parse(open(path, 'rb').read())
    if '--json' in sys.argv:
        print(json.dumps(m, indent=1))
        return
    ppq = m['ppq']
    print(f'format {m["format"]}, {len(m["tracks"])} track(s), {ppq} ticks per quarter')
    for t, events in enumerate(m['tracks']):
        print(f'-- track {t + 1}: {len(events)} events')
        for e in events:
            rest = {k: v for k, v in e.items() if k not in ('tick', 'type', 'ch')}
            ch = f'ch{e["ch"]:<2}' if 'ch' in e else '    '
            fields = ' '.join(f'{k}={v}' for k, v in rest.items())
            print(f'{e["tick"]:7d}  beat {e["tick"] / ppq + 1:8.3f}  {ch} {e["type"]:<15} {fields}')


if __name__ == '__main__':
    main()
