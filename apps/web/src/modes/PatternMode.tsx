// Pattern mode: the selected pattern's settings (length, run, trig, follow actions,
// program change) and pattern-level operations: clear, copy to another pattern, double.

import {
  FOLLOW_ACTION, RUN_MODE, TICKS_PER_STEP, TRIG_MODE, decodePayload, eventKind, getEvents, setEvents,
  type NoteEvent, type PatternHeader,
} from '@paxdat/core';
import { useState } from 'react';
import { Encoder, Screen } from '../ui/Encoder';
import { useEditor } from '../session';
import { lengthLabel, setPatternLength } from './patternUtil';

export const PatternMode = ({ track, pattern, setPattern }: { track: number; pattern: number; setPattern: (p: number) => void }) => {
  const { doc, edit } = useEditor();
  const t = doc.project.tracks[track];
  const ph = t.patterns[pattern];
  const kind = eventKind(t);
  const [target, setTarget] = useState((pattern + 1) % 16);
  const ep = (fn: (p: PatternHeader) => void) => edit((d) => fn(d.project.tracks[track].patterns[pattern]));
  const byte = (v: number) => (v === 0xff ? -1 : v);
  const count = (p: number) => getEvents(doc[kind], track, p).length;
  const lanes = doc.autom.tracks.find((x) => x.track === track)?.lanes ?? [];

  return (
    <div className="mode">
      <Screen title={`TRACK ${track + 1} · PATTERN ${pattern + 1}`}>
        <Encoder
          label="LENGTH" value={ph.length} min={1} max={1023} coarse={16} defaultValue={16}
          format={(v) => [String(v), lengthLabel(v)]} onChange={(v) => ep((p) => setPatternLength(p, v))}
        />
        <Encoder
          label="RUN" value={ph.run} min={0} max={RUN_MODE.length - 1} options={RUN_MODE}
          format={(v) => (v ? RUN_MODE[v] : ['→', 'FORWARD'])} defaultValue={0} onChange={(v) => ep((p) => void (p.run = v))}
        />
        <Encoder
          label="TRIG" value={ph.trig} min={0} max={1} options={TRIG_MODE} format={(v) => TRIG_MODE[v]} defaultValue={1}
          onChange={(v) => ep((p) => void (p.trig = v))}
        />
        <Encoder
          label="PC / MSB / LSB" value={byte(ph.pc)} min={-1} max={127} defaultValue={-1}
          format={(v) => [v < 0 ? '––' : String(v + 1), `MSB ${ph.msb === 0xff ? '––' : ph.msb} LSB ${ph.lsb === 0xff ? '––' : ph.lsb}`]}
          onChange={(v) => ep((p) => void (p.pc = v < 0 ? 0xff : v))}
          title="Program change sent when the pattern starts"
        />
        <Encoder
          label="FOLLOW 1" value={ph.follow1} min={0} max={FOLLOW_ACTION.length - 1} options={FOLLOW_ACTION}
          format={(v) => FOLLOW_ACTION[v] ?? `#${v}`} defaultValue={0} onChange={(v) => ep((p) => void (p.follow1 = v))}
          title="Follow action (meaning from the manual; check on the device)"
        />
        <Encoder
          label="FOLLOW 2" value={ph.follow2} min={0} max={FOLLOW_ACTION.length - 1} options={FOLLOW_ACTION}
          format={(v) => FOLLOW_ACTION[v] ?? `#${v}`} defaultValue={0} onChange={(v) => ep((p) => void (p.follow2 = v))}
        />
        <Encoder
          label="FOLLOW %" value={ph.followChance} min={0} max={100} defaultValue={100}
          format={(v) => [`${v}`, '% FOLLOW 1']} onChange={(v) => ep((p) => void (p.followChance = v))}
        />
        <Encoder
          label="FOLLOW LEN" value={ph.followLength} min={0} max={1023} coarse={16} defaultValue={0}
          format={(v) => (v ? [String(v), 'STEPS'] : ['––', 'PATTERN'])} onChange={(v) => ep((p) => void (p.followLength = v))}
        />
      </Screen>
      <div className="row-cells">
        <Encoder
          label="BANK MSB" value={byte(ph.msb)} min={-1} max={127} defaultValue={-1}
          format={(v) => (v < 0 ? '––' : String(v))} onChange={(v) => ep((p) => void (p.msb = v < 0 ? 0xff : v))}
        />
        <Encoder
          label="BANK LSB" value={byte(ph.lsb)} min={-1} max={127} defaultValue={-1}
          format={(v) => (v < 0 ? '––' : String(v))} onChange={(v) => ep((p) => void (p.lsb = v < 0 ? 0xff : v))}
        />
      </div>

      <div className="panel">
        <h3>Pattern {pattern + 1}</h3>
        <p>
          {count(pattern)} note(s) · {lanes.filter((l) => l.patterns[pattern].points.length).length} automation lane(s) with points
        </p>
        <div className="actions">
          <button
            onClick={() => edit((d) => {
              setEvents(d[kind], track, pattern, []);
              for (const l of d.autom.tracks.find((x) => x.track === track)?.lanes ?? []) l.patterns[pattern].points = [];
            })}
            disabled={!count(pattern) && !lanes.some((l) => l.patterns[pattern].points.length)}
          >
            Clear notes and automation
          </button>
          <button
            onClick={() => edit((d) => {
              const tt = d.project.tracks[track];
              const len = tt.patterns[pattern].length;
              const ticks = len * TICKS_PER_STEP;
              const evs = getEvents<NoteEvent>(d[kind], track, pattern);
              setEvents(d[kind], track, pattern, [...evs, ...evs.filter((e) => e.position < ticks).map((e) => structuredClone({ ...e, position: e.position + ticks }))]);
              for (const l of d.autom.tracks.find((x) => x.track === track)?.lanes ?? []) {
                const pts = l.patterns[pattern].points;
                l.patterns[pattern].points = [...pts, ...pts.filter((p) => p.position < ticks).map((p) => ({ ...p, position: p.position + ticks }))];
              }
              setPatternLength(tt.patterns[pattern], Math.min(1023, len * 2));
            })}
            disabled={ph.length * 2 > 1023}
            title="Double the length and repeat the content, like the device's ×2"
          >
            Double (×2)
          </button>
        </div>
        <div className="actions">
          <span>Copy to pattern</span>
          <select value={target} onChange={(e) => setTarget(Number(e.target.value))}>
            {Array.from({ length: 16 }, (_, i) => (
              <option key={i} value={i} disabled={i === pattern}>
                {i + 1}{count(i) ? ` (${count(i)} notes)` : ''}
              </option>
            ))}
          </select>
          <button
            disabled={target === pattern}
            onClick={() => {
              edit((d) => {
                const tt = d.project.tracks[track];
                setEvents(d[kind], track, target, structuredClone(getEvents<NoteEvent>(d[kind], track, pattern)));
                const { index } = tt.patterns[target];
                tt.patterns[target] = { ...structuredClone(tt.patterns[pattern]), index };
                for (const l of d.autom.tracks.find((x) => x.track === track)?.lanes ?? []) {
                  l.patterns[target] = structuredClone(l.patterns[pattern]);
                }
                // per-pattern FX locks travel with the pattern
                for (const slot of tt.fx.slots) for (const prm of slot?.params ?? []) prm.locks[target] = prm.locks[pattern];
              });
              setPattern(target);
            }}
          >
            Copy (replaces it)
          </button>
        </div>
        <h3>All patterns of track {track + 1}</h3>
        <table className="plist">
          <thead>
            <tr><th>#</th><th>Length</th><th>Run</th><th>Notes</th><th>Highest note end</th></tr>
          </thead>
          <tbody>
            {t.patterns.map((p, i) => {
              const evs = getEvents<NoteEvent>(doc[kind], track, i);
              const last = evs.reduce((m, e) => Math.max(m, e.position + decodePayload(e.payload).length), 0);
              return (
                <tr key={i} className={i === pattern ? 'active' : ''} onClick={() => setPattern(i)}>
                  <td>{i + 1}</td>
                  <td>{p.length} <span className="muted">{lengthLabel(p.length)}</span></td>
                  <td>{RUN_MODE[p.run] || '→'}</td>
                  <td>{evs.length || ''}</td>
                  <td>{evs.length ? `step ${(last / TICKS_PER_STEP).toFixed(1)}` : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
