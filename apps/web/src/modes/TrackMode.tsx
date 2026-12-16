// Track settings: the device's "hold track" page, the 2ND + track page, Live mode
// settings, new-note defaults and drum lanes.

import {
  INPUT_CHANNEL_ALL, INPUT_CHOICES, applyInstrumentDef, checkInstrumentDef, LIVE_PLAY, MATH, OUTPUT_CHOICES, QUANTIZE, ROLL, RUN_MODE, TICKS_PER_STEP,
  TRIG_MODE, inputChoiceIndex, noteName, outputChoiceIndex, setInputChoice, setOutputChoice, trackTypeLabel,
  type ProjectDoc, type Track,
} from '@paxdat/core';
import { useState } from 'react';
import { Encoder, Screen, TextCell } from '../ui/Encoder';
import { useEditor } from '../session';
import { lengthLabel, setPatternLength } from './patternUtil';

type Page = 'settings' | 'second' | 'live' | 'drums';

export const TrackMode = ({ track, pattern }: { track: number; pattern: number }) => {
  const { doc, edit } = useEditor();
  const [page, setPage] = useState<Page>('settings');
  const t = doc.project.tracks[track];
  const ph = t.patterns[pattern];
  const et = (fn: (t: Track, d: ProjectDoc) => void) => edit((d) => fn(d.project.tracks[track], d));
  const outIdx = outputChoiceIndex(t);
  const inIdx = inputChoiceIndex(t);
  const midiOut = t.output.outType === 0;
  const usbOut = midiOut && t.output.port?.kind !== 0;
  const portIn = t.input.mode === 2;
  const usbIn = portIn && t.input.port?.kind !== 0;
  const isDrum = t.type === 2;

  return (
    <div className="mode">
      <div className="tabs">
        {([['settings', 'SETTINGS'], ['second', '2ND · TRACK'], ['live', 'LIVE · NEW NOTES'], ['drums', 'DRUM LANES']] as const).map(([k, l]) => (
          <button key={k} className={page === k ? 'active' : ''} onClick={() => setPage(k)} disabled={k === 'drums' && !isDrum}>
            {l}
          </button>
        ))}
      </div>

      {page === 'settings' && (
        <Screen title={`TRACK ${track + 1} · P${pattern + 1}`}>
          <Encoder
            label="PC" value={ph.pc === 0xff ? -1 : ph.pc} min={-1} max={127} defaultValue={-1}
            format={(v) => (v < 0 ? ['––', 'PATTERN'] : [String(v + 1), 'PATTERN'])}
            onChange={(v) => et((t) => void (t.patterns[pattern].pc = v < 0 ? 0xff : v))}
            title="Program change sent when this pattern starts (MSB/LSB in PATTERN mode)"
          />
          <Encoder
            label="TRIG" value={ph.trig} min={0} max={1} options={TRIG_MODE} format={(v) => TRIG_MODE[v]} defaultValue={1}
            onChange={(v) => et((t) => void (t.patterns[pattern].trig = v))}
          />
          <Encoder
            label="OUTPUT" value={outIdx} min={0} max={OUTPUT_CHOICES.length - 1}
            options={OUTPUT_CHOICES.map((c) => c.label)}
            format={(v) => splitLabel(OUTPUT_CHOICES[v]?.label ?? '?')}
            onChange={(v) => et((t) => setOutputChoice(t, v))}
          />
          <Encoder
            label="CHANNEL" value={t.output.channel} min={0} max={15} blank={!midiOut}
            format={(v) => String(v + 1).padStart(2, '0')} defaultValue={track}
            onChange={(v) => et((t) => void (t.output.channel = v))}
          />
          <Encoder
            label="LENGTH" value={ph.length} min={1} max={1023} coarse={16} defaultValue={16}
            format={(v) => [String(v), lengthLabel(v)]}
            onChange={(v) => et((t) => setPatternLength(t.patterns[pattern], v))}
          />
          <Encoder
            label="RUN" value={ph.run} min={0} max={RUN_MODE.length - 1} options={RUN_MODE}
            format={(v) => (v ? RUN_MODE[v] : ['→', 'FORWARD'])} defaultValue={0}
            onChange={(v) => et((t) => void (t.patterns[pattern].run = v))}
          />
          <Encoder
            label="INPUT" value={inIdx} min={0} max={INPUT_CHOICES.length - 1}
            options={INPUT_CHOICES.map((c) => c.label)}
            format={(v) => splitLabel(INPUT_CHOICES[v]?.label ?? '?')}
            onChange={(v) => et((t) => setInputChoice(t, v))}
            title="ALL ACTIVE listens only while this track is the active one; a port listens always"
          />
          <Encoder
            label="CHANNEL" value={t.input.channel} min={0} max={INPUT_CHANNEL_ALL} blank={t.input.mode === 0 || t.input.mode === 3}
            format={(v) => (v === INPUT_CHANNEL_ALL ? ['ALL', '1..16'] : String(v + 1).padStart(2, '0'))}
            onChange={(v) => et((t) => void (t.input.channel = v))}
          />
        </Screen>
      )}

      {page === 'second' && (
        <Screen title={`TRACK ${track + 1} · ${trackTypeLabel(t)}`}>
          <TextCell
            label="NAME" value={t.name ?? ''} placeholder={`TRACK ${track + 1}`}
            onChange={(v) => et((t) => void (t.name = v ? v : null))}
          />
          <Encoder
            label="QUANTIZE" value={t.fx.quantize} min={0} max={QUANTIZE.length - 1} options={QUANTIZE}
            format={(v) => QUANTIZE[v]} defaultValue={0}
            onChange={(v) => et((t) => void (t.fx.quantize = v))}
            title="Record quantize for this track"
          />
          <Encoder
            label="STRENGTH" value={t.fx.strength} min={0} max={100} defaultValue={100}
            format={(v) => [`${v}`, '%']} onChange={(v) => et((t) => void (t.fx.strength = v))}
          />
          <Encoder
            label="ELASTICITY" value={t.elasticity} min={0} max={10000} fine={100} coarse={1000} defaultValue={10000}
            format={(v) => [`${(v / 100).toFixed(0)}`, '% TIME']}
            onChange={(v) => et((t) => void (t.elasticity = v))}
          />
          <Encoder
            label="pTRSP" value={t.pTrsp} min={0} max={1} options={['OFF', 'ON']} format={(v) => (v ? 'ON' : 'OFF')}
            defaultValue={0} onChange={(v) => et((t) => void (t.pTrsp = v))} title="Transposed by track 16"
          />
          <Encoder
            label="pSCALE" value={t.pScale} min={0} max={1} options={['OFF', 'ON']} format={(v) => (v ? 'ON' : 'OFF')}
            defaultValue={1} onChange={(v) => et((t) => void (t.pScale = v))} title="Follows the project scale"
          />
          <Encoder
            label="MONO EDIT" value={t.monoEdit & 1} min={0} max={1} options={['OFF', 'ON']} format={(v) => (v ? 'ON' : 'OFF')}
            defaultValue={0} onChange={(v) => et((t) => void (t.monoEdit = (t.monoEdit & ~1) | v))}
          />
          <Encoder
            label={usbOut ? 'OUT CABLE' : usbIn ? 'IN CABLE' : 'USB CABLE'}
            value={usbOut ? t.output.port!.index : usbIn ? t.input.port!.index : 0} min={0} max={15}
            disabled={!usbOut && !usbIn} blank={!usbOut && !usbIn}
            format={(v) => [String(v + 1), 'USB PORT']}
            onChange={(v) => et((t) => {
              if (t.output.outType === 0 && t.output.port && t.output.port.kind !== 0) t.output.port.index = v;
              else if (t.input.mode === 2 && t.input.port && t.input.port.kind !== 0) t.input.port.index = v;
            })}
            title="USB virtual cable (1–16) of the output, or of the input when the output isn't USB"
          />
        </Screen>
      )}

      {page === 'live' && (
        <Screen title={`TRACK ${track + 1} · LIVE MODE AND NEW NOTES`}>
          <Encoder
            label="KEY" value={t.f_0x18} min={0} max={127} coarse={12} defaultValue={60} format={(v) => noteName(v)}
            onChange={(v) => et((t) => void (t.f_0x18 = v))} title="Lowest note of the Live mode pad keyboard"
          />
          <Encoder
            label="PLAY" value={t.f_0x1a} min={0} max={2} options={LIVE_PLAY} format={(v) => LIVE_PLAY[v] ?? `#${v}`}
            defaultValue={0} onChange={(v) => et((t) => void (t.f_0x1a = v))}
            title="HOLD keeps notes on until played again, and ignores note-offs at the track's input"
          />
          <Encoder
            label="VELOCITY" value={t.f_0x1c} min={1} max={127} defaultValue={100}
            format={(v) => [String(v), 'LIVE PADS']} onChange={(v) => et((t) => void (t.f_0x1c = v))}
          />
          <Encoder
            label="NEW LENGTH" value={t.newNoteLength} min={1} max={TICKS_PER_STEP * 64} fine={TICKS_PER_STEP / 4} coarse={TICKS_PER_STEP}
            defaultValue={TICKS_PER_STEP} format={(v) => [ticksLabel(v), 'NEW NOTES']}
            onChange={(v) => et((t) => void (t.newNoteLength = v))}
          />
          <Encoder
            label="NEW VELO" value={t.newVelocity} min={1} max={127} defaultValue={100}
            format={(v) => [String(v), 'NEW NOTES']} onChange={(v) => et((t) => void (t.newVelocity = v))}
          />
          <Encoder
            label="NEW CHANCE" value={t.newChance} min={0} max={100} defaultValue={100}
            format={(v) => [`${v}`, '%']} onChange={(v) => et((t) => void (t.newChance = v))}
          />
          <Encoder
            label="NEW MATH" value={t.newMath} min={0} max={MATH.length - 1} options={MATH.map((m) => m || '––')}
            defaultValue={23} format={(v) => MATH[v] || '––'} onChange={(v) => et((t) => void (t.newMath = v))}
          />
          <Encoder
            label="NEW ROLL" value={t.newRoll} min={0} max={ROLL.length - 1} options={ROLL.map((r) => r || '––')}
            defaultValue={0} format={(v) => ROLL[v] || '––'} onChange={(v) => et((t) => void (t.newRoll = v))}
          />
        </Screen>
      )}

      {page === 'drums' && isDrum && (
        <div className="panel">
          <h3>Drum lanes</h3>
          <p className="muted small">Rows as on the pads: row 1 at the bottom. The OUT NOTE is the note each lane sends.</p>
          <table className="lanes">
            <thead>
              <tr><th>Row</th><th>Name</th><th>Out note</th></tr>
            </thead>
            <tbody>
              {laneOrder.map((li) => (
                <tr key={li}>
                  <td>{li < 8 ? 8 - li : 24 - li}</td>
                  <td>
                    <input
                      className="mono"
                      value={t.lanes[li].name}
                      maxLength={16}
                      onChange={(e) => et((t) => void (t.lanes[li].name = e.target.value.toUpperCase()))}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      min={0}
                      max={127}
                      value={t.lanes[li].record[0]}
                      onChange={(e) => et((t) => void (t.lanes[li].record[0] = Math.max(0, Math.min(127, Number(e.target.value)))))}
                    />{' '}
                    <span className="muted">{noteName(t.lanes[li].record[0])}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <TrackInfo track={track} />
    </div>
  );
};

/** Lane indexes from row 1 (bottom of page 1) upwards: 7…0, then 15…8. */
const laneOrder = [7, 6, 5, 4, 3, 2, 1, 0, 15, 14, 13, 12, 11, 10, 9, 8];

const splitLabel = (l: string): [string, string] => {
  if (l.startsWith('MIDI ')) return [l.slice(5), 'MIDI'];
  if (l.startsWith('USB ')) return ['USB', l.slice(4)];
  if (l.startsWith('CV/GATE ')) return [`CV ${l.slice(8)}`, '/GATE'];
  if (l === 'ALL ACTIVE') return ['ALL', 'ACTIVE'];
  return [l, ''];
};

export const ticksLabel = (v: number): string => {
  const steps = v / TICKS_PER_STEP;
  return Number.isInteger(steps) ? `${steps} st` : `${steps.toFixed(2)} st`;
};

const TrackInfo = ({ track }: { track: number }) => {
  const { doc, edit, session } = useEditor();
  const t = doc.project.tracks[track];
  const [pick, setPick] = useState(0);
  const [notes, setNotes] = useState<string[] | null>(null);
  const defs = session.instruments;
  const chosen = defs[pick];
  const problems = chosen ? checkInstrumentDef(chosen.text) : [];
  return (
    <div className="panel">
      <h3>Track {track + 1}</h3>
      <dl className="facts">
        <dt>Type</dt>
        <dd>{trackTypeLabel(t)} <span className="muted small">(change the type on the device: notes live in a different file per type)</span></dd>
        <dt>Instrument</dt>
        <dd>
          <span className="mono">{t.instrumentFile ?? '––'}</span>{' '}
          {t.instrumentFile && (
            <button className="small" onClick={() => edit((d) => void (d.project.tracks[track].instrumentFile = null))} title="Forget the definition (keeps the name, routing and lanes)">
              Clear
            </button>
          )}
        </dd>
        <dt>Apply</dt>
        <dd>
          {defs.length ? (
            <>
              <select value={pick} onChange={(e) => { setPick(Number(e.target.value)); setNotes(null); }}>
                {defs.map((i, k) => (
                  <option key={i.path} value={k}>{i.name}</option>
                ))}
              </select>{' '}
              <button
                disabled={!chosen || problems.length > 0}
                onClick={() => {
                  let out: string[] = [];
                  edit((d) => void (out = applyInstrumentDef(d, track, chosen.name, chosen.def)));
                  setNotes(out);
                }}
              >
                Apply to track {track + 1}
              </button>{' '}
              <span className="muted small">
                Like loading it with 2ND + track → INSTRUM: name, output and input, drum lanes, the 8 knobs, automation lanes.
              </span>
              {problems.length > 0 && <div className="warn small">{chosen.name} has syntax problems (DEVICE mode): the device would refuse it.</div>}
              {notes && (notes.length ? <ul className="issues">{notes.map((n, i) => <li key={i} className="warning">{n}</li>)}</ul> : <div className="ok small">Applied.</div>)}
            </>
          ) : (
            <span className="muted">No instrument definitions in the opened folder (add one in DEVICE mode).</span>
          )}
        </dd>
      </dl>
    </div>
  );
};
