// The two project LFOs (LFO button on the device).

import { LFO_WAVE, type ProjectLfo } from '@paxdat/core';
import { Encoder, Screen } from '../ui/Encoder';
import { useEditor } from '../session';

export const LfoMode = () => {
  const { doc, edit } = useEditor();
  const el = (i: number, fn: (l: ProjectLfo) => void) => edit((d) => fn(d.project.lfos[i]));
  return (
    <div className="mode">
      {doc.project.lfos.map((l, i) => (
        <Screen key={i} title={`LFO ${'AB'[i]}`}>
          <Encoder
            label="WAVE" value={l.wave} min={0} max={LFO_WAVE.length - 1} options={LFO_WAVE} format={(v) => LFO_WAVE[v] ?? `#${v}`}
            defaultValue={0} onChange={(v) => el(i, (x) => void (x.wave = v))}
          />
          <Encoder
            label="SYNC" value={l.sync} min={0} max={1} options={['FREE', 'SYNC']} format={(v) => (v ? 'SYNC' : 'FREE')}
            defaultValue={1} onChange={(v) => el(i, (x) => void (x.sync = v))} title="🟡 meaning inferred"
          />
          <Encoder
            label="RATE" value={l.rate} min={0} max={255} defaultValue={60} format={(v) => [String(v), 'RAW']}
            onChange={(v) => el(i, (x) => void (x.rate = v))} title="Stored value; display scaling not decoded"
          />
          <Encoder
            label="PHASE" value={l.phase} min={0} max={359} coarse={45} defaultValue={0} format={(v) => [`${v}`, '°']}
            onChange={(v) => el(i, (x) => void (x.phase = v))}
          />
          <Encoder
            label={l.wave === 5 ? 'LEVEL' : 'LEVEL (FLAT)'} value={l.level} min={0} max={100} defaultValue={50}
            format={(v) => [String(v), '%']} onChange={(v) => el(i, (x) => void (x.level = v))}
          />
          <Encoder
            label="FIELD 4" value={l.u_3} min={0} max={255} defaultValue={10} format={(v) => [String(v), '❓']}
            onChange={(v) => el(i, (x) => void (x.u_3 = v))} title="Not decoded yet (10 by default)"
          />
        </Screen>
      ))}
      <p className="muted small">LFO destinations are set per track in the FX ModMatrix on the device.</p>
    </div>
  );
};
