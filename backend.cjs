// Texture's backend: starts Pi for each chat and reads what Pi saves (chat history, usage, packages). The desktop app
// (main.cjs) runs it in Electron's main process; the server (server.cjs) runs it for remote clients over a WebSocket.
// Electron-only parts (windows, native pickers, the clipboard, opening files) stay in main.cjs.
const { execFile, spawn } = require('node:child_process');
const { basename, extname, isAbsolute, join, relative, resolve, sep } = require('node:path');
const { homedir } = require('node:os');
const { randomUUID } = require('node:crypto');
const { mkdir, readdir, readFile, realpath, stat, writeFile } = require('node:fs/promises');

const chatIdPattern = /^[0-9a-f-]{36}$/;
const imageTypes = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const imageLimit = 10 * 1024 * 1024;
// Pi RPC commands clients may send for slash commands, with the string parameters each one accepts.
const rpcCommands = {
  get_commands: [], get_state: [], get_messages: [], get_session_stats: [], get_last_assistant_text: [],
  get_available_models: [], set_model: ['provider', 'modelId'],
  get_available_thinking_levels: [], set_thinking_level: ['level'],
  compact: ['customInstructions'], set_session_name: ['name'], new_session: [],
  get_fork_messages: [], fork: ['entryId'], clone: [], export_html: ['outputPath'], switch_session: ['sessionPath'],
};

const sessionText = content => typeof content === 'string' ? content
  : (content ?? []).filter(block => block.type === 'text').map(block => block.text).join(' ');
const agentDir = () => process.env.PI_CODING_AGENT_DIR || join(homedir(), '.pi', 'agent');

// options:
//   smoke       the smoke test is running: Pi starts without sessions or extensions
//   dataDir     where artifacts (HTML previews) are kept
//   piEnv()     environment for pi package commands
//   keepChats   the server: chats keep running when their client changes folder or disconnects
function createBackend({ smoke = false, dataDir, piEnv = () => process.env, keepChats = false } = {}) {
  const artifacts = join(dataDir, 'artifacts');
  const clients = new Set();
  // Each running chat's Pi, by chat id. A chat runs in the folder it was started in.
  const chats = new Map();
  // Chat events go to every client: each one shows the chats it knows. Numbered, so a client that reconnects can
  // catch up on what it missed (see eventsSince).
  let seq = 0;
  const recent = [];
  function broadcast(record) {
    record = { ...record, seq: ++seq };
    recent.push(record);
    if (recent.length > 20_000) recent.splice(0, 5_000);
    for (const client of clients) try { client.emit(record); } catch (error) { console.error(error); }
  }
  function eventsSince(since) {
    if (!(since >= 0) || since > seq) return null;
    if (since === seq) return [];
    if (!recent.length || recent[0].seq > since + 1) return null;
    return recent.filter(r => r.seq > since);
  }

  function stopChat(chatId) {
    const entry = chats.get(chatId);
    chats.delete(chatId);
    if (!entry) return;
    clearTimeout(entry.idleTimer);
    entry.proc.stdin.end();
    const timer = setTimeout(() => entry.proc.kill(), 2500);
    timer.unref();
    entry.proc.once('close', () => clearTimeout(timer));
  }
  function stopAll() { for (const chatId of [...chats.keys()]) stopChat(chatId); }

  function send(chatId, record) {
    const proc = chats.get(chatId)?.proc;
    if (!proc?.stdin.writable) throw Error('Pi is not connected');
    return new Promise((resolve, reject) => {
      proc.stdin.write(JSON.stringify(record) + '\n', error => error ? reject(error) : resolve());
    });
  }

  // A chat no client has open is stopped once it has been idle for a minute (on the server, where clients come and
  // go). A client that only lost its connection keeps its chats open for a while (see server.cjs).
  const idleLimit = 60_000;
  function checkIdle(entry) {
    clearTimeout(entry.idleTimer);
    if (!keepChats || entry.busy || [...clients].some(c => c.attached.has(entry.chatId))) return;
    entry.idleTimer = setTimeout(() => { if (chats.get(entry.chatId) === entry && !entry.busy) stopChat(entry.chatId); }, idleLimit);
    entry.idleTimer.unref?.();
  }

  // One Pi per chat. A chat you open while the one you are on is idle takes over that chat's Pi (see adoptChat),
  // so normally a single Pi runs; one that is still working keeps its own while the next chat gets a new one.
  function startChat(client, chatId) {
    if (typeof chatId !== 'string' || !chatIdPattern.test(chatId) || chats.has(chatId) || !client.workspace) throw Error('Invalid chat');
    const args = ['--mode', 'rpc', ...(smoke ? ['--no-session', '--no-extensions'] : [])];
    // Only fixed arguments reach the Windows shell, to support the pi.cmd shim.
    const proc = spawn(process.env.TEXTURE_PI || 'pi', args, { cwd: client.workspace, windowsHide: true, shell: process.platform === 'win32' });
    const entry = { chatId, proc, cwd: client.workspace, busy: false, sessionFile: null };
    chats.set(chatId, entry);
    client.attached.add(chatId);
    const live = () => chats.get(entry.chatId) === entry;
    let buffer = '', stderr = '';
    proc.stderr.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(-2000); });
    proc.stdout.setEncoding('utf8').on('data', chunk => {
      if (!live()) return;
      const lines = (buffer + chunk).split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        let record;
        try { record = JSON.parse(line); } catch { continue; }
        track(entry, record);
        broadcast({ ...record, chatId: entry.chatId });
      }
    });
    proc.stdin.on('error', () => {}); // Writes report errors through send(); startup failures through the process.
    const ended = message => {
      if (!live()) return;
      chats.delete(entry.chatId);
      clearTimeout(entry.idleTimer);
      broadcast({ type: 'texture_offline', chatId: entry.chatId, message });
    };
    proc.on('error', error => ended('Could not start Pi. Check that pi is on PATH. ' + error.message));
    proc.on('close', (code, signal) => ended('Pi exited (' + (code ?? signal) + '). ' + stderr));
    return send(chatId, { type: 'get_state', id: randomUUID() });
  }
  // What a reconnecting client needs to know about a running chat: whether it is working, and its session.
  function track(entry, record) {
    if (record.type === 'agent_start') { entry.busy = true; clearTimeout(entry.idleTimer); }
    if (record.type === 'agent_settled') { entry.busy = false; checkIdle(entry); }
    if (record.type === 'response' && record.success && record.data?.sessionFile !== undefined && record.command === 'get_state') entry.sessionFile = record.data.sessionFile ?? null;
  }
  // Hands a running Pi from one chat to another; false when there is none to hand over.
  function adoptChat(client, fromId, toId) {
    if (typeof toId !== 'string' || !chatIdPattern.test(toId) || chats.has(toId)) throw Error('Invalid chat');
    const entry = chats.get(fromId);
    if (!entry || entry.proc.exitCode !== null || entry.proc.signalCode !== null || entry.cwd !== client.workspace) return false;
    chats.delete(fromId);
    entry.chatId = toId;
    chats.set(toId, entry);
    client.attached.delete(fromId);
    client.attached.add(toId);
    send(toId, { type: 'get_state', id: randomUUID() });
    return true;
  }

  // Chat history: Pi saves each folder's sessions as JSONL files in its session directory (see Pi's sessions.md).
  async function sessionRoot(cwd) {
    let dir = process.env.PI_CODING_AGENT_SESSION_DIR;
    for (const settings of [join(cwd, '.pi', 'settings.json'), join(agentDir(), 'settings.json')]) {
      if (dir) break;
      try { dir = JSON.parse(await readFile(settings, 'utf8')).sessionDir; } catch {}
    }
    dir = dir ? (isAbsolute(dir) ? dir : resolve(cwd, dir)) : join(agentDir(), 'sessions');
    return join(dir, '--' + cwd.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-') + '--');
  }
  async function readSession(path) {
    let name, title, parent, lastSent, messages = 0;
    const ids = new Set(), users = []; // message entry ids, and your messages in order, to place forks (see below)
    const lines = (await readFile(path, 'utf8')).split('\n');
    try { parent = JSON.parse(lines[0]).parentSession; } catch {} // set on chats made by /fork or /clone
    for (const line of lines) {
      const id = /^\{"type":"message","id":"([^"]+)"/.exec(line)?.[1];
      if (id) ids.add(id);
      if (!line.includes('"session_info"') && !line.includes('"role":"user"')) continue;
      let entry;
      try { entry = JSON.parse(line); } catch { continue; }
      if (entry.type === 'session_info' && entry.name) name = entry.name;
      if (entry.type === 'message' && entry.message?.role === 'user') {
        messages++;
        const text = sessionText(entry.message.content).replace(/\s+/g, ' ').trim().slice(0, 120);
        title ??= text;
        users.push({ id: entry.id, text });
        lastSent = Date.parse(entry.timestamp) || entry.message.timestamp || lastSent;
      }
    }
    // Listed by when you last sent a message, not when the file last changed: opening a chat can write to it.
    const { mtimeMs } = await stat(path);
    return { path, name, title, parent, messages, ids, users, modified: lastSent ?? mtimeMs };
  }
  // A fork copies its original's entries with the same ids. The number of your messages they share says where it
  // branched (before your next message in the original), and its first message of its own names it.
  function placeFork(fork, original) {
    const own = fork.users.filter(u => !original.ids.has(u.id));
    return { shared: fork.users.length - own.length, branch: own[0]?.text };
  }

  // Project paths for @ completions: git's view of the project when it is a repository, otherwise a bounded walk.
  const fileLimit = 20_000;
  function gitFiles(cwd) {
    return new Promise(resolve => execFile('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd, maxBuffer: 32 * 1024 * 1024, windowsHide: true },
      (error, stdout) => resolve(error ? null : stdout.split('\n').filter(Boolean).slice(0, fileLimit))));
  }
  async function walkFiles(cwd) {
    const files = [], queue = [''];
    while (queue.length && files.length < fileLimit) {
      const dir = queue.shift();
      let entries;
      try { entries = await readdir(join(cwd, dir), { withFileTypes: true }); } catch { continue; }
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        const path = dir ? dir + '/' + entry.name : entry.name;
        if (entry.isDirectory()) queue.push(path); else if (entry.isFile()) files.push(path);
      }
    }
    return files;
  }

  // Packages: what Pi has installed, with each extension, skill and prompt switchable, and the npm catalog of
  // pi-package packages (what pi.dev/packages lists). Pi's own CLI and package manager make every change.
  // The pi on PATH is a launcher (managed install), a symlink into its package (npm), or a script inside it.
  async function piPackageDir() {
    for (const dir of (process.env.PATH ?? '').split(process.platform === 'win32' ? ';' : ':').filter(Boolean)) {
      const bin = await realpath(join(dir, 'pi')).catch(() => null);
      if (!bin) continue;
      const version = (await readFile(join(bin, '..', '..', 'install', 'current-version'), 'utf8').catch(() => '')).trim();
      if (/^[\w.+-]+$/.test(version)) return join(bin, '..', '..', 'install', 'releases', version, 'node_modules', '@earendil-works', 'pi-coding-agent');
      for (let up = resolve(bin, '..'); up !== resolve(up, '..'); up = resolve(up, '..')) {
        const name = await readFile(join(up, 'package.json'), 'utf8').then(text => JSON.parse(text).name, () => null);
        if (name === '@earendil-works/pi-coding-agent') return up;
      }
    }
    throw Error('Could not find Pi. Check that pi is on PATH.');
  }
  async function packageHelper(...args) {
    const helper = join(__dirname, 'packages.mjs').replace('app.asar' + sep, 'app.asar.unpacked' + sep);
    const piDir = await piPackageDir();
    const stdout = await new Promise((resolve, reject) => execFile(process.execPath, [helper, piDir, ...args],
      { env: { ...piEnv(), ELECTRON_RUN_AS_NODE: '1' }, timeout: 60_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
      (error, out, err) => out ? resolve(out) : reject(Error((err || error?.message || 'Pi packages failed').slice(-800)))));
    const result = JSON.parse(stdout);
    if (result.error) throw Error(result.error);
    return result;
  }
  // pi install and pi remove, with project files ignored: Texture manages your own (user) packages.
  const packageSource = source => typeof source === 'string' && source.length <= 500 && !/[\0\r\n]/.test(source)
    && /^(?:npm:[@\w]|git:|https:\/\/|ssh:\/\/|git@|\/|~\/|\.\.?\/)/.test(source);
  function piPackageCommand(command, source) {
    if (!packageSource(source)) throw Error('Not a package source: use npm:name, git:host/repo, an https:// URL or a path');
    if (source.startsWith('~/')) source = join(homedir(), source.slice(2));
    return new Promise((resolve, reject) => execFile(process.env.TEXTURE_PI || 'pi', [command, source, '--no-approve'],
      { cwd: homedir(), env: piEnv(), timeout: 5 * 60_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true, shell: process.platform === 'win32' },
      (error, stdout, stderr) => {
        const output = (stdout + stderr).replace(/\x1b\[[0-9;]*m/g, '').trim();
        error ? reject(Error(output.slice(-800) || error.message)) : resolve({ output: output.slice(-800) });
      }));
  }

  // Usage: Pi saves each reply's tokens and cost in the session files, so adding them up needs no network or keys.
  // Every folder's sessions are read (subagent runs are sessions nested under their parent chat's folder), each file
  // once until it changes. A fork copies its original's replies with the same ids and times, so each counts once.
  const usageFiles = new Map(); // path -> { mtimeMs, size, parsed }
  async function sessionsDir() {
    let dir = process.env.PI_CODING_AGENT_SESSION_DIR;
    if (!dir) try { dir = JSON.parse(await readFile(join(agentDir(), 'settings.json'), 'utf8')).sessionDir; } catch {}
    return dir && isAbsolute(dir) ? dir : join(agentDir(), 'sessions');
  }
  async function findSessionFiles(dir, depth = 0, found = []) {
    if (depth > 6 || found.length > 20_000) return found;
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return found; }
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await findSessionFiles(path, depth + 1, found);
      else if (entry.isFile() && entry.name.endsWith('.jsonl')) found.push(path);
    }
    return found;
  }
  function parseUsage(text) {
    const parsed = { replies: [] };
    for (const line of text.split('\n')) {
      if (!line.startsWith('{"type":"session"') && !line.includes('"usage"') && !line.includes('"session_info"') && !(parsed.title == null && line.includes('"role":"user"'))) continue;
      let entry;
      try { entry = JSON.parse(line); } catch { continue; }
      if (entry.type === 'session') Object.assign(parsed, { cwd: entry.cwd, started: Date.parse(entry.timestamp) || 0 });
      else if (entry.type === 'session_info' && entry.name) parsed.name = entry.name;
      else if (entry.type === 'message' && entry.message?.role === 'user' && parsed.title == null) parsed.title = sessionText(entry.message.content).replace(/\s+/g, ' ').trim().slice(0, 120);
      else if (entry.type === 'message' && entry.message?.role === 'assistant' && entry.message.usage) {
        const { usage: u, provider, model } = entry.message;
        parsed.replies.push([entry.id + '|' + entry.timestamp, Date.parse(entry.timestamp) || entry.message.timestamp || 0,
          // A negative cost is not a charge: OpenRouter lists variable-price routes (like openrouter/auto) at -1 per token.
          Number.isFinite(u.cost?.total) && u.cost.total >= 0 ? u.cost.total : null, u.input ?? 0, u.output ?? 0, u.cacheRead ?? 0, u.cacheWrite ?? 0, (provider ?? '?') + '/' + (model ?? '?')]);
      }
    }
    return parsed;
  }

  function artifactPath(name) {
    if (typeof name !== 'string' || !/^[0-9a-f-]{36}\.html$/.test(name)) throw Error('Invalid artifact');
    return join(artifacts, name);
  }

  // A client: one window of the desktop app, or one connection to the server. It has its own open folder, and the
  // chats it has open (attached) are kept running for it.
  function connect(emit) {
    const client = { emit, workspace: undefined, attached: new Set(), listedSessions: new Set(), usageOpened: new Set() };
    clients.add(client);
    function setWorkspace(cwd) {
      if (!keepChats) stopAll();
      else for (const chatId of client.attached) { client.attached.delete(chatId); const entry = chats.get(chatId); if (entry) checkIdle(entry); }
      client.workspace = cwd;
      emit({ type: 'texture_workspace', cwd });
    }
    function resolveLink(target) {
      if (typeof target !== 'string' || target.length > 4096 || !client.workspace) return null;
      let path = target.replace(/^file:\/\//i, '').replace(/:\d+(?::\d+)?$/, '');
      try { path = decodeURIComponent(path); } catch {}
      if (path.startsWith('~/')) path = join(homedir(), path.slice(2));
      return resolve(client.workspace, path);
    }
    const knownSession = path => typeof path === 'string' && (client.listedSessions.has(path) || client.usageOpened.has(path));

    const handlers = {
      artifact: async (source, name) => {
        if (typeof source !== 'string' || source.length > 3_000_000) throw Error('Invalid artifact');
        const path = artifactPath(name);
        await mkdir(artifacts, { recursive: true, mode: 0o700 });
        await writeFile(path, source, { mode: 0o600 });
        return name;
      },
      openChat: chatId => startChat(client, chatId),
      adoptChat: (fromId, toId) => adoptChat(client, fromId, toId),
      closeChat: chatId => {
        client.attached.delete(chatId);
        // On the server another client may have the chat open; it stops when nobody does (see checkIdle).
        if (!keepChats || ![...clients].some(c => c.attached.has(chatId))) stopChat(chatId);
      },
      // Chats that are running in this client's folder, for a client that (re)connects to pick up.
      running: () => [...chats.values()].filter(e => e.cwd === client.workspace)
        .map(({ chatId, busy, sessionFile }) => ({ chatId, busy, sessionFile })),
      attachChat: chatId => {
        const entry = chats.get(chatId);
        if (!entry || entry.cwd !== client.workspace) return false;
        client.attached.add(chatId);
        clearTimeout(entry.idleTimer);
        send(chatId, { type: 'get_state', id: randomUUID() });
        return { busy: entry.busy };
      },
      prompt: (chatId, message, images) => {
        images ??= [];
        if (typeof message !== 'string' || message.length > 200_000 || !Array.isArray(images) || images.length > 20) throw Error('Invalid prompt');
        for (const image of images) {
          if (image?.type !== 'image' || !Object.values(imageTypes).includes(image.mimeType) || typeof image.data !== 'string' || image.data.length > imageLimit * 4 / 3 + 4) throw Error('Invalid image');
        }
        if (!message.trim() && !images.length) throw Error('Invalid prompt');
        return send(chatId, { type: 'prompt', id: randomUUID(), message, ...(images.length ? { images: images.map(({ type, data, mimeType }) => ({ type, data, mimeType })) } : {}) });
      },
      abort: chatId => send(chatId, { type: 'abort', id: randomUUID() }),
      rpc: (chatId, id, type, params) => {
        params ??= {}; // null when it came as JSON
        const allowed = rpcCommands[type];
        if (!Object.hasOwn(rpcCommands, type) || typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id) || typeof params !== 'object' || !params) throw Error('Invalid command');
        for (const [key, value] of Object.entries(params)) {
          if (!allowed.includes(key) || typeof value !== 'string' || value.length > 10_000) throw Error('Invalid command parameter');
        }
        if (type === 'switch_session') {
          if (!knownSession(params.sessionPath)) throw Error('Unknown session');
          // Two Pis writing one session file would garble it.
          if ([...chats.values()].some(e => e.chatId !== chatId && e.sessionFile === params.sessionPath)) throw Error('This chat is already open on another device');
          const entry = chats.get(chatId);
          if (entry) entry.sessionFile = params.sessionPath;
        }
        return send(chatId, { ...params, type, id });
      },
      reply: (chatId, id, value) => {
        if (typeof id !== 'string' || !(value === null || typeof value === 'boolean' || typeof value === 'string')) throw Error('Invalid extension reply');
        const answer = value === null ? { cancelled: true } : typeof value === 'boolean' ? { confirmed: value } : { value };
        return send(chatId, { type: 'extension_ui_response', id, ...answer });
      },
      resolvePaths: async tokens => {
        if (!Array.isArray(tokens)) throw Error('Invalid paths');
        const found = {};
        await Promise.all(tokens.slice(0, 400).map(async token => {
          const path = resolveLink(token);
          if (!path) return;
          const info = await stat(path).catch(() => null);
          if (info && (info.isFile() || info.isDirectory())) found[token] = path;
        }));
        return found;
      },
      sessions: async () => {
        if (!client.workspace) return [];
        const dir = await sessionRoot(client.workspace);
        let files;
        try { files = (await readdir(dir)).filter(f => f.endsWith('.jsonl')).map(f => join(dir, f)); } catch { files = []; }
        const recentFiles = (await Promise.all(files.map(async path => ({ path, modified: (await stat(path).catch(() => null))?.mtimeMs ?? 0 }))))
          .sort((a, b) => b.modified - a.modified).slice(0, 150); // read past the list's 60, since opening a chat touches its file
        const read = (await Promise.all(recentFiles.map(s => readSession(s.path).catch(() => null)))).filter(Boolean);
        const byPath = new Map(read.map(s => [s.path, s]));
        for (const session of read) {
          if (!session.parent) continue;
          const original = byPath.get(session.parent) ?? await readSession(session.parent).catch(() => null);
          if (original) Object.assign(session, placeFork(session, original));
        }
        const sessions = read.filter(s => s.messages).sort((a, b) => b.modified - a.modified).slice(0, 60).map(({ ids, users, ...rest }) => rest);
        client.listedSessions = new Set(sessions.map(s => s.path));
        return sessions;
      },
      // The messages of a saved chat, read straight from its file so it shows while Pi is still opening it. Pi keeps a
      // chat as a tree; the conversation on screen is the path from the latest entry back to the start.
      readTranscript: async path => {
        if (!knownSession(path)) throw Error('Unknown session');
        const { size } = await stat(path);
        if (size > 40 * 1024 * 1024) return null;
        const byId = new Map();
        let last;
        for (const line of (await readFile(path, 'utf8')).split('\n')) {
          if (!line.startsWith('{')) continue;
          let entry;
          try { entry = JSON.parse(line); } catch { continue; }
          if (!entry.id || entry.type === 'session') continue;
          byId.set(entry.id, entry);
          last = entry;
        }
        const messages = [];
        for (let entry = last, guard = 0; entry && guard < 1_000_000; entry = byId.get(entry.parentId), guard++) {
          if (entry.type === 'message' && ['user', 'assistant', 'toolResult'].includes(entry.message?.role)) messages.push(entry.message);
        }
        return messages.reverse();
      },
      files: async () => {
        if (!client.workspace) return [];
        const files = await gitFiles(client.workspace) ?? await walkFiles(client.workspace);
        const dirs = new Set();
        for (const file of files) for (let i = file.indexOf('/'); i !== -1; i = file.indexOf('/', i + 1)) dirs.add(file.slice(0, i + 1));
        return [...dirs, ...files];
      },
      packages: () => packageHelper('list'),
      togglePackageResource: (type, path, enabled) => {
        if (typeof path !== 'string' || path.length > 4096) throw Error('Invalid resource');
        return packageHelper('toggle', JSON.stringify({ type, path, enabled }));
      },
      installPackage: source => piPackageCommand('install', source),
      removePackage: source => piPackageCommand('remove', source),
      searchPackages: async query => {
        if (typeof query !== 'string' || query.length > 200) throw Error('Invalid search');
        if (smoke) return [{ name: 'pi-smoke-catalog', version: '1.0.0', description: 'Catalog fixture for ' + (query || 'popular'), downloads: 12, url: 'https://www.npmjs.com/package/pi-smoke-catalog' }];
        const url = 'https://registry.npmjs.org/-/v1/search?size=40&text=' + encodeURIComponent(('keywords:pi-package ' + query).trim())
          + (query.trim() ? '' : '&popularity=1');
        const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
        if (!response.ok) throw Error('The package catalog did not answer (' + response.status + ')');
        return (await response.json()).objects.map(({ package: pkg, downloads }) => ({
          name: pkg.name, version: pkg.version, description: pkg.description ?? '', downloads: downloads?.weekly ?? 0,
          url: pkg.links?.npm || 'https://www.npmjs.com/package/' + pkg.name, homepage: pkg.links?.homepage || pkg.links?.repository,
        }));
      },
      usage: async () => {
        const root = await sessionsDir();
        const files = await findSessionFiles(root);
        const known = new Set(files);
        const sessions = [];
        await Promise.all(files.map(async path => {
          const info = await stat(path).catch(() => null);
          if (!info) return;
          let cached = usageFiles.get(path);
          if (!cached || cached.mtimeMs !== info.mtimeMs || cached.size !== info.size) {
            cached = { mtimeMs: info.mtimeMs, size: info.size, parsed: parseUsage(await readFile(path, 'utf8').catch(() => '')) };
            usageFiles.set(path, cached);
          }
          // A subagent run lives in a folder named after its parent session's file.
          let parent;
          for (let dir = resolve(path, '..'); dir.startsWith(root + sep) && !parent; dir = resolve(dir, '..')) if (known.has(dir + '.jsonl')) parent = dir + '.jsonl';
          sessions.push({ path, parent, ...cached.parsed });
        }));
        for (const path of usageFiles.keys()) if (!known.has(path)) usageFiles.delete(path);
        // Originals before their forks, so a copied reply is credited to the chat where it happened.
        sessions.sort((a, b) => (a.started ?? 0) - (b.started ?? 0) || a.path.localeCompare(b.path));
        const seen = new Set(), models = [], modelIndex = new Map(), replies = [], out = [];
        for (const session of sessions) {
          const index = out.length;
          out.push({ path: session.path, parent: session.parent, cwd: session.cwd, label: session.name || session.title || 'Untitled chat', started: session.started });
          for (const [key, t, cost, input, output, cacheRead, cacheWrite, model] of session.replies) {
            if (seen.has(key)) continue;
            seen.add(key);
            if (!modelIndex.has(model)) { modelIndex.set(model, models.length); models.push(model); }
            replies.push([t, cost, input, output, cacheRead, cacheWrite, modelIndex.get(model), index]);
          }
        }
        return { root, sessions: out, models, replies };
      },
      openSessionFile: async path => {
        if (typeof path !== 'string' || !usageFiles.has(path)) throw Error('Unknown session');
        const { cwd } = usageFiles.get(path).parsed;
        if (!cwd) throw Error('This session has no folder');
        const switched = cwd !== client.workspace;
        if (switched) setWorkspace(cwd);
        client.usageOpened.add(path);
        return { cwd, switched };
      },
    };
    return {
      handlers, setWorkspace, resolveLink,
      get workspace() { return client.workspace; },
      // A client that reconnects catches up on chat events; null when too much was missed.
      eventsSince,
      disconnect() {
        clients.delete(client);
        if (!keepChats) return stopAll();
        for (const chatId of client.attached) { const entry = chats.get(chatId); if (entry) checkIdle(entry); }
      },
    };
  }

  return { connect, stopAll, artifactPath, sessionRoot, imageTypes, imageLimit, get seq() { return seq; } };
}

// A picked file for the composer's + button: images are attached to the prompt, other files become @path references.
async function attachment(path, workspace) {
  const mimeType = imageTypes[extname(path).toLowerCase()];
  if (mimeType) {
    const { size } = await stat(path);
    if (size <= imageLimit) return { kind: 'image', name: basename(path), mimeType, data: (await readFile(path)).toString('base64') };
  }
  const inside = workspace && relative(workspace, path);
  return { kind: 'path', path: inside && !inside.startsWith('..' + sep) && inside !== '..' && !isAbsolute(inside) ? inside.split(sep).join('/') : path };
}

module.exports = { createBackend, attachment, imageTypes, imageLimit };
