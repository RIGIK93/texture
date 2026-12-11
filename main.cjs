const { app, BrowserWindow, clipboard, dialog, ipcMain, protocol, safeStorage, session, shell } = require('electron');
const { execFile } = require('node:child_process');
const { basename, dirname, isAbsolute, join, resolve } = require('node:path');
const { homedir } = require('node:os');
const { pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');
const { mkdir, readFile, rm, stat, writeFile } = require('node:fs/promises');
const { createBackend, attachment } = require('./backend.cjs');
const handoffs = require('./handoff.cjs');

protocol.registerSchemesAsPrivileged([{ scheme: 'texture-artifact', privileges: { standard: true, secure: true, supportFetchAPI: false, corsEnabled: false } }]);

const page = join(__dirname, 'index.html');
const smoke = process.argv.includes('--smoke-test');
let win;

// Everything that is not Electron's own (starting Pi, chat history, packages, usage) is in backend.cjs, shared with
// the server. This window is its one client.
const smokeAgentDir = () => join(app.getPath('userData'), 'smoke-agent');
const backend = createBackend({ smoke, dataDir: app.getPath('userData'), piEnv: () => smoke ? { ...process.env, PI_CODING_AGENT_DIR: smokeAgentDir() } : process.env });
const client = backend.connect(record => { if (win && !win.isDestroyed()) win.webContents.send('pi:event', record); });
const { artifactPath, sessionRoot } = backend;
const stopAll = () => backend.stopAll();
const setWorkspace = cwd => client.setWorkspace(cwd);

function assertParent(event) {
  if (event.sender !== win?.webContents || event.senderFrame?.url !== pathToFileURL(page).href) {
    throw Error('Unexpected IPC sender');
  }
}
function handle(channel, fn) {
  ipcMain.handle('pi:' + channel, (event, ...args) => {
    assertParent(event);
    return fn(...args);
  });
}
for (const [name, fn] of Object.entries(client.handlers)) handle(name, fn);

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
handle('folder', async () => {
  const { filePaths, canceled } = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  if (!canceled && filePaths[0] && win && !win.isDestroyed()) setWorkspace(filePaths[0]);
});
// Links in the chat. Web links open in the browser; file paths open in their default app, except files that could
// run as programs, which are shown in their folder instead. In the smoke test nothing is opened, only reported.
const runnable = new RegExp('\\.(?:exe|com|bat|cmd|msi|scr|ps1|vbs|jse|wsf|sh|bash|zsh|fish|command|tool|app|desktop|appimage|run|bin|jar|lnk|url|reg|deb|rpm|pkg|dmg|iso'
  + (process.platform === 'win32' ? '|js|py|pyw|pl|rb' : '') + ')$', 'i'); // Windows runs these scripts when opened.
handle('openPath', async target => {
  const path = client.resolveLink(target);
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
// The composer's + button: images are attached to the prompt, other files become @path references Pi can read.
handle('pickFiles', async () => {
  const { filePaths, canceled } = smoke
    ? { filePaths: [join(__dirname, 'main.cjs'), join(app.getPath('userData'), 'smoke pixel.png')] }
    : await dialog.showOpenDialog(win, { title: 'Attach files', defaultPath: client.workspace, properties: ['openFile', 'multiSelections'] });
  if (canceled) return [];
  return Promise.all(filePaths.map(path => attachment(path, client.workspace)));
});
handle('showPackagePath', path => {
  if (typeof path !== 'string' || !isAbsolute(path)) throw Error('Invalid path');
  if (!smoke) shell.showItemInFolder(path);
  return { action: 'reveal', path };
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

// Home server: a Texture server (server.cjs) that chats can be handed to, to keep working while the laptop sleeps.
// Its address and key are kept here, the key encrypted by the system keyring. Each project handed over remembers
// its folder on the server and the files both sides had after the last handoff (see sync.cjs).
const serverFile = () => join(app.getPath('userData'), 'server.json');
const linksFile = () => join(app.getPath('userData'), 'handoffs.json');
async function readJSON(path, fallback) { try { return JSON.parse(await readFile(path, 'utf8')); } catch { return fallback; } }
async function serverSettings() {
  const saved = await readJSON(serverFile(), null);
  if (!saved?.url) return null;
  try { return { url: saved.url, key: saved.plain ?? (await safeStorage.decryptStringAsync(Buffer.from(saved.key, 'base64'))).result }; } catch { return null; }
}
handle('serverSettings', async () => { const s = await serverSettings(); return s ? { url: s.url } : null; });
handle('setServer', async (url, key) => {
  if (typeof url !== 'string' || typeof key !== 'string' || key.length < 24 || key.length > 500) throw Error('Enter the server address and its access key.');
  let origin;
  try { origin = new URL(url.trim()).origin; } catch { throw Error('That is not a web address.'); }
  if (!/^https?:/.test(origin)) throw Error('The address should start with https://');
  const conn = await handoffs.connect(origin, key.trim()); // checks the address and key
  conn.close();
  const encrypted = await safeStorage.isAsyncEncryptionAvailable();
  await writeFile(serverFile(), JSON.stringify(encrypted ? { url: origin, key: (await safeStorage.encryptStringAsync(key.trim())).toString('base64') } : { url: origin, plain: key.trim() }), { mode: 0o600 });
  return { url: origin, encrypted };
});
handle('forgetServer', () => rm(serverFile(), { force: true }));

// The server's own page, in a window of its own: its own browser storage, and nothing but the server reachable.
let serverWin;
async function openServerWindow({ folder, open: sessionPath } = {}) {
  const server = await serverSettings();
  if (!server) throw Error('Set up your home server first.');
  const part = session.fromPartition('persist:texture-server');
  const origin = server.url;
  part.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    let ok = false;
    try { const u = new URL(details.url); ok = u.origin === origin || u.origin === origin.replace(/^http/, 'ws') || u.protocol === 'devtools:'; } catch {}
    callback({ cancel: !ok });
  });
  const hash = '#key=' + encodeURIComponent(server.key) + (folder ? '&folder=' + encodeURIComponent(folder) : '') + (sessionPath ? '&open=' + encodeURIComponent(sessionPath) : '');
  if (serverWin && !serverWin.isDestroyed()) { await serverWin.loadURL(origin + '/' + hash); serverWin.focus(); return; }
  serverWin = new BrowserWindow({
    width: 1080, height: 800, minWidth: 380, minHeight: 500, title: 'Texture · Server', backgroundColor: '#191816', icon: join(__dirname, 'icon.png'),
    webPreferences: { partition: 'persist:texture-server', preload: join(__dirname, 'server-preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  serverWin.setMenuBarVisibility(false);
  serverWin.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(origin + '/artifact/')) return { action: 'allow', overrideBrowserWindowOptions: { width: 1000, height: 760, webPreferences: { partition: 'persist:texture-server', sandbox: true, contextIsolation: true } } };
    if (/^https?:\/\//.test(url)) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
  serverWin.webContents.on('will-navigate', event => { if (!event.url.startsWith(origin + '/')) event.preventDefault(); });
  serverWin.on('closed', () => { serverWin = undefined; });
  await serverWin.loadURL(origin + '/' + hash);
}
handle('openServerWindow', () => openServerWindow());

// Conflicts: files changed on both sides since the last handoff. One choice settles them all; either way, what is
// replaced is kept in a backup.
async function decide(conflicts, movingSide, otherSide, parent) {
  const list = conflicts.slice(0, 12).join('\n') + (conflicts.length > 12 ? '\n… and ' + (conflicts.length - 12) + ' more' : '');
  const { response } = await dialog.showMessageBox(parent, {
    type: 'question', title: 'Changed in both places',
    message: conflicts.length + (conflicts.length === 1 ? ' file was' : ' files were') + ' changed both on the ' + movingSide + ' and on the ' + otherSide + ' since the last handoff.',
    detail: list + '\n\nThe version you do not keep is saved in a backup folder.',
    buttons: ['Use the ' + movingSide + '’s', 'Keep the ' + otherSide + '’s', 'Cancel'], defaultId: 0, cancelId: 2, noLink: true,
  });
  return ['from', 'to', null][response];
}
const backupsDir = () => join(app.getPath('userData'), 'handoff-backups');
let handingOff = false;
async function withHandoff(fn) {
  if (handingOff) throw Error('A handoff is already running.');
  handingOff = true;
  try { return await fn(); } finally { handingOff = false; }
}
const progress = text => { if (win && !win.isDestroyed()) win.webContents.send('pi:event', { type: 'texture_handoff', text }); };

// Send to server: the open folder and this chat go to the server, which carries on from there.
handle('sendToServer', sessionFile => withHandoff(async () => {
  const server = await serverSettings();
  if (!server) throw Error('Set up your home server first.');
  const local = client.workspace;
  if (typeof sessionFile !== 'string' || dirname(sessionFile) !== await sessionRoot(local)) throw Error('Send a saved chat from this folder.');
  const links = await readJSON(linksFile(), {});
  let link = links[local];
  if (!link) {
    const conn = await handoffs.connect(server.url, server.key);
    const { projects } = await conn.call('syncInfo').finally(() => conn.close());
    link = { remote: projects + '/' + basename(local).replace(/[^\w.-]+/g, '-'), base: null };
  }
  const result = await handoffs.handoff({
    server, link: { local, ...link }, direction: 'up', session: sessionFile, progress,
    decide: conflicts => decide(conflicts, 'laptop', 'server', win), localSessions: sessionRoot, backups: backupsDir(),
  });
  if (!result) return null;
  links[local] = { remote: link.remote, base: result.base };
  await writeFile(linksFile(), JSON.stringify(links), { mode: 0o600 });
  await openServerWindow({ folder: link.remote, open: result.session });
  return { remote: link.remote, copied: result.copied, removed: result.removed };
}));

// Bring back (from the server window): the server's folder and chat come back to the laptop.
ipcMain.handle('texture:bringBack', async (event, { folder, sessionFile } = {}) => {
  if (!serverWin || event.sender !== serverWin.webContents) throw Error('Unexpected sender');
  return withHandoff(async () => {
    const server = await serverSettings();
    if (typeof folder !== 'string' || typeof sessionFile !== 'string') throw Error('Bring back a saved chat.');
    const links = await readJSON(linksFile(), {});
    let local = Object.keys(links).find(path => links[path].remote === folder);
    if (!local) {
      const { filePaths, canceled } = await dialog.showOpenDialog(serverWin, { title: 'Where should this project go on the laptop?', properties: ['openDirectory', 'createDirectory'], defaultPath: join(homedir(), basename(folder)) });
      if (canceled || !filePaths[0]) return null;
      local = filePaths[0];
    }
    const result = await handoffs.handoff({
      server, link: { local, remote: folder, base: links[local]?.base ?? null }, direction: 'down', session: sessionFile,
      decide: conflicts => decide(conflicts, 'server', 'laptop', serverWin), localSessions: sessionRoot, backups: backupsDir(),
      progress: text => serverWin?.webContents.send('texture:progress', text),
    });
    if (!result) return null;
    links[local] = { remote: folder, base: result.base };
    await writeFile(linksFile(), JSON.stringify(links), { mode: 0o600 });
    if (client.workspace !== local) setWorkspace(local);
    if (win && !win.isDestroyed()) { win.webContents.send('pi:event', { type: 'texture_open_session', path: result.session }); win.show(); win.focus(); }
    return { local, copied: result.copied, removed: result.removed };
  });
});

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
  require('./sync.cjs').pruneBackups(backupsDir()).catch(() => {});
}).catch(fail);
app.on('activate', () => { if (!win) open().catch(fail); });
app.on('will-quit', () => { rm(join(app.getPath('userData'), 'artifacts'), { recursive: true, force: true }).catch(() => {}); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
