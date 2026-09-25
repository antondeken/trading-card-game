// Card Lab local server: serves the app and saves cards/decks/rules to data/*.json.
// No dependencies. Run with `npm start` (or double-click start.bat on Windows).
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const PORT = Number(process.env.PORT) || 5173;
const MAX_BACKUPS_PER_FILE = 100;

const DATA_FILES = { cards: 'cards.json', decks: 'decks.json', rules: 'rules.json' };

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

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

// Keep a copy of the previous version every time a data file is overwritten.
async function backup(name) {
  const src = path.join(DATA_DIR, DATA_FILES[name]);
  try {
    await fs.mkdir(BACKUP_DIR, { recursive: true });
    await fs.copyFile(src, path.join(BACKUP_DIR, `${name}-${stamp()}.json`));
    const old = (await fs.readdir(BACKUP_DIR)).filter((f) => f.startsWith(name + '-')).sort();
    for (const f of old.slice(0, Math.max(0, old.length - MAX_BACKUPS_PER_FILE))) {
      await fs.unlink(path.join(BACKUP_DIR, f));
    }
  } catch {
    // First save or missing file: nothing to back up.
  }
}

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
    await backup(name);
    const tmp = file + '.tmp';
    await fs.writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
    await fs.rename(tmp, file);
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
    if (m) await handleApi(req, res, m[1]);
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

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Card Lab running at ${url}`);
  console.log('Data files: ' + DATA_DIR);
  console.log('Press Ctrl+C to stop.');
  if (process.argv.includes('--open')) openBrowser(url);
});
