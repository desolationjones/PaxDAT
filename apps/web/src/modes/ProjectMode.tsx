// Project settings (hold proA on the device): tempo, project scale, signature,
// pQUANT, TR16 TRSP, plus the project's name and AUTO.LOAD.

import {
  NOTE_NAMES, PQUANT, PSCALE_MODE, PROJECT_NAME_CHARS, PROJECT_NAME_MAX, SCALES, SIGNATURE_LOWER, TRSP_MODE,
  validProjectName,
} from '@paxdat/core';
import { Encoder, Screen } from '../ui/Encoder';
import { useEditor } from '../session';
import { Issues } from '../ui/Issues';

export const ProjectMode = () => {
  const { doc, edit, session, setSession, entry } = useEditor();
  const p = doc.project;
  const t16 = p.tracks[15];
  const isAuto = session.autoload === doc.name;
  return (
    <div className="mode">
      <Screen title="PROJECT">
        <Encoder
          label="TEMPO" value={p.tempoX10} min={200} max={3000} fine={10} coarse={100} defaultValue={1300}
          format={(v) => [(v / 10).toFixed(1), 'BPM']}
          onChange={(v) => edit((d) => void (d.project.tempoX10 = v))}
          title="Wheel = 1 BPM, Shift = 10 BPM; click to type tenths, e.g. 1225 = 122.5 BPM"
        />
        <Encoder
          label="KEY" value={p.key} min={0} max={11} options={NOTE_NAMES} format={(v) => NOTE_NAMES[v]}
          onChange={(v) => edit((d) => void (d.project.key = v))} defaultValue={0}
        />
        <Encoder
          label="SCALE" value={p.scale} min={0} max={SCALES.length - 1} defaultValue={1}
          format={(v) => [SCALES[v]?.name ?? `#${v}`, SCALES[v]?.color ?? '']}
          options={SCALES.map((s) => `${s.color ? s.color + ' · ' : ''}${s.name}`)}
          onChange={(v) => edit((d) => void (d.project.scale = v))}
        />
        <Encoder
          label="pSCALE" value={p.pScaleMode} min={0} max={PSCALE_MODE.length - 1} options={PSCALE_MODE}
          format={(v) => PSCALE_MODE[v]} defaultValue={0}
          onChange={(v) => edit((d) => void (d.project.pScaleMode = v))}
          title="How tracks with pSCALE on follow the project scale"
        />
        <Encoder
          label="pSIGN" value={p.signatureUpper} min={1} max={32} defaultValue={4}
          format={(v) => [`${v}/${SIGNATURE_LOWER[p.signatureLowerIndex]}`, 'UPPER']}
          onChange={(v) => edit((d) => void (d.project.signatureUpper = v))}
        />
        <Encoder
          label="pSIGN /" value={p.signatureLowerIndex} min={0} max={SIGNATURE_LOWER.length - 1} defaultValue={2}
          options={SIGNATURE_LOWER.map(String)}
          format={(v) => [`${p.signatureUpper}/${SIGNATURE_LOWER[v]}`, 'LOWER']}
          onChange={(v) => edit((d) => void (d.project.signatureLowerIndex = v))}
        />
        <Encoder
          label="pQUANT" value={p.pQuant} min={0} max={PQUANT.length - 1} options={PQUANT} format={(v) => PQUANT[v]}
          defaultValue={0} onChange={(v) => edit((d) => void (d.project.pQuant = v))}
          title="Project-wide input quantize; overrides the tracks' own"
        />
        <Encoder
          label="TR16 TRSP" value={t16.fx.headValue} min={0} max={TRSP_MODE.length - 1} options={TRSP_MODE}
          format={(v) => TRSP_MODE[v]} defaultValue={0} disabled={t16.fx.headClass !== 0x13}
          onChange={(v) => edit((d) => void (d.project.tracks[15].fx.headValue = v))}
          title="What track 16 does to tracks with pTRSP on"
        />
      </Screen>

      <div className="panel">
        <h3>Project</h3>
        <label className="row">
          <span>Name</span>
          <input
            className="mono"
            value={doc.name}
            maxLength={PROJECT_NAME_MAX}
            onChange={(e) => {
              const v = e.target.value.toUpperCase().split('').filter((c) => PROJECT_NAME_CHARS.includes(c)).join('');
              edit((d) => void (d.name = v));
            }}
          />
          {!validProjectName(doc.name) && <span className="warn">use 1–16 of A–Z 0–9 _ - + and spaces</span>}
        </label>
        <p className="muted small">
          The name is the project's folder on the card. {entry.isNew ? 'New project: saved as a new folder.' : entry.path.endsWith('/' + doc.name) || entry.path === doc.name ? '' : 'Renamed: saved as a new folder; the old one is left on the card.'}
        </p>
        <label className="row">
          <input
            type="checkbox"
            checked={isAuto}
            onChange={(e) =>
              setSession((s) => ({ ...s, autoload: e.target.checked ? doc.name : s.autoload === doc.name ? '' : s.autoload, autoloadDirty: true }))
            }
          />
          <span>Load this project at start-up (AUTO.LOAD)</span>
        </label>
        <p className="muted small">
          AUTO.LOAD is used when the device's AUTOLOAD setting is on. {session.autoload && !isAuto && <>Now: {session.autoload}.</>}
        </p>
        <h3>Checks</h3>
        <Issues />
      </div>
    </div>
  );
};
