// Song mode: saved sections (a pattern for each track) and the song arrangement
// (a list of sections with a length).

import type { Section } from '@paxdat/core';
import { useEditor } from '../session';

const sectionLetter = (i: number) => String.fromCharCode(65 + (i % 26));

export const SongMode = () => {
  const { doc, edit } = useEditor();
  const p = doc.project;

  return (
    <div className="mode">
      <div className="panel">
        <h3>Sections</h3>
        <p className="muted small">
          A section recalls one pattern per track. 🟡 The stored per-track byte is shown as the pattern number; its other
          uses (mute states) aren't decoded, so values above 16 are kept and shown raw.
        </p>
        <div className="sections">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                {p.tracks.map((t, i) => (
                  <th key={i} title={t.name ?? `TRACK ${i + 1}`}>{i + 1}</th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {p.sections.map((s, si) => (
                <tr key={si}>
                  <td>
                    <input
                      className="mono"
                      value={s.name}
                      maxLength={16}
                      onChange={(e) => edit((d) => void (d.project.sections[si].name = e.target.value.toUpperCase()))}
                    />
                  </td>
                  {s.patterns.map((pi, ti) => (
                    <td key={ti}>
                      <select
                        value={pi}
                        onChange={(e) => edit((d) => void (d.project.sections[si].patterns[ti] = Number(e.target.value)))}
                      >
                        {pi > 15 && <option value={pi}>#{pi}</option>}
                        {Array.from({ length: 16 }, (_, k) => (
                          <option key={k} value={k}>{k + 1}</option>
                        ))}
                      </select>
                    </td>
                  ))}
                  <td>
                    <button
                      title="Delete this section (and its song entries)"
                      onClick={() => edit((d) => {
                        d.project.sections.splice(si, 1);
                        d.project.song = d.project.song
                          .filter((e) => e.section !== si)
                          .map((e) => ({ ...e, section: e.section > si ? e.section - 1 : e.section }));
                        d.project.sections.forEach((sec, k) => (sec.u_index = k));
                      })}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="actions">
          <button
            onClick={() => edit((d) => {
              const n = d.project.sections.length;
              const sec: Section = {
                u_index: n,
                name: `SECTION ${sectionLetter(n)}`,
                patterns: d.project.sections.length ? [...d.project.sections[n - 1].patterns] : Array(16).fill(0),
              };
              d.project.sections.push(sec);
            })}
          >
            Add section
          </button>
        </div>

        <h3>Song</h3>
        <p className="muted small">🟡 The length unit isn't confirmed (the only sample stores 32 for a 2-bar section).</p>
        <table className="song">
          <thead>
            <tr><th>#</th><th>Section</th><th>Length</th><th /></tr>
          </thead>
          <tbody>
            {p.song.map((e, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>
                  <select value={e.section} onChange={(ev) => edit((d) => void (d.project.song[i].section = Number(ev.target.value)))}>
                    {e.section >= p.sections.length && <option value={e.section}>missing #{e.section + 1}</option>}
                    {p.sections.map((s, k) => (
                      <option key={k} value={k}>{s.name}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    type="number" min={1} max={65535} value={e.length}
                    onChange={(ev) => edit((d) => void (d.project.song[i].length = Math.max(1, Math.min(65535, Number(ev.target.value)))))}
                  />
                </td>
                <td>
                  <button disabled={i === 0} onClick={() => edit((d) => void d.project.song.splice(i - 1, 2, d.project.song[i], d.project.song[i - 1]))}>↑</button>
                  <button disabled={i === p.song.length - 1} onClick={() => edit((d) => void d.project.song.splice(i, 2, d.project.song[i + 1], d.project.song[i]))}>↓</button>
                  <button onClick={() => edit((d) => void d.project.song.splice(i, 1))}>✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="actions">
          <button
            disabled={!p.sections.length}
            onClick={() => edit((d) => void d.project.song.push({ section: d.project.song.at(-1)?.section ?? 0, length: d.project.song.at(-1)?.length ?? 16 }))}
          >
            Add to song
          </button>
        </div>
      </div>
    </div>
  );
};
