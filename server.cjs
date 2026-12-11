#!/usr/bin/env node
// Texture server: runs Pi on this machine for Texture clients elsewhere (the Android app, a browser, the desktop app).
// Chats keep running while clients sleep or disconnect; a client that comes back picks up where it left off.
//
// Settings, from the environment:
//   PORT                 where to listen (default 8787)
//   TEXTURE_ACCESS_KEY   the key clients must give; generated and saved on first start when unset
//   TEXTURE_DATA         where the server keeps its key, previews and uploads (default ~/.texture-server)
//   TEXTURE_PROJECTS     the folder clients start in (default ~/projects)
// Pi's own settings, sessions and API keys are Pi's as usual (~/.pi/agent, or keys like ANTHROPIC_API_KEY).
const http = require('node:http');
const { createHash, randomBytes, randomUUID, timingSafeEqual } = require('node:crypto');
const { homedir } = require('node:os');
const { basename, dirname, isAbsolute, join, resolve } = require('node:path');
const { mkdir, readdir, readFile, rm, stat, writeFile } = require('node:fs/promises');
const { WebSocketServer } = require('ws');
const { createBackend, attachment } = require('./backend.cjs');
const web = require('./web-files.cjs');
const sync = require('./sync.cjs');

const port = Number(process.env.PORT) || 8787;
const dataDir = process.env.TEXTURE_DATA || join(homedir(), '.texture-server');
const projects = process.env.TEXTURE_PROJECTS || join(homedir(), 'projects');
const uploads = join(dataDir, 'uploads');

async function accessKey() {
  if (process.env.TEXTURE_ACCESS_KEY) {
    if (process.env.TEXTURE_ACCESS_KEY.length < 24) throw Error('TEXTURE_ACCESS_KEY must be at least 24 characters');
    return process.env.TEXTURE_ACCESS_KEY;
  }
  const file = join(dataDir, 'access-key');
  try { return (await readFile(file, 'utf8')).trim(); } catch {}
  const key = randomBytes(32).toString('base64url');
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  await writeFile(file, key + '\n', { mode: 0o600 });
  return key;
}
const digest = text => createHash('sha256').update(String(text)).digest();

// Too many wrong keys from one address and it waits a while: a key is 256 bits, this only keeps the logs quiet.
const failures = new Map();
function allowed(ip) {
  const now = Date.now(), entry = failures.get(ip);
  return !entry || entry.until < now || entry.count < 20;
}
function failed(ip) {
  const now = Date.now(), entry = failures.get(ip);
  if (!entry || entry.until < now) failures.set(ip, { count: 1, until: now + 10 * 60_000 });
  else entry.count++;
}

// TEXTURE_SMOKE=1 (tools/server-test.cjs): Pi starts without saving sessions or loading extensions.
const backend = createBackend({ dataDir, keepChats: true, smoke: process.env.TEXTURE_SMOKE === '1' });

// The static client, kept in memory.
const index = web.indexHTML();
const assets = new Map(web.files.map(path => ['/' + path, web.read(path)]));
const pageHeaders = { 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };
// Previews run their own scripts: they are served sandboxed (no access to Texture or its key) and offline.
const previewPolicy = "sandbox allow-scripts allow-modals; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, 'http://x');
  const reply = (status, body, headers = {}) => { response.writeHead(status, headers); response.end(body); };
  if (request.method !== 'GET' && request.method !== 'HEAD') return reply(405, 'Method not allowed');
  if (url.pathname === '/health') return reply(200, 'ok', { 'Content-Type': 'text/plain' });
  if (url.pathname === '/' || url.pathname === '/index.html') return reply(200, index, { ...pageHeaders, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
  const preview = /^\/artifact\/([0-9a-f-]{36}\.html)$/.exec(url.pathname);
  if (preview) {
    // The name is a random id only a client that made the preview knows.
    try {
      return reply(200, await readFile(backend.artifactPath(preview[1])), { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': previewPolicy, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    } catch { return reply(404, 'Not found'); }
  }
  const asset = assets.get(url.pathname);
  if (asset) return reply(200, asset, { ...pageHeaders, 'Content-Type': web.typeOf(url.pathname), 'Cache-Control': 'no-cache' });
  reply(404, 'Not found');
});

// Clients, kept by the id each page picks, for a while after they disconnect, so a phone that slept keeps its chats.
const clients = new Map(); // clientId -> { backendClient, socket, events, timer }
const keepClient = 15 * 60_000;

function inProjects(folder) {
  const path = typeof folder === 'string' && isAbsolute(folder) ? resolve(folder) : '';
  if (!path.startsWith(projects + '/')) throw Error('Projects can only be moved into ' + projects);
  return path;
}
function serverHandlers(entry) {
  const client = entry.client;
  const directory = async path => {
    if (typeof path !== 'string' || !isAbsolute(path) || path.length > 4096) throw Error('Invalid folder');
    const info = await stat(path).catch(() => null);
    if (!info?.isDirectory()) throw Error('No such folder: ' + path);
    return resolve(path);
  };
  return {
    // Where this server is, for the folder picker.
    info: () => ({ home: homedir(), projects, workspace: client.workspace }),
    listDirs: async path => {
      path = await directory(path || client.workspace || projects);
      const entries = await readdir(path, { withFileTypes: true });
      const dirs = entries.filter(e => e.isDirectory() || (e.isSymbolicLink())).map(e => e.name).filter(n => !n.startsWith('.')).sort((a, b) => a.localeCompare(b));
      return { path, parent: dirname(path) === path ? null : dirname(path), dirs };
    },
    makeDir: async (parent, name) => {
      parent = await directory(parent);
      if (typeof name !== 'string' || !/^[^/\\\0]{1,200}$/.test(name) || name === '.' || name === '..') throw Error('Invalid folder name');
      const path = join(parent, name);
      await mkdir(path);
      return path;
    },
    setFolder: async path => { client.setWorkspace(await directory(path)); },
    // The + button: a file from the phone is saved here and given to Pi as a path.
    upload: async (name, data) => {
      if (typeof name !== 'string' || typeof data !== 'string' || data.length > 34_000_000) throw Error('Invalid file');
      const dir = join(uploads, randomUUID());
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const path = join(dir, basename(name).replace(/[\0/\\]/g, '_').slice(0, 200) || 'file');
      await writeFile(path, Buffer.from(data, 'base64'), { mode: 0o600 });
      return attachment(path, client.workspace);
    },
    // Handoffs from the desktop app (see sync.cjs): it reads and writes projects here, never outside the projects folder.
    syncInfo: () => ({ projects }),
    syncManifest: async folder => {
      folder = inProjects(folder);
      if (!(await stat(folder).catch(() => null))?.isDirectory()) return null;
      return sync.manifest(folder);
    },
    syncRead: (folder, paths) => {
      if (!Array.isArray(paths) || !paths.every(sync.safeRel)) throw Error('Invalid paths');
      return sync.readBatch(inProjects(folder), paths);
    },
    syncApply: async (folder, handoff, batch) => {
      if (typeof handoff !== 'string' || !/^[\w-]{1,80}$/.test(handoff)) throw Error('Invalid handoff');
      folder = inProjects(folder);
      await mkdir(folder, { recursive: true });
      await sync.applyBatch(folder, join(dataDir, 'backups', handoff), batch);
    },
    // A chat's session, moved here from the laptop (already rewritten for this folder), or read to move it back.
    putSession: async (folder, name, text) => {
      folder = inProjects(folder);
      if (typeof name !== 'string' || !/^[\w.-]{1,200}\.jsonl$/.test(name) || typeof text !== 'string') throw Error('Invalid session');
      const dir = await backend.sessionRoot(folder);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, name), text);
      return join(dir, name);
    },
    getSession: async path => {
      const root = await backend.sessionRoot(client.workspace ?? projects);
      if (typeof path !== 'string' || !path.endsWith('.jsonl') || dirname(path) !== root) throw Error('Unknown session');
      return readFile(path, 'utf8');
    },
    // A file link in the chat: shown in Texture, since the file is on this machine.
    readFile: async target => {
      const path = client.resolveLink(target);
      const info = path && await stat(path).catch(() => null);
      if (!info) throw Error('File not found: ' + target);
      if (info.isDirectory()) return { path, dirs: (await readdir(path)).sort().slice(0, 1000) };
      if (info.size > 2 * 1024 * 1024) return { path, size: info.size, tooBig: true };
      const data = await readFile(path);
      const image = backend.imageTypes[(/\.[^.]+$/.exec(path)?.[0] ?? '').toLowerCase()];
      if (image) return { path, image, data: data.toString('base64') };
      if (data.subarray(0, 8000).includes(0)) return { path, size: info.size, binary: true };
      return { path, text: data.toString('utf8') };
    },
  };
}

async function main() {
  const key = await accessKey();
  const keyDigest = digest(key);
  await mkdir(projects, { recursive: true }).catch(() => {});
  await rm(uploads, { recursive: true, force: true }).catch(() => {});
  sync.pruneBackups(join(dataDir, 'backups')).catch(() => {});
  // Previews older than a week are dropped.
  setInterval(async () => {
    const dir = join(dataDir, 'artifacts');
    for (const name of await readdir(dir).catch(() => [])) {
      const info = await stat(join(dir, name)).catch(() => null);
      if (info && Date.now() - info.mtimeMs > 7 * 86_400_000) await rm(join(dir, name), { force: true });
    }
  }, 3_600_000).unref();

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 * 1024 });
  wss.on('connection', (socket, request) => {
    const ip = request.headers['x-forwarded-for']?.split(',')[0].trim() || request.socket.remoteAddress;
    let entry, alive = true;
    const out = message => { if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message)); };
    const helloTimer = setTimeout(() => socket.close(4001, 'No hello'), 10_000);
    socket.on('pong', () => { alive = true; });
    const ping = setInterval(() => { if (!alive) return socket.terminate(); alive = false; socket.ping(); }, 30_000);
    socket.on('message', async data => {
      let message;
      try { message = JSON.parse(data); } catch { return socket.close(4002, 'Bad message'); }
      if (!entry) {
        // The first message says who the client is and proves it has the key.
        clearTimeout(helloTimer);
        if (message.type !== 'hello' || !allowed(ip) || typeof message.key !== 'string' || !timingSafeEqual(digest(message.key), keyDigest)) {
          failed(ip);
          out({ type: 'denied' });
          return socket.close(4003, 'Wrong access key');
        }
        const clientId = typeof message.clientId === 'string' && /^[0-9a-f-]{36}$/.test(message.clientId) ? message.clientId : randomUUID();
        entry = clients.get(clientId);
        const existed = !!entry;
        let resumed = false, events = [];
        if (entry) {
          clearTimeout(entry.timer);
          entry.socket?.close(4004, 'Connected again elsewhere');
          const missed = typeof message.since === 'number' ? entry.client.eventsSince(message.since) : null;
          if (missed) { resumed = true; events = missed; }
        } else {
          entry = { client: null };
          entry.client = backend.connect(record => { if (entry.socket?.readyState === 1) entry.socket.send(JSON.stringify({ type: 'event', record })); });
          entry.handlers = { ...entry.client.handlers, ...serverHandlers(entry) };
          clients.set(clientId, entry);
        }
        entry.socket = socket;
        out({ type: 'welcome', clientId, resumed, known: existed, seq: backend.seq, events });
        if (!resumed) {
          // A new page, or one that reloaded: it starts in the folder it asks for (its last one) if that exists.
          const wanted = typeof message.workspace === 'string' && isAbsolute(message.workspace) && (await stat(message.workspace).catch(() => null))?.isDirectory()
            ? resolve(message.workspace) : entry.client.workspace ?? projects;
          if (wanted !== entry.client.workspace) entry.client.setWorkspace(wanted);
          else out({ type: 'event', record: { type: 'texture_workspace', cwd: wanted, again: true } });
        }
        return;
      }
      const { id, method, args = [] } = message;
      if (typeof id !== 'number' || typeof method !== 'string' || !Array.isArray(args)) return;
      const fn = Object.hasOwn(entry.handlers, method) ? entry.handlers[method] : null;
      try {
        if (!fn) throw Error('Unknown request: ' + method);
        out({ type: 'result', id, result: await fn(...args) ?? null });
      } catch (error) { out({ type: 'result', id, error: error?.message ?? String(error) }); }
    });
    socket.on('close', () => {
      clearTimeout(helloTimer);
      clearInterval(ping);
      if (!entry || entry.socket !== socket) return;
      entry.socket = null;
      entry.timer = setTimeout(() => {
        for (const [id, e] of clients) if (e === entry) clients.delete(id);
        entry.client.disconnect();
      }, keepClient);
    });
  });

  server.listen(port, () => {
    console.log('Texture server on port ' + port + '. Projects: ' + projects);
    if (!process.env.TEXTURE_ACCESS_KEY) console.log('Access key (also in ' + join(dataDir, 'access-key') + '): ' + key);
    else console.log('Access key: from TEXTURE_ACCESS_KEY');
  });
  const stop = () => { backend.stopAll(); process.exit(0); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
main().catch(error => { console.error(error); process.exit(1); });
