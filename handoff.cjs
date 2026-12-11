// The desktop app's side of handing chats to the Texture server and back: moves the project (sync.cjs) and the chat's
// session file. The server's address and key are kept by main.cjs.
const { randomUUID } = require('node:crypto');
const { basename, join } = require('node:path');
const { mkdir, readFile, writeFile } = require('node:fs/promises');
const WebSocket = require('ws');
const sync = require('./sync.cjs');

// One connection to the server for the length of a handoff.
function connect(url, key) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url.replace(/^http/, 'ws').replace(/\/+$/, '') + '/ws', { maxPayload: 64 * 1024 * 1024 });
    const results = new Map();
    let nextId = 1, welcomed = false;
    const timer = setTimeout(() => { ws.terminate(); reject(Error('The server did not answer.')); }, 15_000);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', key, clientId: randomUUID() })));
    ws.on('message', data => {
      const m = JSON.parse(data);
      if (m.type === 'denied') { clearTimeout(timer); reject(Error('The server refused the access key.')); }
      if (m.type === 'welcome') {
        welcomed = true; clearTimeout(timer);
        resolve({
          call: (method, ...args) => new Promise((ok, fail) => {
            const id = nextId++;
            results.set(id, r => r.error != null ? fail(Error(r.error)) : ok(r.result));
            ws.send(JSON.stringify({ id, method, args }));
          }),
          close: () => ws.close(),
        });
      }
      if (m.type === 'result') { results.get(m.id)?.(m); results.delete(m.id); }
    });
    ws.on('error', error => { clearTimeout(timer); if (!welcomed) reject(Error('Could not reach the server: ' + error.message)); });
    ws.on('close', () => { for (const done of results.values()) done({ error: 'Lost the connection to the server' }); results.clear(); });
  });
}


// Moves a project and a chat in one direction.
//   server:     { url, key }
//   link:       { local, remote, base } for this project (base from the last handoff, or null)
//   direction:  'up' (laptop → server) or 'down'
//   session:    up: the local session file; down: the server's session file
//   decide(conflicts): resolves 'from' (take the moving side's version), 'to' (keep the other side's) or null (cancel)
//   localSessions(dir): the laptop's session folder for a project folder
//   backups:    where the laptop keeps what a handoff down replaces
//   progress(text)
async function handoff({ server, link, direction, session, decide, localSessions, backups, progress = () => {} }) {
  const conn = await connect(server.url, server.key);
  try {
    const handoffId = new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8);
    progress('Comparing files…');
    const [local, remote] = await Promise.all([sync.manifest(link.local), conn.call('syncManifest', link.remote)]);
    const up = direction === 'up';
    const from = up ? local : remote ?? {}, to = up ? remote ?? {} : local;
    const { copy, remove, conflicts } = sync.plan(from, to, link.base);
    if (conflicts.length) {
      progress('Changed in both places: choose which to keep…');
      const choice = await decide(conflicts);
      if (!choice) return null;
      if (choice === 'from') copy.push(...conflicts.filter(p => from[p])), remove.push(...conflicts.filter(p => !from[p]));
    }
    const write = up
      ? batch => conn.call('syncApply', link.remote, handoffId, batch)
      : batch => sync.applyBatch(link.local, join(backups, handoffId), batch);
    const read = up ? paths => sync.readBatch(link.local, paths) : paths => conn.call('syncRead', link.remote, paths);
    const sizes = Object.fromEntries(copy.map(p => [p, from[p].size]));
    let done = 0;
    for (const paths of sync.batches(copy, sizes)) {
      progress('Copying files… ' + done + ' of ' + copy.length);
      await write({ files: await read(paths) });
      done += paths.length;
    }
    if (remove.length) await write({ remove });

    // The chat goes along, its folder paths rewritten for the other side.
    progress('Moving the chat…');
    let moved;
    if (up) {
      const text = sync.moveSessionText(await readFile(session, 'utf8'), link.local, link.remote);
      moved = await conn.call('putSession', link.remote, basename(session), text);
    } else {
      await conn.call('setFolder', link.remote);
      const text = sync.moveSessionText(await conn.call('getSession', session), link.remote, link.local);
      const dir = await localSessions(link.local);
      await mkdir(dir, { recursive: true });
      moved = join(dir, basename(session));
      await writeFile(moved, text);
    }
    // The base for next time is the moving side as it is now. Anything the other side kept that differs from it (its
    // own changes, or its version of a conflict you chose to keep) then counts as that side's change, and moves next time.
    const base = up ? await sync.manifest(link.local) : await conn.call('syncManifest', link.remote) ?? {};
    return { session: moved, base, copied: copy.length, removed: remove.length, conflicts: conflicts.length };
  } finally { conn.close(); }
}

module.exports = { connect, handoff };
