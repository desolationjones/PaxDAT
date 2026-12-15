// Static server for the virtual panel (no dependencies).
// usage: node emu/live/serve.mjs <data-dir> [port=8090]
//
// - Page files (index.html, panel.*) come from this script's folder.
// - frame.pgm and leds.json come from <data-dir>, written by the emulator.
// - POST /input appends one JSON control event per line to <data-dir>/input.jsonl,
//   for the emulator's panel-input model to consume.
import { createServer } from 'node:http';
import { appendFile, readFile, stat } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const [dataDir, port = '8090'] = process.argv.slice(2);
const staticDir = dirname(fileURLToPath(import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.pgm': 'image/x-portable-graymap',
};
const dataFiles = new Set(['/frame.pgm', '/leds.json']);
const EVENT_TYPES = new Set(['press', 'release', 'turn']);

async function readBody(req, limit = 1024) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw new Error('too large');
  }
  return body;
}

createServer(async (req, res) => {
  const path = normalize(new URL(req.url, 'http://x').pathname).replace(/^(\.\.[/\\])+/, '');

  if (req.method === 'POST' && path === '/input') {
    try {
      const e = JSON.parse(await readBody(req));
      if (!EVENT_TYPES.has(e.type) || typeof e.id !== 'string' || !/^[A-Za-z0-9]+$/.test(e.id)) throw new Error('bad event');
      const line = { t: Date.now(), type: e.type, id: e.id };
      if (e.type === 'turn') line.delta = Math.sign(Number(e.delta)) || 0;
      await appendFile(join(dataDir, 'input.jsonl'), JSON.stringify(line) + '\n');
      res.writeHead(204).end();
    } catch {
      res.writeHead(400).end();
    }
    return;
  }

  const file = dataFiles.has(path) ? join(dataDir, path) : join(staticDir, path === '/' ? 'index.html' : path);
  try {
    const [body, info] = await Promise.all([readFile(file), stat(file)]);
    const ext = file.slice(file.lastIndexOf('.'));
    res.writeHead(200, {
      'content-type': types[ext] ?? 'application/octet-stream',
      'cache-control': 'no-store',
      'x-mtime': String(info.mtimeMs),
    });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(Number(port), '127.0.0.1');
