const { app, BrowserWindow, clipboard, dialog, ipcMain, protocol, session, shell } = require('electron');
const { execFile, spawn } = require('node:child_process');
const { basename, extname, isAbsolute, join, relative, resolve, sep } = require('node:path');
const { homedir } = require('node:os');
const { pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');
const { mkdir, readdir, readFile, rm, stat, writeFile } = require('node:fs/promises');

protocol.registerSchemesAsPrivileged([{ scheme: 'texture-artifact', privileges: { standard: true, secure: true, supportFetchAPI: false, corsEnabled: false } }]);

const page = join(__dirname, 'index.html');
const artifacts = join(app.getPath('userData'), 'artifacts');
const smoke = process.argv.includes('--smoke-test');
let win, workspace;

function emit(record) {
  if (win && !win.isDestroyed()) win.webContents.send('pi:event', record);
}

function assertParent(event) {
  if (event.sender !== win?.webContents || event.senderFrame?.url !== pathToFileURL(page).href) {
    throw Error('Unexpected IPC sender');
  }
}

function artifactPath(name) {
  if (typeof name !== 'string' || !/^[0-9a-f-]{36}\.html$/.test(name)) throw Error('Invalid artifact');
  return join(artifacts, name);
}

// Each open chat runs its own Pi process, so a chat can keep working while another is in front.
const chats = new Map();
const chatIdPattern = /^[0-9a-f-]{36}$/;

function stopChat(chatId) {
  const exiting = chats.get(chatId);
  chats.delete(chatId);
  if (!exiting) return;
  exiting.stdin.end();
  const timer = setTimeout(() => exiting.kill(), 2500);
  timer.unref();
  exiting.once('close', () => clearTimeout(timer));
}
function stopAll() { for (const chatId of [...chats.keys()]) stopChat(chatId); }

function send(chatId, record) {
  const proc = chats.get(chatId);
  if (!proc?.stdin.writable) throw Error('Pi is not connected');
  return new Promise((resolve, reject) => {
    proc.stdin.write(JSON.stringify(record) + '\n', error => error ? reject(error) : resolve());
  });
}

function setWorkspace(cwd) {
  stopAll();
  workspace = cwd;
  emit({ type: 'texture_workspace', cwd });
}

// One Pi per chat. A chat you open while the one you are on is idle takes over that chat's Pi (see adoptChat),
// so normally a single Pi runs; one that is still working keeps its own while the next chat gets a new one.
function startChat(chatId) {
  if (typeof chatId !== 'string' || !chatIdPattern.test(chatId) || chats.has(chatId) || !workspace) throw Error('Invalid chat');
  const args = ['--mode', 'rpc', ...(smoke ? ['--no-session', '--no-extensions'] : [])];
  // Only fixed arguments reach the Windows shell, to support the pi.cmd shim.
  const proc = spawn('pi', args, { cwd: workspace, windowsHide: true, shell: process.platform === 'win32' });
  proc.chatId = chatId;
  chats.set(chatId, proc);
  const live = () => chats.get(proc.chatId) === proc;
  let buffer = '', stderr = '';
  proc.stderr.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(-2000); });
  proc.stdout.setEncoding('utf8').on('data', chunk => {
    if (!live()) return;
    const lines = (buffer + chunk).split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      let record;
      try { record = JSON.parse(line); } catch { continue; }
      emit({ ...record, chatId: proc.chatId });
    }
  });
  proc.stdin.on('error', () => {}); // Writes report errors through send(); startup failures through the process.
  const ended = message => {
    if (!live()) return;
    chats.delete(proc.chatId);
    emit({ type: 'texture_offline', chatId: proc.chatId, message });
  };
  proc.on('error', error => ended('Could not start Pi. Check that pi is on PATH. ' + error.message));
  proc.on('close', (code, signal) => ended('Pi exited (' + (code ?? signal) + '). ' + stderr));
  return send(chatId, { type: 'get_state', id: randomUUID() });
}
// Hands a running Pi from one chat to another; false when there is none to hand over.
function adoptChat(fromId, toId) {
  if (typeof toId !== 'string' || !chatIdPattern.test(toId) || chats.has(toId)) throw Error('Invalid chat');
  const proc = chats.get(fromId);
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return false;
  chats.delete(fromId);
  proc.chatId = toId;
  chats.set(toId, proc);
  send(toId, { type: 'get_state', id: randomUUID() });
  return true;
}

function handle(channel, fn) {
  ipcMain.handle('pi:' + channel, (event, ...args) => {
    assertParent(event);
    return fn(...args);
  });
}

handle('artifact', async (source, name) => {
  if (typeof source !== 'string' || source.length > 3_000_000) throw Error('Invalid artifact');
  const path = artifactPath(name);
  await mkdir(artifacts, { recursive: true, mode: 0o700 });
  await writeFile(path, source, { mode: 0o600 });
  return name;
});
handle('openArtifact', async (name, title) => {
  artifactPath(name);
  if (typeof title !== 'string' || title.length > 200) throw Error('Invalid artifact title');
  const preview = new BrowserWindow({
    width: 1000, height: 760, minWidth: 420, minHeight: 320,
    title: title || 'Webpage preview', backgroundColor: '#ffffff',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  preview.setMenuBarVisibility(false);
  preview.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  preview.webContents.on('will-navigate', event => event.preventDefault());
  lockFrames(preview.webContents);
  await preview.loadURL(pageURLFor(name));
});
handle('openChat', chatId => startChat(chatId));
handle('adoptChat', (fromId, toId) => adoptChat(fromId, toId));
handle('closeChat', chatId => stopChat(chatId));
handle('folder', async () => {
  const { filePaths, canceled } = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  if (!canceled && filePaths[0] && win && !win.isDestroyed()) setWorkspace(filePaths[0]);
});
const imageTypes = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const imageLimit = 10 * 1024 * 1024;
handle('prompt', (chatId, message, images = []) => {
  if (typeof message !== 'string' || message.length > 200_000 || !Array.isArray(images) || images.length > 20) throw Error('Invalid prompt');
  for (const image of images) {
    if (image?.type !== 'image' || !Object.values(imageTypes).includes(image.mimeType) || typeof image.data !== 'string' || image.data.length > imageLimit * 4 / 3 + 4) throw Error('Invalid image');
  }
  if (!message.trim() && !images.length) throw Error('Invalid prompt');
  return send(chatId, { type: 'prompt', id: randomUUID(), message, ...(images.length ? { images: images.map(({ type, data, mimeType }) => ({ type, data, mimeType })) } : {}) });
});
// The composer's + button: images are attached to the prompt, other files become @path references Pi can read.
// Links in the chat. Web links open in the browser; file paths open in their default app, except files that could
// run as programs, which are shown in their folder instead. In the smoke test nothing is opened, only reported.
const runnable = new RegExp('\\.(?:exe|com|bat|cmd|msi|scr|ps1|vbs|jse|wsf|sh|bash|zsh|fish|command|tool|app|desktop|appimage|run|bin|jar|lnk|url|reg|deb|rpm|pkg|dmg|iso'
  + (process.platform === 'win32' ? '|js|py|pyw|pl|rb' : '') + ')$', 'i'); // Windows runs these scripts when opened.
function resolveLink(target) {
  if (typeof target !== 'string' || target.length > 4096 || !workspace) return null;
  let path = target.replace(/^file:\/\//i, '').replace(/:\d+(?::\d+)?$/, '');
  try { path = decodeURIComponent(path); } catch {}
  if (path.startsWith('~/')) path = join(homedir(), path.slice(2));
  return resolve(workspace, path);
}
handle('resolvePaths', async tokens => {
  if (!Array.isArray(tokens)) throw Error('Invalid paths');
  const found = {};
  await Promise.all(tokens.slice(0, 400).map(async token => {
    const path = resolveLink(token);
    if (!path) return;
    const info = await stat(path).catch(() => null);
    if (info && (info.isFile() || info.isDirectory())) found[token] = path;
  }));
  return found;
});
handle('openPath', async target => {
  const path = resolveLink(target);
  const info = path && await stat(path).catch(() => null);
  if (!info) throw Error('File not found: ' + target);
  const action = info.isFile() && (runnable.test(path) || (process.platform !== 'win32' && info.mode & 0o111)) ? 'reveal' : 'open';
  if (!smoke) {
    if (action === 'reveal') shell.showItemInFolder(path);
    else { const failure = await shell.openPath(path); if (failure) throw Error(failure); }
  }
  return { action, path };
});
// Copy buttons and /copy. The smoke test keeps the text instead of replacing what you have on the clipboard.
let smokeCopied;
handle('copyText', text => {
  if (typeof text !== 'string' || text.length > 5_000_000) throw Error('Invalid text');
  if (smoke) smokeCopied = text; else clipboard.writeText(text);
});
if (smoke) handle('smokeCopied', () => smokeCopied);
handle('openExternal', async url => {
  if (typeof url !== 'string' || !/^(?:https?:\/\/|mailto:)/i.test(url) || url.length > 8192) throw Error('Unsupported link');
  if (!smoke) await shell.openExternal(url);
  return { action: 'external', url };
});
handle('pickFiles', async () => {
  const { filePaths, canceled } = smoke
    ? { filePaths: [join(__dirname, 'main.cjs'), join(app.getPath('userData'), 'smoke pixel.png')] }
    : await dialog.showOpenDialog(win, { title: 'Attach files', defaultPath: workspace, properties: ['openFile', 'multiSelections'] });
  if (canceled) return [];
  return Promise.all(filePaths.map(async path => {
    const mimeType = imageTypes[extname(path).toLowerCase()];
    if (mimeType) {
      const { size } = await stat(path);
      if (size <= imageLimit) return { kind: 'image', name: basename(path), mimeType, data: (await readFile(path)).toString('base64') };
    }
    const inside = workspace && relative(workspace, path);
    return { kind: 'path', path: inside && !inside.startsWith('..' + sep) && inside !== '..' && !isAbsolute(inside) ? inside.split(sep).join('/') : path };
  }));
});
handle('abort', chatId => send(chatId, { type: 'abort', id: randomUUID() }));
// Pi RPC commands the renderer may send for slash commands, with the string parameters each one accepts.
const rpcCommands = {
  get_commands: [], get_state: [], get_messages: [], get_session_stats: [], get_last_assistant_text: [],
  get_available_models: [], set_model: ['provider', 'modelId'],
  get_available_thinking_levels: [], set_thinking_level: ['level'],
  compact: ['customInstructions'], set_session_name: ['name'], new_session: [],
  get_fork_messages: [], fork: ['entryId'], clone: [], export_html: ['outputPath'], switch_session: ['sessionPath'],
};
handle('rpc', (chatId, id, type, params = {}) => {
  const allowed = rpcCommands[type];
  if (!Object.hasOwn(rpcCommands, type) || typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id) || typeof params !== 'object' || !params) throw Error('Invalid command');
  for (const [key, value] of Object.entries(params)) {
    if (!allowed.includes(key) || typeof value !== 'string' || value.length > 10_000) throw Error('Invalid command parameter');
  }
  if (type === 'switch_session' && !listedSessions.has(params.sessionPath) && !usageOpened.has(params.sessionPath)) throw Error('Unknown session');
  return send(chatId, { ...params, type, id });
});
// Chat history: Pi saves each folder's sessions as JSONL files in its session directory (see Pi's sessions.md).
let listedSessions = new Set();
const usageOpened = new Set(); // chats opened from the Usage tab, which may be older than the history list
async function sessionRoot(cwd) {
  const agentDir = process.env.PI_CODING_AGENT_DIR || join(homedir(), '.pi', 'agent');
  let dir = process.env.PI_CODING_AGENT_SESSION_DIR;
  for (const settings of [join(cwd, '.pi', 'settings.json'), join(agentDir, 'settings.json')]) {
    if (dir) break;
    try { dir = JSON.parse(await readFile(settings, 'utf8')).sessionDir; } catch {}
  }
  dir = dir ? (isAbsolute(dir) ? dir : resolve(cwd, dir)) : join(agentDir, 'sessions');
  return join(dir, '--' + cwd.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-') + '--');
}
const sessionText = content => typeof content === 'string' ? content
  : (content ?? []).filter(block => block.type === 'text').map(block => block.text).join(' ');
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
handle('sessions', async () => {
  if (!workspace) return [];
  const dir = await sessionRoot(workspace);
  let files;
  try { files = (await readdir(dir)).filter(f => f.endsWith('.jsonl')).map(f => join(dir, f)); } catch { files = []; }
  const recent = (await Promise.all(files.map(async path => ({ path, modified: (await stat(path).catch(() => null))?.mtimeMs ?? 0 }))))
    .sort((a, b) => b.modified - a.modified).slice(0, 150); // read past the list's 60, since opening a chat touches its file
  const read = (await Promise.all(recent.map(s => readSession(s.path).catch(() => null)))).filter(Boolean);
  const byPath = new Map(read.map(s => [s.path, s]));
  for (const session of read) {
    if (!session.parent) continue;
    const original = byPath.get(session.parent) ?? await readSession(session.parent).catch(() => null);
    if (original) Object.assign(session, placeFork(session, original));
  }
  const sessions = read.filter(s => s.messages).sort((a, b) => b.modified - a.modified).slice(0, 60).map(({ ids, users, ...rest }) => rest);
  listedSessions = new Set(sessions.map(s => s.path));
  return sessions;
});

// The messages of a saved chat, read straight from its file so it shows while Pi is still opening it. Pi keeps a
// chat as a tree; the conversation on screen is the path from the latest entry back to the start.
handle('readTranscript', async path => {
  if (typeof path !== 'string' || (!listedSessions.has(path) && !usageOpened.has(path))) throw Error('Unknown session');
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
});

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
handle('files', async () => {
  if (!workspace) return [];
  const files = await gitFiles(workspace) ?? await walkFiles(workspace);
  const dirs = new Set();
  for (const file of files) for (let i = file.indexOf('/'); i !== -1; i = file.indexOf('/', i + 1)) dirs.add(file.slice(0, i + 1));
  return [...dirs, ...files];
});
handle('reply', (chatId, id, value) => {
  if (typeof id !== 'string' || !(value === null || typeof value === 'boolean' || typeof value === 'string')) {
    throw Error('Invalid extension reply');
  }
  const answer = value === null ? { cancelled: true } : typeof value === 'boolean' ? { confirmed: value } : { value };
  return send(chatId, { type: 'extension_ui_response', id, ...answer });
});

// Packages: what Pi has installed, with each extension, skill and prompt switchable, and the npm catalog of
// pi-package packages (what pi.dev/packages lists). Pi's own CLI and package manager make every change.
const smokeAgentDir = () => join(app.getPath('userData'), 'smoke-agent');
const packageEnv = () => smoke ? { ...process.env, PI_CODING_AGENT_DIR: smokeAgentDir() } : process.env;
// The pi on PATH is a launcher (managed install), a symlink into its package (npm), or a script inside it.
async function piPackageDir() {
  const { realpath } = require('node:fs/promises');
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
    { env: { ...packageEnv(), ELECTRON_RUN_AS_NODE: '1' }, timeout: 60_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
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
  return new Promise((resolve, reject) => execFile('pi', [command, source, '--no-approve'],
    { cwd: homedir(), env: packageEnv(), timeout: 5 * 60_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true, shell: process.platform === 'win32' },
    (error, stdout, stderr) => {
      const output = (stdout + stderr).replace(/\x1b\[[0-9;]*m/g, '').trim();
      error ? reject(Error(output.slice(-800) || error.message)) : resolve({ output: output.slice(-800) });
    }));
}
handle('packages', () => packageHelper('list'));
handle('togglePackageResource', (type, path, enabled) => {
  if (typeof path !== 'string' || path.length > 4096) throw Error('Invalid resource');
  return packageHelper('toggle', JSON.stringify({ type, path, enabled }));
});
handle('installPackage', source => piPackageCommand('install', source));
handle('removePackage', source => piPackageCommand('remove', source));
handle('searchPackages', async query => {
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
});
handle('showPackagePath', path => {
  if (typeof path !== 'string' || !isAbsolute(path)) throw Error('Invalid path');
  if (!smoke) shell.showItemInFolder(path);
  return { action: 'reveal', path };
});

// Usage: Pi saves each reply's tokens and cost in the session files, so adding them up needs no network or keys.
// Every folder's sessions are read (subagent runs are sessions nested under their parent chat's folder), each file
// once until it changes. A fork copies its original's replies with the same ids and times, so each counts once.
const usageFiles = new Map(); // path -> { mtimeMs, size, parsed }
async function sessionsDir() {
  const agentDir = process.env.PI_CODING_AGENT_DIR || join(homedir(), '.pi', 'agent');
  let dir = process.env.PI_CODING_AGENT_SESSION_DIR;
  if (!dir) try { dir = JSON.parse(await readFile(join(agentDir, 'settings.json'), 'utf8')).sessionDir; } catch {}
  return dir && isAbsolute(dir) ? dir : join(agentDir, 'sessions');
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
handle('usage', async () => {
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
});
handle('openSessionFile', async path => {
  if (typeof path !== 'string' || !usageFiles.has(path)) throw Error('Unknown session');
  const { cwd } = usageFiles.get(path).parsed;
  if (!cwd) throw Error('This session has no folder');
  const switched = cwd !== workspace;
  if (switched) setWorkspace(cwd);
  usageOpened.add(path);
  return { cwd, switched };
});

if (smoke) handle('smokeDataDir', () => app.getPath('userData'));
if (smoke) handle('smokeFrame', async () => {
  const frame = win.webContents.mainFrame.frames.find(frame => frame.url.startsWith('texture-artifact://preview/'));
  if (!frame) return undefined;
  // The sandboxed preview refuses injected scripts, so read the sanitized file it loaded.
  return readFile(artifactPath(decodeURIComponent(new URL(frame.url).pathname.slice(1))), 'utf8');
});

// Takes PATH from the user's login shell, as a terminal would have it, so the installed app finds pi.
function loginPath() {
  return new Promise(resolve => {
    execFile(process.env.SHELL || '/bin/sh', ['-ilc', 'printf "\\n__PATH__%s" "$PATH"'], { timeout: 5000, encoding: 'utf8' }, (_error, stdout) => {
      const found = /__PATH__(.*)$/.exec(stdout ?? '')?.[1]?.trim();
      if (found) process.env.PATH = [...new Set([...found.split(':'), ...(process.env.PATH ?? '').split(':')])].filter(Boolean).join(':');
      resolve();
    });
  });
}

async function open() {
  if (process.platform === 'darwin') app.dock?.setIcon(join(__dirname, 'icon.png'));
  win = new BrowserWindow({
    width: 1080, height: 800, minWidth: 420, minHeight: 540,
    backgroundColor: '#191816', show: !smoke, icon: join(__dirname, 'icon.png'),
    webPreferences: { preload: join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, additionalArguments: smoke ? ['--smoke-test'] : [] },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url).catch(error => console.error(error));
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', event => event.preventDefault());
  lockFrames(win.webContents);
  win.on('closed', () => { stopAll(); win = undefined; });
  await win.loadFile(page);
  // Started from an app menu, the folder is / and PATH may lack where Pi is installed (~/bin, nvm, ~/.local/bin).
  let cwd = process.env.TEXTURE_CWD || process.env.INIT_CWD || process.cwd();
  if (cwd === '/' || cwd === resolve(process.execPath, '..')) cwd = homedir();
  if (app.isPackaged && process.platform !== 'win32') await loginPath();
  if (smoke) {
    await writeSmokeSession(cwd);
    await writeSmokePackage();
    await writeFile(join(app.getPath('userData'), 'smoke-run.sh'), 'echo hi\n', { mode: 0o755 });
    await writeFile(join(app.getPath('userData'), 'smoke pixel.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  }
  setWorkspace(cwd);
  if (smoke) {
    const test = require('node:fs').readFileSync(join(__dirname, 'smoke.js'), 'utf8');
    await win.webContents.executeJavaScript(test);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Separate artifact window did not open')), 8000);
      const check = () => {
        const preview = BrowserWindow.getAllWindows().find(window => window !== win && window.getTitle() === 'Test preview');
        if (!preview || preview.webContents.isLoading()) return;
        const url = preview.webContents.getURL();
        clearTimeout(timer);
        preview.destroy();
        if (!url.startsWith('texture-artifact://preview/')) reject(Error('Separate artifact window loaded unexpected URL: ' + url));
        else resolve();
      };
      win.webContents.on('ipc-message', check);
      app.on('browser-window-created', check);
      setInterval(check, 100).unref();
    });
    console.log('Texture smoke test passed (Pi RPC + rich chat + artifact previews)');
    app.quit();
  }
}

// HTML renders run scripts, so keep every frame on its own preview page: no navigating to other pages, data: or web URLs.
function lockFrames(contents) {
  contents.on('will-frame-navigate', event => {
    if (!event.isMainFrame && !event.url.startsWith('texture-artifact://preview/')) event.preventDefault();
  });
}

// The smoke test reads and opens a fixture chat in a throwaway session directory, never the user's own sessions.
async function writeSmokeSession(cwd) {
  const root = join(app.getPath('userData'), 'smoke-sessions');
  await rm(root, { recursive: true, force: true });
  process.env.PI_CODING_AGENT_SESSION_DIR = root;
  const dir = await sessionRoot(cwd);
  await mkdir(dir, { recursive: true });
  const at = new Date(Date.now() - 3_600_000).toISOString(), ms = Date.now() - 3_600_000;
  const lines = [
    { type: 'session', version: 3, id: randomUUID(), timestamp: at, cwd },
    { type: 'message', id: 'a1', parentId: null, timestamp: at, message: { role: 'user', content: 'List the files', timestamp: ms } },
    { type: 'message', id: 'a2', parentId: 'a1', timestamp: at, message: { role: 'assistant', content: [{ type: 'text', text: 'Checking.' }, { type: 'toolCall', id: 'call-1', name: 'bash', arguments: { command: 'ls' } }], api: 'x', provider: 'x', model: 'x', usage: {}, stopReason: 'toolUse', timestamp: ms } },
    { type: 'message', id: 'a3', parentId: 'a2', timestamp: at, message: { role: 'toolResult', toolCallId: 'call-1', toolName: 'bash', content: [{ type: 'text', text: 'main.cjs' }], isError: false, timestamp: ms } },
    { type: 'message', id: 'a4', parentId: 'a3', timestamp: at, message: { role: 'assistant', content: [{ type: 'text', text: 'Fixture reply.' }], api: 'x', provider: 'x', model: 'x', usage: {}, stopReason: 'stop', timestamp: ms } },
    { type: 'session_info', id: 'a5', parentId: 'a4', timestamp: at, name: 'Fixture chat' },
    { type: 'message', id: 'a6', parentId: 'a5', timestamp: at, message: { role: 'user', content: 'Second question', timestamp: ms } },
    { type: 'message', id: 'a7', parentId: 'a6', timestamp: at, message: { role: 'assistant', content: [{ type: 'text', text: 'Second answer.' }], api: 'x', provider: 'x', model: 'x', usage: {}, stopReason: 'stop', timestamp: ms } },
  ];
  // Costs for the Usage tab: 0.10 + 0.25 in the chat, 0.05 in a subagent run under it, and a fork that copies the
  // first costed reply (same id and time), which must not count twice.
  lines[4].message.usage = { input: 100, output: 20, cacheRead: 0, cacheWrite: 0, cost: { total: 0.1 } };
  lines[7].message.usage = { input: 200, output: 40, cacheRead: 500, cacheWrite: 0, cost: { total: 0.25 } };
  const jsonl = list => list.map(line => JSON.stringify(line)).join('\n') + '\n';
  await writeFile(join(dir, 'fixture.jsonl'), jsonl(lines));
  const later = new Date(Date.now() - 1_800_000).toISOString();
  // A chat whose file changed last but whose last message is older: history lists it below the fixture.
  const older = new Date(Date.now() - 7_200_000).toISOString();
  await writeFile(join(dir, 'older.jsonl'), jsonl([{ ...lines[0], id: randomUUID(), timestamp: older },
    { type: 'message', id: 'o1', parentId: null, timestamp: older, message: { role: 'user', content: 'Older question', timestamp: Date.now() - 7_200_000 } },
    { type: 'session_info', id: 'o2', parentId: 'o1', timestamp: older, name: 'Older chat' }]));
  const other = await sessionRoot('/tmp/texture-smoke-other'); // another folder, so the chat history test is unaffected
  await mkdir(other, { recursive: true });
  await writeFile(join(other, 'fixture-copy.jsonl'), jsonl([{ ...lines[0], id: randomUUID(), timestamp: later, cwd: '/tmp/texture-smoke-other', parentSession: join(dir, 'fixture.jsonl') }, ...lines.slice(1, 5)]));
  await mkdir(join(dir, 'fixture', 'run-0'), { recursive: true });
  await writeFile(join(dir, 'fixture', 'run-0', 'session.jsonl'), jsonl([{ ...lines[0], id: randomUUID() },
    { type: 'message', id: 's1', parentId: null, timestamp: at, message: { role: 'assistant', content: [{ type: 'text', text: 'Sub.' }], provider: 'x', model: 'y', usage: { input: 10, output: 5, cost: { total: 0.05 } }, stopReason: 'stop', timestamp: ms } },
    { type: 'message', id: 's2', parentId: 's1', timestamp: at, message: { role: 'assistant', content: [{ type: 'text', text: 'Unpriced.' }], provider: 'x', model: 'y', usage: { input: 10, output: 5, cost: { total: -15 } }, stopReason: 'stop', timestamp: ms } }]));
}

// The packages test installs a local fixture package into a throwaway Pi config folder, never your own.
async function writeSmokePackage() {
  await rm(smokeAgentDir(), { recursive: true, force: true });
  const root = join(app.getPath('userData'), 'smoke-package');
  await rm(root, { recursive: true, force: true });
  const files = {
    'package.json': JSON.stringify({ name: 'pi-smoke-fixture', version: '1.0.0', keywords: ['pi-package'] }),
    'extensions/hello.js': 'export default function () {}\n',
    'skills/greet/SKILL.md': '---\nname: greet\ndescription: Says hello.\n---\nSay hello.\n',
    'prompts/review.md': '---\ndescription: Review the change\n---\nReview it.\n',
  };
  for (const [name, text] of Object.entries(files)) {
    await mkdir(join(root, name, '..'), { recursive: true });
    await writeFile(join(root, name), text);
  }
  if (smoke) handle('smokePackageDir', () => root);
}

function pageURLFor(name) { return 'texture-artifact://preview/' + encodeURIComponent(name); }

function fail(error) { console.error(error); stopAll(); app.exit(1); }
app.whenReady().then(async () => {
  // Texture itself never loads web content; refusing it here also keeps script-running renders offline.
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_details, callback) => callback({ cancel: true }));
  protocol.handle('texture-artifact', async request => {
    const url = new URL(request.url);
    if (url.hostname !== 'preview' || !/^\/[0-9a-f-]{36}\.html$/.test(url.pathname)) return new Response('Not found', { status: 404 });
    try {
      return new Response(await readFile(artifactPath(url.pathname.slice(1))), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
    } catch { return new Response('Not found', { status: 404 }); }
  });
  await open();
}).catch(fail);
app.on('activate', () => { if (!win) open().catch(fail); });
app.on('will-quit', () => { rm(artifacts, { recursive: true, force: true }).catch(() => {}); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
