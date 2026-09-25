// Card Lab local server: serves the app, saves cards/decks/rules to data/*.json and keeps
// a history of every save in data/history/ so any earlier version can be restored.
// No dependencies. Run with `npm start` (or double-click start.bat on Windows).
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec, execFile } from 'node:child_process';
import { diffStates, sameState } from './public/js/engine/diff.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const HISTORY_DIR = path.join(DATA_DIR, 'history');
const PORT = Number(process.env.PORT) || 5173;
const MAX_HISTORY = 300;
const COALESCE_MS = 4000; // saves this close together (e.g. delete card + fix decks) become one entry
const SESSION = Date.now(); // entries made since this server started count as "this session"

const DATA_FILES = { cards: 'cards.json', decks: 'decks.json', rules: 'rules.json' };
const EMPTY = { cards: [], decks: [], rules: {} };

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req, limit = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('Body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// ---------------------------------------------------------------- data files

async function readData(name) {
  try {
    return JSON.parse(await fs.readFile(path.join(DATA_DIR, DATA_FILES[name]), 'utf8'));
  } catch {
    return structuredClone(EMPTY[name]);
  }
}

async function readState() {
  return { cards: await readData('cards'), decks: await readData('decks'), rules: await readData('rules') };
}

// `text` (optional) is the exact file content to write, e.g. straight from git.
async function writeData(name, data, text) {
  const file = path.join(DATA_DIR, DATA_FILES[name]);
  const tmp = file + '.tmp';
  await fs.writeFile(tmp, text ?? JSON.stringify(data, null, 2) + '\n', 'utf8');
  await fs.rename(tmp, file);
}

// Writes run one at a time so history entries never interleave.
let queue = Promise.resolve();
function serial(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

// ---------------------------------------------------------------- history
// Each entry is data/history/<id>.json = { id, time, session, kind, target?, changes, state }.
// `state` is the full cards/decks/rules right after that point; `changes` is the diff from
// the entry before. Only the metadata is kept in memory.

let history = [];
let lastState = null;

const entryFile = (id) => path.join(HISTORY_DIR, String(id).padStart(6, '0') + '.json');
const meta = ({ state, ...m }) => m;

async function loadHistory() {
  await fs.mkdir(HISTORY_DIR, { recursive: true });
  const files = (await fs.readdir(HISTORY_DIR)).filter((f) => /^\d+\.json$/.test(f)).sort();
  for (const f of files) {
    try {
      const e = JSON.parse(await fs.readFile(path.join(HISTORY_DIR, f), 'utf8'));
      history.push(meta(e));
      if (f === files[files.length - 1]) lastState = e.state;
    } catch {
      // Unreadable entry: skip it.
    }
  }
  const now = await readState();
  if (!lastState) await record('start', now);
  else if (!sameState(lastState, now)) await record('external', now);
}

async function readEntry(id) {
  return JSON.parse(await fs.readFile(entryFile(id), 'utf8'));
}

async function record(kind, state, target) {
  if (lastState && sameState(lastState, state)) return null;
  const last = history[history.length - 1];
  const now = Date.now();
  let entry;
  if (kind === 'save' && last && last.kind === 'save' && last.session === SESSION && now - last.time < COALESCE_MS) {
    const prev = history.length > 1 ? (await readEntry(history[history.length - 2].id)).state : EMPTY;
    entry = { ...last, time: now, changes: diffStates(prev, state), state };
    history[history.length - 1] = meta(entry);
  } else {
    const id = last ? last.id + 1 : 1;
    const changes = lastState ? diffStates(lastState, state) : [];
    entry = { id, time: now, session: SESSION, kind, ...(target ? { target } : {}), changes, state };
    history.push(meta(entry));
  }
  await fs.writeFile(entryFile(entry.id), JSON.stringify(entry) + '\n', 'utf8');
  lastState = state;
  while (history.length > MAX_HISTORY) {
    const old = history.shift();
    await fs.unlink(entryFile(old.id)).catch(() => {});
  }
  return entry;
}

function git(args) {
  return new Promise((resolve) => {
    execFile('git', args, { cwd: ROOT, maxBuffer: 50 * 1024 * 1024, windowsHide: true }, (err, out) => resolve(err ? null : out));
  });
}

// The data files as they are in the last git commit (what was downloaded / last pulled).
async function commitVersion() {
  const info = await git(['log', '-1', '--format=%h%x1f%cI%x1f%s']);
  if (!info) return null;
  const [hash, date, subject] = info.trim().split('\x1f');
  const state = {};
  const raw = {};
  for (const [name, file] of Object.entries(DATA_FILES)) {
    const text = await git(['show', `HEAD:data/${file}`]);
    try {
      state[name] = JSON.parse(text);
      raw[name] = text;
    } catch {
      state[name] = structuredClone(EMPTY[name]);
    }
  }
  return { hash, date, subject, state, raw };
}

async function handleHistory(req, res, sub) {
  const json = (obj, status = 200) => send(res, status, JSON.stringify(obj), MIME['.json']);
  if (req.method === 'GET' && !sub) {
    const c = await commitVersion();
    json({ session: SESSION, entries: history, commit: c && { hash: c.hash, date: c.date, subject: c.subject } });
    return;
  }
  if (req.method === 'GET' && sub === 'commit') {
    const c = await commitVersion();
    if (!c) return json({ error: 'No git commit found' }, 404);
    json({ ...c, raw: undefined });
    return;
  }
  if (req.method === 'GET' && /^\d+$/.test(sub)) {
    try {
      json(await readEntry(Number(sub)));
    } catch {
      json({ error: 'No such history entry' }, 404);
    }
    return;
  }
  if (req.method === 'POST' && sub === 'restore') {
    let body;
    try {
      body = JSON.parse(await readBody(req));
    } catch (e) {
      return json({ error: 'Invalid JSON: ' + e.message }, 400);
    }
    let state;
    let target;
    let raw = {};
    if (body.id === 'commit') {
      const c = await commitVersion();
      if (!c) return json({ error: 'No git commit found' }, 404);
      state = c.state;
      raw = c.raw; // write the committed files byte for byte, so git shows no changes
      target = { commit: c.hash, subject: c.subject };
    } else {
      try {
        const e = await readEntry(Number(body.id));
        state = e.state;
        target = { id: e.id, time: e.time };
      } catch {
        return json({ error: 'No such history entry' }, 404);
      }
    }
    const entry = await serial(async () => {
      for (const name of Object.keys(DATA_FILES)) await writeData(name, state[name], raw[name]);
      return record('restore', state, target);
    });
    json({ ok: true, entry: entry && meta(entry) });
    return;
  }
  send(res, 405, 'Method not allowed');
}

// ---------------------------------------------------------------- API

async function handleApi(req, res, name) {
  const file = path.join(DATA_DIR, DATA_FILES[name]);
  if (req.method === 'GET') {
    try {
      send(res, 200, await fs.readFile(file, 'utf8'), MIME['.json']);
    } catch {
      send(res, 200, name === 'rules' ? '{}' : '[]', MIME['.json']);
    }
    return;
  }
  if (req.method === 'PUT') {
    let data;
    try {
      data = JSON.parse(await readBody(req));
    } catch (e) {
      send(res, 400, 'Invalid JSON: ' + e.message);
      return;
    }
    const wantArray = name !== 'rules';
    if (wantArray !== Array.isArray(data)) {
      send(res, 400, `Expected ${wantArray ? 'an array' : 'an object'} for ${name}`);
      return;
    }
    await serial(async () => {
      await writeData(name, data);
      await record('save', await readState());
    });
    send(res, 200, JSON.stringify({ ok: true }), MIME['.json']);
    return;
  }
  send(res, 405, 'Method not allowed');
}

async function handleStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const full = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!full.startsWith(PUBLIC_DIR)) {
    send(res, 403, 'Forbidden');
    return;
  }
  try {
    const body = await fs.readFile(full);
    send(res, 200, body, MIME[path.extname(full).toLowerCase()] || 'application/octet-stream');
  } catch {
    send(res, 404, 'Not found');
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const m = url.pathname.match(/^\/api\/(cards|decks|rules)$/);
    const h = url.pathname.match(/^\/api\/history(?:\/([a-z0-9]+))?$/);
    if (m) await handleApi(req, res, m[1]);
    else if (h) await handleHistory(req, res, h[1]);
    else await handleStatic(req, res, url.pathname);
  } catch (e) {
    console.error(e);
    send(res, 500, 'Server error: ' + e.message);
  }
});

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

const url = `http://localhost:${PORT}`;
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`Card Lab seems to be running already at ${url}`);
    if (process.argv.includes('--open')) openBrowser(url);
    process.exit(0);
  }
  throw e;
});

await loadHistory();
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Card Lab running at ${url}`);
  console.log('Data files: ' + DATA_DIR);
  console.log('Press Ctrl+C to stop.');
  if (process.argv.includes('--open')) openBrowser(url);
});
