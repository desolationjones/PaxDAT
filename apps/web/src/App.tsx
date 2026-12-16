import {
  eventKind, getEvents, loadCard, newDoc, outputLabel, serializeDoc, trackTypeLabel, validProjectName, validateDoc,
  type CardFile, type ProjectDoc,
} from '@paxdat/core';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { fromDataTransfer, fromFileList } from './loadFiles';
import { AutomMode } from './modes/AutomMode';
import { DeviceMode } from './modes/DeviceMode';
import { FxMode } from './modes/FxMode';
import { LfoMode } from './modes/LfoMode';
import { PatternMode } from './modes/PatternMode';
import { ProjectMode } from './modes/ProjectMode';
import { SongMode } from './modes/SongMode';
import { StepMode } from './modes/StepMode';
import { TrackMode } from './modes/TrackMode';
import { canWriteFolders, downloadBytes, openWritableFolder, writeToFolder, zipWrites } from './save';
import {
  EditorContext, applyEdit, joinPath, markSaved, openSession, pendingWrites, projectFolder, redo, undo,
  type Editor, type Session,
} from './session';

type Mode = 'project' | 'track' | 'pattern' | 'step' | 'autom' | 'fx' | 'lfo' | 'song' | 'device';

const MODES: [Mode, string, string][] = [
  ['project', 'PROJECT', 'Hold proA: tempo, scale, signature'],
  ['track', 'TRACK', 'Hold a track button: output, input, length; 2ND page; live mode'],
  ['pattern', 'PATTERN', 'Pattern settings, follow actions, copy and clear'],
  ['step', 'STEP', 'Edit notes'],
  ['autom', 'AUTOM', 'Automation lanes'],
  ['fx', 'EFFECTS', 'FX parameters'],
  ['lfo', 'LFO', 'Project LFOs'],
  ['song', 'SONG', 'Sections and song'],
  ['device', 'DEVICE', 'settings.dat, instrument definitions, compare'],
];

const uniqueName = (s: Session | null, base: string): string => {
  const taken = new Set(s?.projects.map((p) => p.doc?.name) ?? []);
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) {
    const tail = `-${i}`;
    const n = base.slice(0, 16 - tail.length) + tail;
    if (!taken.has(n)) return n;
  }
};

const emptySession = (): Session => ({
  root: '',
  originals: new Map(),
  projects: [],
  current: 0,
  autoload: null,
  autoloadDirty: false,
  settings: null,
  settingsDirty: false,
  instruments: [],
  card: loadCard([]),
});

const addProject = (s: Session, doc: ProjectDoc): Session => ({
  ...s,
  projects: [...s.projects, { path: '', doc, past: [], future: [], dirty: true, isNew: true, loadIssues: [] }],
  current: s.projects.length,
});

export const App = () => {
  const [session, setSessionState] = useState<Session | null>(null);
  const [handle, setHandle] = useState<unknown>(null);
  const [mode, setMode] = useState<Mode>('step');
  const [track, setTrack] = useState(0);
  const [pattern, setPattern] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const setSession = useCallback((fn: (s: Session) => Session) => setSessionState((s) => (s ? fn(s) : s)), []);

  const anyDirty = !!session && (session.projects.some((p) => p.dirty || p.isNew) || session.autoloadDirty || session.settingsDirty || session.instruments.some((i) => i.dirty || i.isNew));

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (anyDirty) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [anyDirty]);

  const open = async (read: () => Promise<{ files: CardFile[]; handle?: unknown }>) => {
    if (anyDirty && !confirm('Discard unsaved changes and open another folder?')) return;
    setBusy(true);
    setError(null);
    try {
      const { files, handle } = await read();
      const s = openSession(files);
      if (!s) setError('No Hapax files found. Pick the SD card (or its HAPAX folder) or a project folder: one that contains project.dat.');
      else {
        setSessionState(s);
        setHandle(handle ?? null);
        setTrack(0);
        setPattern(0);
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void open(async () => ({ files: await fromDataTransfer(e.dataTransfer) }));
  };

  const entry = session?.projects[session.current];
  const doc = entry?.doc ?? null;

  const editor: Editor | null = useMemo(
    () =>
      session && entry && doc
        ? { session, entry, doc, edit: (fn) => setSession((s) => applyEdit(s, fn)), setSession }
        : null,
    [session, entry, doc, setSession],
  );

  // global shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, select');
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (session) setSaving(true);
      } else if (!typing && mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        setSession(e.shiftKey ? redo : undo);
      } else if (!typing && mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        setSession(redo);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [session, setSession]);

  const picker = (label: string) => (
    <>
      <button className="primary" onClick={() => input.current?.click()} disabled={busy}>
        {busy ? 'Reading…' : label}
      </button>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        {...{ webkitdirectory: '', directory: '' }}
        onChange={(e) => {
          const list = e.target.files;
          if (list) void open(async () => ({ files: await fromFileList(list) }));
          e.target.value = '';
        }}
      />
      {canWriteFolders() && (
        <button onClick={() => void open(openWritableFolder)} disabled={busy} title="Chrome/Edge: save straight back into the folder">
          Open with write access
        </button>
      )}
    </>
  );

  if (!session || !editor || !doc || !entry) {
    return (
      <div
        className={`app welcome-page${dragging ? ' dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <main className="welcome">
          <h1>PaxDAT</h1>
          <p>An offline editor for Squarp Hapax projects.</p>
          <p className="muted">
            Open a copy of your SD card (or its HAPAX folder), or a single project folder. Everything stays in your browser;
            nothing is uploaded. Your edits are saved as a zip to copy back to the card
            {canWriteFolders() ? ', or written straight into the folder if you open it with write access' : ''}.
          </p>
          <div className="actions">{picker('Open SD card or project folder')}</div>
          <div className="actions">
            <button
              onClick={() => {
                const s = session?.projects.length ? session : emptySession();
                setSessionState(addProject(s, newDoc(uniqueName(s, 'NEW PROJECT'))));
                setMode('track');
              }}
            >
              Start a new project
            </button>
          </div>
          <p className="muted small">…or drag the folder onto this page.</p>
          {error && <div className="error">{error}</div>}
        </main>
      </div>
    );
  }

  const t = doc.project.tracks[track];
  const kind = eventKind(t);

  return (
    <EditorContext.Provider value={editor}>
      <div
        className={`app${dragging ? ' dragging' : ''}`}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            setDragging(true);
          }
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <header className="top">
          <span className="logo">PaxDAT</span>
          <span className="proj">
            <span className="tag">PROJECT</span>
            <select
              value={session.current}
              onChange={(e) => setSession((s) => ({ ...s, current: Number(e.target.value) }))}
            >
              {session.projects.map((p, i) => (
                <option key={i} value={i} disabled={!p.doc}>
                  {p.doc?.name ?? p.path}
                  {p.dirty || p.isNew ? ' •' : ''}
                  {p.doc && session.autoload === p.doc.name ? ' (auto)' : ''}
                </option>
              ))}
            </select>
            <button
              title="New empty project"
              onClick={() => {
                setSession((s) => addProject(s, newDoc(uniqueName(s, 'NEW PROJECT'))));
                setMode('project');
              }}
            >
              New
            </button>
            <button
              title="Copy this project under a new name"
              onClick={() => setSession((s) => addProject(s, { ...structuredClone(doc), name: uniqueName(s, doc.name) }))}
            >
              Duplicate
            </button>
          </span>
          <span className="tempo" title="Tempo (PROJECT mode)">{(doc.project.tempoX10 / 10).toFixed(1)} BPM</span>
          <span className="spacer" />
          <button onClick={() => setSession(undo)} disabled={!entry.past.length} title="Ctrl+Z">Undo</button>
          <button onClick={() => setSession(redo)} disabled={!entry.future.length} title="Ctrl+Shift+Z / Ctrl+Y">Redo</button>
          <button className={anyDirty ? 'primary' : ''} onClick={() => setSaving(true)} title="Ctrl+S">
            Save{anyDirty ? ' •' : ''}
          </button>
          <button onClick={() => input.current?.click()} title="Open another folder">Open…</button>
          <input
            ref={input}
            type="file"
            hidden
            multiple
            {...{ webkitdirectory: '', directory: '' }}
            onChange={(e) => {
              const list = e.target.files;
              if (list) void open(async () => ({ files: await fromFileList(list) }));
              e.target.value = '';
            }}
          />
        </header>
        {error && <div className="error">{error}</div>}

        <nav className="deck">
          <div className="tracks">
            {doc.project.tracks.map((tr, i) => {
              const n = ['notes', 'drums', 'mpe'].reduce(
                (sum, k) => sum + (doc[k as 'notes'].tracks.find((x) => x.track === i)?.patterns.reduce((a, p) => a + p.events.length, 0) ?? 0),
                0,
              );
              return (
                <button
                  key={i}
                  className={`trk type-${tr.aftr ? 'aftr' : ['poly', 'mpe', 'drum'][tr.type]}${i === track ? ' active' : ''}${n ? ' used' : ''}`}
                  onClick={() => setTrack(i)}
                  title={`${trackTypeLabel(tr)} · ${outputLabel(tr)}${n ? ` · ${n} notes` : ''}`}
                >
                  <span className="num">{i === 15 ? '16/TRSP' : i + 1}</span>
                  <span className="nm">{tr.name ?? `TRACK ${i + 1}`}</span>
                  <span className="out">{outputLabel(tr).replace(' · ch ', ' ')}</span>
                </button>
              );
            })}
          </div>
          <div className="modes">
            {MODES.map(([m, l, tip]) => (
              <button key={m} className={mode === m ? 'active' : ''} onClick={() => setMode(m)} title={tip}>
                {l}
              </button>
            ))}
          </div>
          <div className="patterns">
            <span className="tag">PATTERN</span>
            {t.patterns.map((ph, i) => {
              const n = getEvents(doc[kind], track, i).length;
              return (
                <button
                  key={i}
                  className={`pat${i === pattern ? ' active' : ''}${n ? ' used' : ''}`}
                  onClick={() => setPattern(i)}
                  title={`Pattern ${i + 1} · ${ph.length} steps${n ? ` · ${n} notes` : ''}`}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
        </nav>

        <main className="body">
          {mode === 'project' && <ProjectMode />}
          {mode === 'track' && <TrackMode track={track} pattern={pattern} />}
          {mode === 'pattern' && <PatternMode track={track} pattern={pattern} setPattern={setPattern} />}
          {mode === 'step' && <StepMode track={track} pattern={pattern} />}
          {mode === 'autom' && <AutomMode track={track} pattern={pattern} />}
          {mode === 'fx' && <FxMode track={track} pattern={pattern} />}
          {mode === 'lfo' && <LfoMode />}
          {mode === 'song' && <SongMode />}
          {mode === 'device' && <DeviceMode />}
        </main>

        {saving && (
          <SaveDialog
            session={session}
            handle={handle}
            onClose={() => setSaving(false)}
            onSaved={(writes) => {
              setSession((s) => markSaved(s, writes));
              setSaving(false);
            }}
          />
        )}
      </div>
    </EditorContext.Provider>
  );
};

const SaveDialog = ({
  session, handle, onClose, onSaved,
}: { session: Session; handle: unknown; onClose: () => void; onSaved: (w: ReturnType<typeof pendingWrites>['writes']) => void }) => {
  const { writes, errors } = useMemo(() => pendingWrites(session), [session]);
  const [status, setStatus] = useState<string | null>(null);
  const top = session.root.split('/')[0] || null;
  const entry = session.projects[session.current];
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const warnings = entry?.doc ? validateDoc(entry.doc).filter((i) => i.level === 'warning') : [];

  return (
    <div className="modal" onClick={onClose}>
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <h2>Save</h2>
        {errors.length > 0 && (
          <>
            <p className="error">Fix these before saving:</p>
            <ul className="issues">{errors.map((e, i) => <li key={i} className="error"><b>{e.where}</b> {e.message}</li>)}</ul>
          </>
        )}
        {warnings.length > 0 && (
          <ul className="issues">{warnings.map((w, i) => <li key={i} className="warning"><b>{w.where}</b> {w.message}</li>)}</ul>
        )}
        {!writes.length ? (
          <p>Nothing has changed since the folder was opened or last saved.</p>
        ) : (
          <>
            <p>{writes.length} file(s) to write, relative to the folder you opened:</p>
            <ul className="writes">
              {writes.map((w) => (
                <li key={w.path}>
                  <span className={w.replaces ? 'replace' : 'new'}>{w.replaces ? 'replace' : 'new'}</span> {top ? w.path.slice(top.length + 1) || w.path : w.path}
                </li>
              ))}
            </ul>
            <p className="muted small">
              Each file was read back and checked before it's offered. Keep a copy of the card before replacing files, and
              test edits on a duplicate project first (Duplicate, top bar).
            </p>
          </>
        )}
        <div className="actions">
          <button
            className="primary"
            disabled={!writes.length || errors.length > 0}
            onClick={() => {
              downloadBytes(`paxdat-${stamp}.zip`, zipWrites(writes, top));
              setStatus('Downloaded. Unzip it into the folder you opened, replacing files, then eject the card safely.');
              onSaved(writes);
            }}
          >
            Download changes (.zip)
          </button>
          {!!handle && (
            <button
              className="primary"
              disabled={!writes.length || errors.length > 0}
              onClick={async () => {
                try {
                  await writeToFolder(handle, writes);
                  setStatus('Written to the folder.');
                  onSaved(writes);
                } catch (e) {
                  setStatus(`Write failed: ${String(e)}`);
                }
              }}
            >
              Write to the opened folder
            </button>
          )}
          {entry?.doc && validProjectName(entry.doc.name) && (
            <button
              onClick={() => {
                try {
                  const files = serializeDoc(entry.doc!);
                  const folder = entry.doc!.name;
                  downloadBytes(`${folder}.zip`, zipWrites(Object.entries(files).map(([n, data]) => ({ path: joinPath(folder, n), data, replaces: false })), null));
                } catch (e) {
                  setStatus(String(e));
                }
              }}
              title="All five files of the current project in its folder, e.g. to copy onto another card"
            >
              Download “{entry.doc.name}” folder
            </button>
          )}
          <button onClick={onClose}>Close</button>
        </div>
        {status && <p className="ok">{status}</p>}
        <p className="muted small">Projects are written to: {session.projects.filter((p) => p.doc && (p.dirty || p.isNew)).map((p) => projectFolder(session, p) || p.doc!.name).join(', ') || '–'}</p>
      </div>
    </div>
  );
};
