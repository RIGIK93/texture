const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, powerMonitor, protocol, safeStorage, session, shell } = require('electron');
const { execFile } = require('node:child_process');
const { basename, dirname, isAbsolute, join, resolve } = require('node:path');
const { homedir } = require('node:os');
const { pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');
const { mkdir, readFile, rm, stat, writeFile } = require('node:fs/promises');
const { createBackend, attachment, mergeUsage } = require('./backend.cjs');
const { received } = require('./files.cjs');
const { createDevices } = require('./devices.cjs');
const { createHub } = require('./hub.cjs');
const { createBrowser } = require('./browser.cjs');
const piInstall = require('./piinstall.cjs');

protocol.registerSchemesAsPrivileged([{ scheme: 'texture-artifact', privileges: { standard: true, secure: true, supportFetchAPI: false, corsEnabled: false } }]);

// Pi can use the browser's page while it isn't being drawn (the window is minimized); without this it would miss clicks.
app.commandLine.appendSwitch('allow-pre-commit-input');
const page = join(__dirname, 'index.html');
const smoke = process.argv.includes('--smoke-test');
let win;

// Everything that is not Electron's own (starting Pi, chat history, packages, usage) is in backend.cjs, shared with
// the server. This window is its one client.
const smokeAgentDir = () => join(app.getPath('userData'), 'smoke-agent');
// The browser beside the chat. The question about a site is the system's window, so no page (or Pi) can answer it.
const browser = createBrowser({
  window: () => win && !win.isDestroyed() ? win : null,
  tell: record => { if (win && !win.isDestroyed()) win.webContents.send('pi:event', record); },
  ask: async host => (await dialog.showMessageBox(win, {
    type: 'question', title: 'Browser', message: 'Let Pi use ' + host + '?',
    detail: 'Pi can read this site and click and type in it, as you if you are signed in there. This lasts until you quit Texture.',
    buttons: ['Allow', 'Don’t allow'], defaultId: 1, cancelId: 1, noLink: true,
  })).response === 0,
  ...(smoke ? { partition: 'smoke-browser' } : {}), // in memory
});
const backend = createBackend({ smoke, browser, dataDir: app.getPath('userData'), piEnv: () => smoke ? { ...process.env, PI_CODING_AGENT_DIR: smokeAgentDir() } : process.env });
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
for (const [name, fn] of Object.entries(client.handlers)) if (name !== 'resolvePaths' && name !== 'usage') handle(name, fn);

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
for (const [name, fn] of Object.entries(browser.handlers)) handle(name, fn);
handle('folder', async () => {
  const { filePaths, canceled } = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  if (!canceled && filePaths[0] && win && !win.isDestroyed()) setWorkspace(filePaths[0]);
});
handle('pickPluginFolder', async () => {
  const { filePaths, canceled } = await dialog.showOpenDialog(win, { title: 'Choose plugin folder', properties: ['openDirectory'] });
  return canceled || !filePaths[0] ? null : filePaths[0];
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
// A file card's button (file-cards.js): shows the file in its folder, or saves a copy of one that is on a server.
handle('showFile', async target => {
  const file = await backend.files.locate(client, target);
  if (!file) throw Error('This file no longer exists.');
  if (!smoke) shell.showItemInFolder(file.path);
  return file.path;
});
handle('saveDeviceFile', async (id, target) => {
  const { name, data } = received(await hubHandlers.deviceCall(id, 'fileData', [target]));
  const { filePath, canceled } = await dialog.showSaveDialog(win, { defaultPath: join(app.getPath('downloads'), name) });
  if (!canceled && filePath) await writeFile(filePath, data);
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
// Files pasted into the message box from a file manager: attached the same way as files picked with +.
handle('attachPaths', paths => {
  if (!Array.isArray(paths) || paths.length > 100 || !paths.every(p => typeof p === 'string' && isAbsolute(p))) throw Error('Invalid paths');
  return Promise.all(paths.map(path => attachment(path, client.workspace)));
});
// Right-click in a window: the usual edit menu (Electron shows none by default), with spelling fixes in fields. Text
// selected in the chat gets Reply first (textureReply in renderer.js).
function editMenu(contents) {
  contents.on('context-menu', async (_event, params) => {
    const { editFlags: can, isEditable, selectionText, misspelledWord, dictionarySuggestions } = params;
    const items = [];
    if (isEditable && misspelledWord) {
      for (const word of dictionarySuggestions.slice(0, 5)) items.push({ label: word, click: () => contents.replaceMisspelling(word) });
      items.push({ label: 'Add to dictionary', click: () => contents.session.addWordToSpellCheckerDictionary(misspelledWord) }, { type: 'separator' });
    }
    if (isEditable) items.push({ role: 'cut', enabled: can.canCut }, { role: 'copy', enabled: can.canCopy }, { role: 'paste', enabled: can.canPaste }, { type: 'separator' }, { role: 'selectAll', enabled: can.canSelectAll });
    else if (selectionText.trim()) {
      const canReply = contents === win?.webContents && await contents.executeJavaScript('window.textureCanReply ? window.textureCanReply() : false').catch(() => false);
      if (canReply === true) items.push({ label: 'Reply', accelerator: keyFor('reply', 'CmdOrCtrl+Shift+Q'), registerAccelerator: false, click: () => contents.executeJavaScript('window.textureReply && window.textureReply()').catch(() => {}) }, { type: 'separator' });
      items.push({ role: 'copy', enabled: can.canCopy });
    }
    if (contents.isDestroyed()) return;
    if (items.length) Menu.buildFromTemplate(items).popup({ window: BrowserWindow.fromWebContents(contents) ?? undefined });
  });
}
app.on('web-contents-created', (_event, contents) => { if (contents.getType() === 'window') editMenu(contents); });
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

// Whether Pi is installed here, and installing it (see askForPi in renderer.js).
handle('piStatus', () => piInstall.status());
handle('installPi', async () => {
  await piInstall.install((step, done, total) => { if (win && !win.isDestroyed()) win.webContents.send('pi:event', { type: 'texture_setup', step, done, total }); });
  if (client.workspace) setWorkspace(client.workspace); // starts over, now with a Pi
});

// Devices: this computer and your Texture servers (devices.cjs). Chats on a server show in this window like local
// ones: calls for them go over that server's connection, and its events come back tagged with the device.
// The smoke test keeps its own device list, so it never reaches your servers (or waits on them).
const deviceDir = smoke ? join(app.getPath('userData'), 'smoke-devices') : app.getPath('userData');
if (smoke) require('fs').mkdirSync(deviceDir, { recursive: true });
let pushTimer, lastOnline = ''; // usage sent to servers: see pushUsageSoon below
const devices = createDevices({
  file: join(deviceDir, 'devices.json'),
  linksFile: join(deviceDir, 'handoffs.json'),
  legacy: join(deviceDir, 'server.json'),
  safeStorage,
  onEvent: (device, record) => { if (win && !win.isDestroyed()) win.webContents.send('pi:event', { ...record, device }); },
  onChange: () => { if (win && !win.isDestroyed()) win.webContents.send('pi:event', { type: 'texture_devices' }); pushUsageSoon(); },
});
const devicesReady = devices.load().catch(error => console.error(error));

// Usage across devices: the Usage tab adds up this computer's chats and every server's that is online (and what other
// computers sent those servers), and this computer sends its own to each server, so its Usage tab (on a phone, say)
// counts the chats here too. Sent every 10 minutes, when a server comes online, and whenever Usage opens here.
const withTimeout = (promise, ms, what) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(Error('No answer from ' + what)), ms))]);
function pushUsage(own) {
  for (const id of devices.online()) devices.conn(id).call('putUsage', devices.me(), own).catch(() => {});
}
function pushUsageSoon() {
  if (smoke) return;
  const online = devices.online?.().join() ?? '';
  if (online === lastOnline) return;
  lastOnline = online;
  clearTimeout(pushTimer);
  if (online) pushTimer = setTimeout(async () => pushUsage(await client.handlers.usage()), 5000);
}
if (!smoke) setInterval(async () => { await devicesReady; if (devices.online().length) pushUsage(await client.handlers.usage()); }, 10 * 60_000).unref?.();
// A server names its copy of a folder that moved there by its own path: count it under the path here.
function localPaths(id, usage) {
  const pairs = devices.linkedFolders().map(local => [devices.link(local).devices[id]?.remote, local]).filter(([remote]) => remote);
  const here = path => { if (typeof path !== 'string') return path; const pair = pairs.find(([r]) => path === r || path.startsWith(r + '/')); return pair ? pair[1] + path.slice(pair[0].length) : path; };
  return { ...usage, sessions: usage.sessions.map(s => ({ ...s, cwd: here(s.cwd) })) };
}
handle('usage', async () => {
  await devicesReady;
  const own = await client.handlers.usage();
  const me = devices.me();
  pushUsage(own);
  const parts = [{ device: { ...me, here: true }, usage: own }], others = new Map(), unreachable = [];
  await Promise.all(devices.ids().map(async id => {
    const name = devices.name(id);
    if (!devices.online().includes(id)) return unreachable.push(name);
    try {
      const shared = await withTimeout(devices.conn(id).call('usageShare', me.id), 30_000, name);
      parts.push({ device: { id, name }, usage: localPaths(id, shared.own) });
      // Another computer that sent its usage to several servers: its latest copy.
      for (const other of shared.others ?? []) if (!(others.get(other.device.id)?.device.at >= other.device.at)) others.set(other.device.id, other);
    } catch { unreachable.push(name); }
  }));
  return { ...mergeUsage([...parts, ...others.values()]), unreachable };
});
// A folder a server has now is read-only here (see moveChat in hub.cjs).
backend.setLock(cwd => { const owner = devices.ownerOf(cwd); return owner === 'local' ? null : devices.name(owner); });
// Matches the window background to the theme, so a resize or reload shows no flash of another colour.
handle('setTheme', bg => {
  if (win && !win.isDestroyed() && typeof bg === 'string' && /^#[0-9a-f]{6}$/i.test(bg)) win.setBackgroundColor(bg);
});
// The shortcuts as Settings has them (the page handles the keys; the menus only show them): action -> accelerator,
// or null for none. Anything that isn't a plain accelerator is left off rather than trusted.
let menuKeys = {};
handle('setShortcuts', keys => {
  if (!keys || typeof keys !== 'object') return;
  const valid = value => typeof value === 'string' && /^(CmdOrCtrl\+)?(Alt\+)?(Shift\+)?([A-Z0-9]|F\d{1,2}|[,./;'[\]\\\-=`]|Space|Enter|Backspace|Delete|Tab|Escape|Up|Down|Left|Right|Home|End|PageUp|PageDown|Insert)$/.test(value);
  menuKeys = Object.fromEntries(Object.entries(keys).map(([id, value]) => [id, valid(value) ? value : null]));
  appMenu();
});
// Brings the window to the front (a click on a "Pi finished" notification).
handle('focusWindow', () => { if (!win || win.isDestroyed()) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); });
powerMonitor.on('resume', () => devices.wakeAll());

// Conflicts: files changed on both sides since the last move. One choice settles them all; either way, what is
// replaced is kept in a backup.
async function decide(conflicts, movingSide, otherSide) {
  const list = conflicts.slice(0, 12).join('\n') + (conflicts.length > 12 ? '\n… and ' + (conflicts.length - 12) + ' more' : '');
  const { response } = await dialog.showMessageBox(win, {
    type: 'question', title: 'Changed in both places',
    message: conflicts.length + (conflicts.length === 1 ? ' file was' : ' files were') + ' changed both on ' + movingSide + ' and on ' + otherSide + ' since the chat last moved.',
    detail: list + '\n\nThe version you do not keep is saved in a backup folder.',
    buttons: ['Use ' + movingSide + '’s', 'Keep ' + otherSide + '’s', 'Cancel'], defaultId: 0, cancelId: 2, noLink: true,
  });
  return ['from', 'to', null][response];
}
const backupsDir = () => join(app.getPath('userData'), 'handoff-backups');
const progress = text => { if (win && !win.isDestroyed()) win.webContents.send('pi:event', { type: 'texture_handoff', text }); };
// Devices and moving projects between them (hub.cjs, shared with the phone's own server).
const hubHandlers = createHub({ devices, ready: devicesReady, backend, projects: join(app.getPath('home'), 'projects') }).handlersFor(client, {
  setWorkspace, decide, progress, backups: backupsDir(),
  setupBackups: () => join(app.getPath('userData'), 'pi-setup-backups', new Date().toISOString().replace(/[:.]/g, '-')),
});
for (const [name, fn] of Object.entries(hubHandlers)) handle(name, fn);

// The app menu. It keeps its shortcuts working, but on Linux and Windows the window has no title bar or menu bar:
// the ☰ button in its top corner opens this menu, which also minimizes, maximizes and closes the window, and the
// app's top bar moves it. (macOS keeps its own title bar and shows the menu in the system's menu bar.)
const tell = action => () => { if (win && !win.isDestroyed()) win.webContents.send('pi:event', { type: 'texture_menu', action }); };
// An action's keys for the menus: what Settings set, or the default until the page has said.
const keyFor = (id, fallback) => (id in menuKeys ? menuKeys[id] : fallback) ?? undefined;
function appMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [
      // The page handles these shortcuts itself (so the browser app has them too); the menu only shows them.
      { label: 'New chat', accelerator: keyFor('new', 'CmdOrCtrl+N'), registerAccelerator: false, click: tell('new') },
      { label: 'Open folder…', accelerator: keyFor('folder', 'CmdOrCtrl+O'), registerAccelerator: false, click: tell('folder') },
      { type: 'separator' },
      { label: 'Packages', accelerator: keyFor('packages', 'CmdOrCtrl+P'), registerAccelerator: false, click: tell('packages') },
      { label: 'Usage', accelerator: keyFor('usage', 'CmdOrCtrl+U'), registerAccelerator: false, click: tell('usage') },
      { label: 'Settings', accelerator: keyFor('settings', 'CmdOrCtrl+,'), registerAccelerator: false, click: tell('settings') },
      { type: 'separator' },
      process.platform === 'darwin' ? { role: 'close' } : { role: 'quit' },
    ] },
    { role: 'editMenu' },
    { label: 'View', submenu: [
      // Ctrl+B is the page's own shortcut; the menu shows it without taking it over.
      { label: 'Toggle sidebar', accelerator: keyFor('sidebar', 'CmdOrCtrl+B'), registerAccelerator: false, click: tell('sidebar') },
      { type: 'separator' },
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
      { type: 'separator' },
      { role: 'toggleDevTools' },
    ] },
    { label: 'Window', submenu: [
      { role: 'minimize' },
      { label: 'Maximize', click: () => { if (win?.isMaximized()) win.unmaximize(); else win?.maximize(); } },
      { role: 'togglefullscreen', label: 'Full screen' },
      { type: 'separator' },
      { role: 'close', label: 'Close window' },
    ] },
    { role: 'help', submenu: [
      { label: 'Texture on GitHub', click: () => shell.openExternal('https://github.com/RIGIK93/texture') },
      { label: 'Pi on GitHub', click: () => shell.openExternal('https://github.com/earendil-works/pi') },
    ] },
  ]));
}
// The window buttons in the top corner, and whether the window is maximized (for the middle button's icon).
handle('windowControl', action => {
  if (!win) return false;
  if (action === 'minimize') win.minimize();
  else if (action === 'maximize') { if (win.isMaximized()) win.unmaximize(); else win.maximize(); }
  else if (action === 'close') win.close();
  return win.isMaximized();
});
// The corner button: the menu opens under it (x, y in the page's pixels).
handle('appMenu', (x, y) => {
  if (!win) return;
  const zoom = win.webContents.getZoomFactor();
  Menu.getApplicationMenu()?.popup({ window: win, x: Math.round(x * zoom), y: Math.round(y * zoom) });
});

async function open() {
  if (process.platform === 'darwin') app.dock?.setIcon(join(__dirname, 'icon.png'));
  win = new BrowserWindow({
    width: 1080, height: 800, minWidth: 420, minHeight: 540,
    ...(process.platform === 'darwin' ? {} : { titleBarStyle: 'hidden' }), // no title bar: see appMenu
    backgroundColor: '#1f1e1d', show: !smoke, icon: join(__dirname, 'icon.png'),
    webPreferences: { preload: join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, additionalArguments: smoke ? ['--smoke-test'] : [] },
  });
  win.setMenuBarVisibility(false); // the ☰ button opens the menu; see appMenu
  for (const event of ['maximize', 'unmaximize']) win.on(event, () => win.webContents.send('pi:event', { type: 'texture_window', maximized: event === 'maximize' }));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url).catch(error => console.error(error));
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', event => event.preventDefault());
  lockFrames(win.webContents);
  win.on('closed', () => { if (process.platform !== 'darwin') backend.schedule.stop(); stopAll(); devices.closeAll(); win = undefined; browser.close(); });
  await win.loadFile(page);
  // Started from an app menu, the folder is / and PATH may lack where Pi is installed (~/bin, nvm, ~/.local/bin).
  let cwd = process.env.TEXTURE_CWD || process.env.INIT_CWD || process.cwd();
  if (cwd === '/' || cwd === resolve(process.execPath, '..')) cwd = homedir();
  await piInstall.refreshPath(app.isPackaged); // from a terminal the app has your PATH already
  if (smoke) {
    await writeSmokeSession(cwd);
    await writeSmokePackage();
    await writeFile(join(app.getPath('userData'), 'smoke-run.sh'), 'echo hi\n', { mode: 0o755 });
    await mkdir(join(app.getPath('userData'), 'uploads'), { recursive: true });
    await writeFile(join(app.getPath('userData'), 'uploads', 'smoke.pdf'), '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 400] >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
    await writeFile(join(app.getPath('userData'), 'smoke pixel.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  }
  setWorkspace(cwd);
  if (!smoke) backend.schedule.start();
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
  // Pi adds up every reply's cost for a chat's stats and fails on a reply with no cost record, so the fixture's
  // unpriced replies have one with no total (still unpriced for the Usage tab).
  for (const line of lines) if (line.message?.role === 'assistant' && !line.message.usage.cost) line.message.usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { total: null } };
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
    'README.md': '# Smoke fixture\n\nA package for the **smoke test**.\n',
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
  appMenu();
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
app.on('will-quit', () => { backend.schedule.stop(); rm(join(app.getPath('userData'), 'artifacts'), { recursive: true, force: true }).catch(() => {}); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
