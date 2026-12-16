// Getting edits onto the card: a zip of the changed files (any browser), or direct
// writes into the opened folder where the browser has the File System Access API
// (Chrome, Edge). Direct writes go through createWritable(), which writes a temporary
// file and swaps it in on close, so a file is never left half-written.

import { zip, type CardFile } from '@paxdat/core';
import type { PendingWrite } from './session';

/* eslint-disable @typescript-eslint/no-explicit-any */
type DirHandle = any;

export const canWriteFolders = (): boolean => typeof (window as any).showDirectoryPicker === 'function';

export const downloadBytes = (name: string, data: Uint8Array, type = 'application/zip'): void => {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

/** Zip of the changed files, with paths relative to the opened folder. */
export const zipWrites = (writes: PendingWrite[], stripFirst: string | null): Uint8Array =>
  zip(writes.map((w) => ({ path: stripFirst && w.path.startsWith(stripFirst + '/') ? w.path.slice(stripFirst.length + 1) : w.path, data: w.data })));

const SKIP = /^(\.|__MACOSX$|System Volume Information$)/;

/** Open a folder with write access. Paths start with the folder's own name, like the file picker's. */
export const openWritableFolder = async (): Promise<{ files: CardFile[]; handle: DirHandle }> => {
  const handle: DirHandle = await (window as any).showDirectoryPicker({ mode: 'readwrite', id: 'hapax-card' });
  const files: CardFile[] = [];
  const walk = async (dir: DirHandle, prefix: string, depth: number) => {
    for await (const [name, h] of dir.entries() as AsyncIterable<[string, DirHandle]>) {
      if (SKIP.test(name) || name.endsWith(':Zone.Identifier')) continue;
      const path = `${prefix}/${name}`;
      if (h.kind === 'directory') {
        if (depth < 3 && name !== 'MIDI') await walk(h, path, depth + 1);
      } else if (/\.(dat|txt)$/i.test(name) || name.toUpperCase() === 'AUTO.LOAD') {
        const f: File = await h.getFile();
        files.push({ path, data: new Uint8Array(await f.arrayBuffer()) });
      }
    }
  };
  await walk(handle, handle.name, 0);
  return { files, handle };
};

/** Write files into the opened folder. `path` includes the folder's own name first. */
export const writeToFolder = async (handle: DirHandle, writes: PendingWrite[]): Promise<void> => {
  for (const w of writes) {
    const parts = w.path.split('/').slice(1); // drop the root folder name
    let dir = handle;
    for (const seg of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(seg, { create: true });
    const file = await dir.getFileHandle(parts[parts.length - 1], { create: true });
    const out = await file.createWritable();
    await out.write(w.data);
    await out.close();
  }
};
