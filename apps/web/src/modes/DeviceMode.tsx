// Device-level files: settings.dat, instrument definitions and a project comparison.

import { checkInstrumentDef, hex, parseInstrumentDef } from '@paxdat/core';
import { useState } from 'react';
import { joinPath, useEditor } from '../session';
import { DiffView } from '../views/DiffView';

type Page = 'settings' | 'instruments' | 'compare';

const NEW_DEF = `# Instrument definition for the Hapax. Syntax: see Squarp's manual.
VERSION 1
TRACKNAME NEW SYNTH
TYPE POLY
OUTPORT A
OUTCHAN 1
INPORT NULL
INCHAN NULL

[CC]
74 CUTOFF
71 RESONANCE
[/CC]
`;

export const DeviceMode = () => {
  const { session, setSession } = useEditor();
  const [page, setPage] = useState<Page>('settings');
  const [ins, setIns] = useState(0);
  const s = session.settings;
  const cur = session.instruments[ins];

  return (
    <div className="mode">
      <div className="tabs">
        {([['settings', 'SETTINGS.DAT'], ['instruments', 'INSTRUMENT DEFINITIONS'], ['compare', 'COMPARE PROJECTS']] as const).map(([k, l]) => (
          <button key={k} className={page === k ? 'active' : ''} onClick={() => setPage(k)}>{l}</button>
        ))}
      </div>

      {page === 'settings' && (
        <div className="panel">
          <h3>Device settings</h3>
          {!s ? (
            <p className="muted">No settings.dat in the opened folder.</p>
          ) : (
            <>
              <p className="muted small">
                The device writes this file only when you choose SAVE in its settings. Values are stored by name; change
                them only if you know what a value means. Saved only if you change something here.
              </p>
              {!s.groups.length && (
                <p className="warn">This file's setting groups use a format version PaxDAT doesn't decode yet; it is kept as it is.</p>
              )}
              <div className="cards">
                {s.groups.map((g, gi) => (
                  <div key={gi} className="card">
                    <table className="compact">
                      <tbody>
                        {g.entries.map(([k, v], ei) => (
                          <tr key={k}>
                            <th className="mono">{k}</th>
                            <td>
                              <input
                                type="number"
                                value={v}
                                min={0}
                                onChange={(e) => {
                                  const n = Math.max(0, Math.floor(Number(e.target.value)));
                                  setSession((ss) => {
                                    const settings = structuredClone(ss.settings!);
                                    settings.groups[gi].entries[ei][1] = n;
                                    return { ...ss, settings, settingsDirty: true };
                                  });
                                }}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
              <details>
                <summary>Not decoded (colour palette), kept as is: {s.tail.length} bytes</summary>
                <pre className="json">{hex(s.tail)}</pre>
              </details>
            </>
          )}
        </div>
      )}

      {page === 'instruments' && (
        <div className="panel instruments">
          <div className="ins-list">
            {session.instruments.map((i, k) => (
              <button key={i.path} className={k === ins ? 'active' : ''} onClick={() => setIns(k)}>
                {i.name}{i.dirty || i.isNew ? ' •' : ''}
              </button>
            ))}
            <button
              onClick={() => {
                const name = prompt('File name for the new definition (e.g. MYSYNTH.TXT)', 'NEWSYNTH.TXT');
                if (!name) return;
                const file = /\.txt$/i.test(name) ? name : `${name}.txt`;
                setSession((ss) => ({
                  ...ss,
                  instruments: [
                    ...ss.instruments,
                    { path: joinPath(ss.root, file), name: file, text: NEW_DEF, def: parseInstrumentDef(NEW_DEF), dirty: true, isNew: true },
                  ],
                }));
                setIns(session.instruments.length);
              }}
            >
              + New definition
            </button>
          </div>
          {cur ? (
            <div className="ins-edit">
              <div className="muted small">
                {cur.path} · TRACKNAME {cur.def.fields.TRACKNAME ?? '–'} · TYPE {cur.def.fields.TYPE ?? '–'} ·{' '}
                {Object.entries(cur.def.sections).map(([k, v]) => `${k} ${v.length}`).join(' · ')}
              </div>
              <DefProblems text={cur.text} />
              <textarea
                spellCheck={false}
                value={cur.text}
                onChange={(e) => {
                  const text = e.target.value;
                  setSession((ss) => ({
                    ...ss,
                    instruments: ss.instruments.map((x, k) => (k === ins ? { ...x, text, def: parseInstrumentDef(text), dirty: true } : x)),
                  }));
                }}
              />
            </div>
          ) : (
            <p className="muted">No instrument definitions in the opened folder.</p>
          )}
        </div>
      )}

      {page === 'compare' && (
        <div className="panel">
          {session.card.projects.length < 2 ? <p className="muted">Needs two projects.</p> : <DiffView card={session.card} />}
          <p className="muted small">Compares the projects as they were opened (not your unsaved edits).</p>
        </div>
      )}
    </div>
  );
};

const DefProblems = ({ text }: { text: string }) => {
  const problems = checkInstrumentDef(text);
  return problems.length ? (
    <ul className="issues">
      {problems.map((p, i) => (
        <li key={i} className="error">line {p.line}: {p.message}</li>
      ))}
    </ul>
  ) : (
    <div className="ok small">Syntax OK (checked against the syntax notes in Squarp's definition files).</div>
  );
};
