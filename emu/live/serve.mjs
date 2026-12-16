// Static server for the virtual panel (no dependencies).
// usage: node emu/live/serve.mjs <data-dir> [port=8090]
//
// - Page files (index.html, panel.*) come from this script's folder.
// - frame.pgm, leds.json and cv.json come from <data-dir>, written by the emulator.
// - POST /input appends one JSON control event per line to <data-dir>/input.jsonl,
//   for the emulator's panel-input model to consume.
// - MIDI bridge (the page connects it to Web MIDI devices):
//   POST /midi appends {"port","data"} to <data-dir>/midi-in.jsonl for the link model;
//   GET /midi-out?from=N returns the lines the link model appended to
//   <data-dir>/midi-out.jsonl since sequence number N, as {next, lines}. The page polls
//   it: a long-lived stream stalled behind VS Code's port forwarder.
// - POST /cv-in {input: 1|2, volts} sets a CV input; both are kept in <data-dir>/cv-in.json
//   as {"volts": [v1, v2]} for the emulator's CV IN model. GET /cv-in returns that state.
import { createServer } from 'node:http';
import { appendFile, open, readFile, rename, stat, writeFile } from 'node:fs/promises';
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
const dataFiles = new Set(['/frame.pgm', '/leds.json', '/cv.json']);
const EVENT_TYPES = new Set(['press', 'release', 'turn']);
const MIDI_PORT = /^(A|B|usb[dh]([1-9]|1[0-6]))$/;

// Tail midi-out.jsonl into a ring of recent lines, numbered from midiBase.
const MIDI_KEEP = 4000;
let midiLines = [];
let midiBase = 0;
let midiOffset = 0;
let midiRest = '';
async function pollMidiOut() {
  try {
    const file = join(dataDir, 'midi-out.jsonl');
    const { size } = await stat(file);
    if (size < midiOffset) {
      midiOffset = 0; // recreated by a new emulator run
      midiRest = '';
    }
    if (size > midiOffset) {
      const fh = await open(file, 'r');
      try {
        const buf = Buffer.alloc(size - midiOffset);
        await fh.read(buf, 0, buf.length, midiOffset);
        midiOffset = size;
        const lines = (midiRest + buf.toString('utf8')).split('\n');
        midiRest = lines.pop();
        midiLines.push(...lines.filter(Boolean));
        if (midiLines.length > MIDI_KEEP) {
          midiBase += midiLines.length - MIDI_KEEP;
          midiLines = midiLines.slice(-MIDI_KEEP);
        }
      } finally {
        await fh.close();
      }
    }
  } catch {
    // no output file yet
  }
  setTimeout(pollMidiOut, 5);
}
pollMidiOut();

function validMidi(e) {
  return MIDI_PORT.test(e.port) && Array.isArray(e.data) && e.data.length >= 1 && e.data.length <= 3 &&
    e.data.every((b) => Number.isInteger(b) && b >= 0 && b <= 255) && e.data[0] >= 0x80 &&
    e.data.slice(1).every((b) => b < 0x80);
}

async function readBody(req, limit = 1024) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw new Error('too large');
  }
  return body;
}

const cvIn = [0, 0];

createServer(async (req, res) => {
  if (process.env.LOG_REQUESTS && !/frame\.pgm|leds\.json/.test(req.url)) console.log(new Date().toISOString().slice(11, 23), req.method, req.url, req.headers['user-agent']?.slice(-30));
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

  if (req.method === 'POST' && path === '/midi') {
    try {
      const e = JSON.parse(await readBody(req));
      if (!validMidi(e)) throw new Error('bad message');
      await appendFile(join(dataDir, 'midi-in.jsonl'), JSON.stringify({ port: e.port, data: e.data }) + '\n');
      res.writeHead(204).end();
    } catch {
      res.writeHead(400).end();
    }
    return;
  }

  if (path === '/cv-in') {
    try {
      if (req.method === 'POST') {
        const e = JSON.parse(await readBody(req));
        const volts = Number(e.volts);
        if (![1, 2].includes(e.input) || !Number.isFinite(volts)) throw new Error('bad value');
        cvIn[e.input - 1] = Math.round(Math.max(-5, Math.min(5, volts)) * 1000) / 1000;
        const file = join(dataDir, 'cv-in.json');
        await writeFile(`${file}.tmp`, JSON.stringify({ volts: cvIn }));
        await rename(`${file}.tmp`, file);
      }
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ volts: cvIn }));
    } catch {
      res.writeHead(400).end();
    }
    return;
  }

  if (req.method === 'GET' && path === '/midi-out') {
    const next = midiBase + midiLines.length;
    const from = Number(new URL(req.url, 'http://x').searchParams.get('from'));
    const lines = Number.isInteger(from) && from >= 0 ? midiLines.slice(Math.max(0, from - midiBase)) : [];
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(`{"next":${next},"lines":[${lines.join(',')}]}`);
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
