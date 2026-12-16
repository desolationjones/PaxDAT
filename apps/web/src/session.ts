// Editor session: the opened card (or folder), one editable document per project,
// undo/redo, and the device-level files. Everything stays in memory until saved.

import {
  checkInstrumentDef, cloneDoc, docFromLoaded, loadCard, parseInstrumentDef, serializeDoc, validateDoc, writeAutoload, writeSettings,
  type Card, type CardFile, type InstrumentDef, type Issue, type ProjectDoc, type Settings,
} from '@paxdat/core';
import { createContext, useContext } from 'react';

export interface ProjectEntry {
  /** Folder path relative to the opened root, as loaded ('' for a new project until saved). */
  path: string;
  doc: ProjectDoc | null; // null when project.dat couldn't be read
  past: ProjectDoc[];
  future: ProjectDoc[];
  dirty: boolean;
  isNew: boolean;
  loadIssues: string[];
}

export interface InstrumentEntry {
  path: string;
  name: string;
  text: string;
  def: InstrumentDef;
  dirty: boolean;
  isNew: boolean;
}

export interface Session {
  root: string; // folder holding the projects, AUTO.LOAD and settings.dat ('' = the opened folder)
  originals: Map<string, Uint8Array>;
  projects: ProjectEntry[];
  current: number;
  autoload: string | null;
  autoloadDirty: boolean;
  settings: Settings | null;
  settingsDirty: boolean;
  instruments: InstrumentEntry[];
  card: Card; // as loaded, for read-only tools (diff)
}

const dirname = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
export const joinPath = (...parts: string[]): string => parts.filter(Boolean).join('/');

export const openSession = (files: CardFile[]): Session | null => {
  const card = loadCard(files);
  if (!card.projects.length && !card.settings) return null;
  const settingsFile = files.find((f) => /(^|\/)settings\.dat$/.test(f.path));
  const autoFile = files.find((f) => /(^|\/)AUTO\.LOAD$/i.test(f.path));
  const root = settingsFile ? dirname(settingsFile.path) : autoFile ? dirname(autoFile.path) : card.projects.length ? dirname(card.projects[0].path) : '';
  const projects: ProjectEntry[] = card.projects.map((lp) => ({
    path: lp.path,
    doc: docFromLoaded(lp),
    past: [],
    future: [],
    dirty: false,
    isNew: false,
    loadIssues: lp.issues.map((i) => `${i.file}: ${i.message}`),
  }));
  const decoder = new TextDecoder();
  const instruments = files
    .filter((f) => /\.txt$/i.test(f.path) && dirname(f.path) === root)
    .map((f) => {
      const text = decoder.decode(f.data);
      return { path: f.path, name: f.path.slice(f.path.lastIndexOf('/') + 1), text, def: parseInstrumentDef(text), dirty: false, isNew: false };
    })
    .filter((i) => 'TRACKNAME' in i.def.fields || 'VERSION' in i.def.fields || 'TYPE' in i.def.fields);
  const auto = projects.findIndex((p) => p.doc?.name === card.autoload);
  return {
    root,
    originals: new Map(files.map((f) => [f.path, f.data])),
    projects,
    current: Math.max(0, auto),
    autoload: card.autoload,
    autoloadDirty: false,
    settings: card.settings,
    settingsDirty: false,
    instruments,
    card,
  };
};

/** Where a project is written: its loaded folder, or root/NAME when new or renamed. */
export const projectFolder = (s: Session, e: ProjectEntry): string => {
  if (!e.doc) return e.path;
  const loadedName = e.path.slice(e.path.lastIndexOf('/') + 1);
  if (!e.isNew && loadedName === e.doc.name) return e.path;
  return joinPath(s.root, e.doc.name);
};

export interface PendingWrite {
  path: string;
  data: Uint8Array;
  replaces: boolean; // a file with this path was on the card when opened
}

export interface SaveIssue {
  where: string;
  message: string;
}

/** Every file that differs from what was opened. Throws nothing; problems come back as issues. */
export const pendingWrites = (s: Session): { writes: PendingWrite[]; errors: SaveIssue[] } => {
  const writes: PendingWrite[] = [];
  const errors: SaveIssue[] = [];
  const names = new Map<string, number>();
  for (const e of s.projects) {
    if (!e.doc) continue;
    names.set(e.doc.name, (names.get(e.doc.name) ?? 0) + 1);
  }
  for (const [n, c] of names) if (c > 1) errors.push({ where: n, message: 'two projects have this name' });
  for (const e of s.projects) {
    if (!e.doc || !(e.dirty || e.isNew || projectFolder(s, e) !== e.path)) continue;
    for (const i of validateDoc(e.doc)) if (i.level === 'error') errors.push({ where: `${e.doc.name} · ${i.where}`, message: i.message });
    let files: Record<string, Uint8Array>;
    try {
      files = serializeDoc(e.doc);
    } catch (err) {
      errors.push({ where: e.doc.name, message: String(err) });
      continue;
    }
    const folder = projectFolder(s, e);
    for (const [name, data] of Object.entries(files)) {
      const path = joinPath(folder, name);
      const before = s.originals.get(path);
      if (before && same(before, data)) continue;
      writes.push({ path, data, replaces: !!before });
    }
  }
  if (s.autoloadDirty && s.autoload !== null) {
    const path = joinPath(s.root, 'AUTO.LOAD');
    writes.push({ path, data: writeAutoload(s.autoload), replaces: s.originals.has(path) });
  }
  if (s.settingsDirty && s.settings) {
    const path = joinPath(s.root, 'settings.dat');
    writes.push({ path, data: writeSettings(s.settings), replaces: s.originals.has(path) });
  }
  const enc = new TextEncoder();
  for (const i of s.instruments) {
    if (!i.dirty && !i.isNew) continue;
    for (const p of checkInstrumentDef(i.text)) errors.push({ where: `${i.name} line ${p.line}`, message: p.message });
    writes.push({ path: i.path, data: enc.encode(i.text), replaces: s.originals.has(i.path) });
  }
  return { writes, errors };
};

const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** After a successful save: what was written becomes the new baseline. */
export const markSaved = (s: Session, writes: PendingWrite[]): Session => {
  const originals = new Map(s.originals);
  for (const w of writes) originals.set(w.path, w.data);
  return {
    ...s,
    originals,
    projects: s.projects.map((e) => (e.doc ? { ...e, path: projectFolder(s, e), dirty: false, isNew: false } : e)),
    autoloadDirty: false,
    settingsDirty: false,
    instruments: s.instruments.map((i) => ({ ...i, dirty: false, isNew: false })),
  };
};

// ------------------------------------------------------------------ project edits

const HISTORY = 200;

export const applyEdit = (s: Session, fn: (d: ProjectDoc) => void): Session => {
  const e = s.projects[s.current];
  if (!e?.doc) return s;
  const next = cloneDoc(e.doc);
  fn(next);
  const entry: ProjectEntry = { ...e, doc: next, past: [...e.past.slice(-HISTORY + 1), e.doc], future: [], dirty: true };
  return { ...s, projects: s.projects.map((x, i) => (i === s.current ? entry : x)) };
};

export const undo = (s: Session): Session => {
  const e = s.projects[s.current];
  if (!e?.doc || !e.past.length) return s;
  const entry = { ...e, doc: e.past[e.past.length - 1], past: e.past.slice(0, -1), future: [e.doc, ...e.future], dirty: true };
  return { ...s, projects: s.projects.map((x, i) => (i === s.current ? entry : x)) };
};

export const redo = (s: Session): Session => {
  const e = s.projects[s.current];
  if (!e?.doc || !e.future.length) return s;
  const entry = { ...e, doc: e.future[0], past: [...e.past, e.doc], future: e.future.slice(1), dirty: true };
  return { ...s, projects: s.projects.map((x, i) => (i === s.current ? entry : x)) };
};

export const issuesOf = (e: ProjectEntry | undefined): Issue[] => (e?.doc ? validateDoc(e.doc) : []);

// ------------------------------------------------------------------ context

export interface Editor {
  session: Session;
  entry: ProjectEntry;
  doc: ProjectDoc;
  edit: (fn: (d: ProjectDoc) => void) => void;
  setSession: (fn: (s: Session) => Session) => void;
}

export const EditorContext = createContext<Editor | null>(null);

export const useEditor = (): Editor => {
  const e = useContext(EditorContext);
  if (!e) throw new Error('no editor');
  return e;
};
