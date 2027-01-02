// Texture's backend: starts Pi for each chat and reads what Pi saves (chat history, usage, packages). The desktop app
// (main.cjs) runs it in Electron's main process; the server (server.cjs) runs it for remote clients over a WebSocket.
// Electron-only parts (windows, native pickers, the clipboard, opening files) stay in main.cjs.
const { execFile, spawn } = require('node:child_process');
const { basename, extname, isAbsolute, join, relative, resolve, sep } = require('node:path');
const { homedir } = require('node:os');
const { randomUUID } = require('node:crypto');
const { mkdir, open, readdir, readFile, realpath, stat, writeFile } = require('node:fs/promises');
const registry = require('./registry.cjs');
const { createQueues } = require('./queue.cjs');
const { createBranches } = require('./branches.cjs');
const { createScheduler, runInChat, reminderText } = require('./schedule.cjs');
const { scheduleQuestion, runScheduleTool } = require('./schedule-tool.cjs');
const { createFiles } = require('./files.cjs');
const { createPluginStore } = require('./plugins-store.cjs');
const { validZone } = require('./schedule-times.js');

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

// What changes a chat's saved session (or starts one): refused in a project another device holds (see setLock).
const writingCommands = new Set(['set_model', 'set_thinking_level', 'compact', 'set_session_name', 'fork', 'clone']);

// Pi notes in the text when it shrank an attached image (for the model, about coordinates); it's left out of titles.
const imageNote = /\n*\[Image: original \d+x\d+, displayed at \d+x\d+\. Multiply coordinates by [\d.]+ to map to original image\.\]/g;
const sessionText = content => (typeof content === 'string' ? content
  : (content ?? []).filter(block => block.type === 'text').map(block => block.text).join(' ')).replace(imageNote, '');
// Texture's own Pi extensions, each switchable in Packages. key: its setting (on unless false).
const ownExtensions = [['widgets', 'visualize.mjs', 'Widgets · show_widget'], ['scheduling', 'schedule.mjs', 'Scheduling · schedule_task'], ['browser', 'browser.mjs', 'Browser · browser'], ['monitor', 'monitor.mjs', 'Monitor · monitor'], ['buffers', 'buffers.mjs', 'Buffers · call_buffer']]
  .map(([key, file, name]) => ({ key, name, path: join(__dirname, 'pi', file).replace('app.asar' + sep, 'app.asar.unpacked' + sep) }));
const agentDir = () => process.env.PI_CODING_AGENT_DIR || join(homedir(), '.pi', 'agent');

// options:
//   smoke       the smoke test is running: Pi starts without sessions or extensions
//   dataDir     where artifacts (HTML previews) are kept
//   piEnv()     environment for pi package commands
//   keepChats   the server: chats keep running when their client changes folder or disconnects
//   alwaysOn    this process keeps running by itself, so scheduled tasks run on time (a server, not an app)
//   browser     the desktop app's browser (browser.cjs), for Pi's browser tool: tool(params, { chatId, busy })
//   projects    the server's projects folder: scheduled tasks can run in any folder in it
function createBackend({ smoke = false, dataDir, piEnv = () => process.env, keepChats = false, alwaysOn = false, browser, projects } = {}) {
  const artifacts = join(dataDir, 'artifacts');
  // Texture's own settings on this device: which of its extensions are off. The smoke test keeps them in memory.
  const settingsFile = join(dataDir, 'texture-settings.json');
  let settings = {};
  if (!smoke) try { settings = JSON.parse(require('node:fs').readFileSync(settingsFile, 'utf8')) ?? {}; } catch {}
  // The longest a reply can be, in tokens (pi/limit.mjs reads it from the settings file). 0: as long as the model can.
  const replyLimit = () => Number.isInteger(settings.replyLimit) && settings.replyLimit >= 0 ? settings.replyLimit : 64000;
  // Always on, unlike the others: they are how Texture itself works with Pi.
  const needed = ['limit.mjs', 'branches.mjs'].map(file => ({ path: join(__dirname, 'pi', file).replace('app.asar' + sep, 'app.asar.unpacked' + sep) }));
  const extensionOn = ({ key }) => settings[key] !== false;
  const extensions = ownExtensions.filter(({ key }) => key !== 'browser' || browser); // what this device has
  async function saveSetting(key, value) {
    settings = { ...settings, [key]: value };
    if (!smoke) await writeFile(settingsFile, JSON.stringify(settings, null, 2));
  }
  const clients = new Set();
  // A project is worked on in one place at a time. lockedBy(folder): the device that has it now, or null when it is here.
  let lockedBy = () => null;
  const checkLock = cwd => {
    const holder = cwd && lockedBy(cwd);
    if (holder) throw Error('This project is on ' + holder + ' now. Move it here to continue.');
  };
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

  // Messages waiting for Pi to finish (see queue.cjs).
  const queues = createQueues({
    dir: smoke ? null : join(dataDir, 'queues'),
    send: (entry, record) => send(entry.chatId, record),
    changed: entry => { if (chats.get(entry.chatId) === entry) broadcast({ type: 'texture_queue', chatId: entry.chatId, queue: queues.view(entry) }); },
    move: async (entry, branch) => {
      clearTimeout(entry.idleTimer);
      if (!entry.busy) Object.assign(entry, { busy: true, since: Date.now() });
      try { await branches.move(entry, branch); } catch (error) { entry.busy = false; checkIdle(entry); throw error; }
    },
    // The clients still show the chat as working: these end that, and say what went wrong unless you stopped it.
    stuck: (entry, error) => broadcast({ type: 'response', chatId: entry.chatId, busy: false, ...(error.message === 'Stopped' ? { command: 'abort', success: true } : { command: 'prompt', success: false, error: error.message }) }),
  });
  // Asks a chat's Pi something for the backend itself: clients don't see the answer.
  function ask(entry, record) {
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      (entry.asked ??= new Map()).set(id, { resolve, reject });
      send(entry.chatId, { ...record, id }).catch(error => { entry.asked.delete(id); reject(error); });
    });
  }
  function answeredHere(entry, record) {
    const asked = record.type === 'response' && entry.asked?.get(record.id);
    if (!asked) return false;
    entry.asked.delete(record.id);
    if (record.success) asked.resolve(record.data); else asked.reject(Error(record.error));
    return true;
  }
  const branches = createBranches({ ask, broadcast });
  function forget(entry) { // its Pi is gone
    for (const { reject } of entry.asked?.values() ?? []) reject(Error('Pi is not connected'));
    branches.ended(entry);
  }

  function stopChat(chatId) {
    const entry = chats.get(chatId);
    chats.delete(chatId);
    if (!entry) return;
    forget(entry);
    entry.onEnd?.({ closed: true });
    entry.reminder?.over({ status: 'interrupted', error: 'Its chat was closed before it finished.' });
    clearTimeout(entry.idleTimer);
    entry.proc.stdin.end();
    const timer = setTimeout(() => entry.proc.kill(), 2500);
    timer.unref();
    entry.proc.once('close', () => clearTimeout(timer));
  }
  // A scheduled task's run (unattended) isn't the open folder's: it goes on when that changes.
  function stopAll({ unattended = true } = {}) { for (const [chatId, entry] of [...chats]) if (unattended || !entry.unattended) stopChat(chatId); }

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
    if (!keepChats || entry.busy || watching(entry) || [...clients].some(c => c.attached.has(entry.chatId))) return;
    entry.idleTimer = setTimeout(() => { if (chats.get(entry.chatId) === entry && !entry.busy && !watching(entry)) stopChat(entry.chatId); }, idleLimit);
    entry.idleTimer.unref?.();
  }

  // One Pi per chat. A chat you open while the one you are on is idle takes over that chat's Pi (see adoptChat),
  // so normally a single Pi runs; one that is still working keeps its own while the next chat gets a new one.
  function startChat(client, chatId, extra = []) {
    if (typeof chatId !== 'string' || !chatIdPattern.test(chatId) || chats.has(chatId) || !client.workspace) throw Error('Invalid chat');
    // Texture's own extensions load even with --no-extensions, unless turned off in Packages; Pi reads them outside the asar.
    // The smoke test's chats go in its throwaway folder. --no-session is not enough: Pi still saves forks, and newer
    // versions then save them among your own chats.
    const smokeDir = smoke && process.env.PI_CODING_AGENT_SESSION_DIR;
    const args = ['--mode', 'rpc', ...(smoke ? [...(smokeDir ? ['--session-dir', sessionFolder(smokeDir, client.workspace)] : ['--no-session']), '--no-extensions'] : []),
      ...[...needed, ...extensions.filter(extensionOn)].flatMap(({ path }) => ['--extension', process.platform === 'win32' ? '"' + path + '"' : path]), ...extra];
    // Only fixed arguments reach the Windows shell, to support the pi.cmd shim.
    const proc = spawn(process.env.TEXTURE_PI || 'pi', args, { cwd: client.workspace, env: { ...process.env, TEXTURE_SETTINGS: settingsFile }, windowsHide: true, shell: process.platform === 'win32' });
    const entry = { chatId, proc, cwd: client.workspace, busy: false, sessionFile: null };
    queues.start(entry);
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
        if (record.type === 'extension_ui_request' && record.method === 'input' && record.title === scheduleQuestion) { answerSchedule(entry, record); continue; }
        if (browser && record.type === 'extension_ui_request' && record.method === 'input' && record.title === 'texture:browser') { answerBrowser(entry, record); continue; }
        if (record.type === 'extension_ui_request' && record.method === 'input' && record.title === 'texture:monitor') { answerMonitor(entry, record); continue; }
        if (record.type === 'extension_ui_request' && record.method === 'input' && record.title === 'texture:call_buffer' && entry.unattended) {
          send(entry.chatId, { type: 'extension_ui_response', id: record.id, value: JSON.stringify({ error: 'A scheduled run cannot call UI buffers.' }) }).catch(() => {});
          continue;
        }
        if (answeredHere(entry, record) || branches.took(entry, record)) continue;
        if (record.type === 'response' && ['switch_session', 'new_session', 'fork', 'clone'].includes(record.command)) entry.tree = null;
        const queued = track(entry, record);
        if (record.type === 'agent_settled' && entry.watch) setImmediate(showMonitors, entry); // Stop can leave its events waiting
        followReminder(entry, record, queued);
        const shown = entry.onRecord?.(record, queued); // undefined: as it is; null: not at all
        if (shown !== null) broadcast({ ...shown ?? record, chatId: entry.chatId, ...(queued ? { queued } : {}),
          ...(record.type === 'response' && ['prompt', 'abort'].includes(record.command) ? { busy: entry.pi.running || queues.pending(entry) } : {}) });
      }
    });
    proc.stdin.on('error', () => {}); // Writes report errors through send(); startup failures through the process.
    const ended = message => {
      if (!live()) return;
      chats.delete(entry.chatId);
      clearTimeout(entry.idleTimer);
      forget(entry);
      entry.onEnd?.({ message });
      entry.reminder?.over({ status: 'failed', error: message });
      broadcast({ type: 'texture_offline', chatId: entry.chatId, message });
    };
    proc.on('error', error => ended('Could not start Pi. Check that pi is on PATH. ' + error.message));
    // A Pi that was killed could not stop what it watched.
    proc.on('close', () => { if (process.platform !== 'win32') for (const { pid } of entry.watch?.monitors ?? []) if (pid > 1) try { process.kill(-pid, 'SIGKILL'); } catch {} });
    proc.on('close', (code, signal) => ended('Pi exited (' + (code ?? signal) + '). ' + stderr));
    // A Pi that could not start can't take this either; the handlers above say why.
    return send(chatId, { type: 'get_state', id: randomUUID() }).catch(() => {});
  }
  // What a reconnecting client needs to know about a running chat: whether it is working, and its session.
  // True when Pi has finished but goes on with a queued message: the chat stays busy.
  function track(entry, record) {
    const queued = queues.track(entry, record);
    if (record.type === 'agent_start') { if (!entry.busy) entry.since = Date.now(); entry.busy = true; clearTimeout(entry.idleTimer); }
    if (record.type === 'agent_settled') { entry.busy = queued; checkIdle(entry); }
    else if (record.type === 'response' && entry.busy && !entry.unattended && !entry.pi.running && !queues.pending(entry)) { entry.busy = false; checkIdle(entry); }
    if (record.type === 'response' && record.success && record.data?.sessionFile !== undefined && record.command === 'get_state') {
      entry.sessionFile = record.data.sessionFile ?? null;
      queues.open(entry, entry.sessionFile);
    }
    return queued;
  }
  // Hands a running Pi from one chat to another; false when there is none to hand over.
  function adoptChat(client, fromId, toId) {
    if (typeof toId !== 'string' || !chatIdPattern.test(toId) || chats.has(toId)) throw Error('Invalid chat');
    const entry = chats.get(fromId);
    if (!entry || entry.unattended || entry.proc.exitCode !== null || entry.proc.signalCode !== null || entry.cwd !== client.workspace) return false;
    chats.delete(fromId);
    entry.chatId = toId;
    chats.set(toId, entry);
    client.attached.delete(fromId);
    client.attached.add(toId);
    send(toId, { type: 'get_state', id: randomUUID() });
    return true;
  }

  // Scheduled tasks (schedule.cjs). A run's chat is started as any chat is, with no client: you can open it while it
  // runs, and it stops when it is done unless you did. onRecord sees what Pi sends first, and can replace it.
  function openUnattended(cwd, onRecord, onEnd, extra) {
    checkLock(cwd);
    const chatId = randomUUID();
    startChat({ workspace: cwd, attached: new Set() }, chatId, extra);
    const entry = Object.assign(chats.get(chatId), { unattended: true, busy: true, since: Date.now(), onRecord, onEnd });
    const leave = () => { Object.assign(entry, { unattended: false, busy: false, onRecord: null, onEnd: null }); };
    return {
      send: record => { if (record.type === 'switch_session') entry.sessionFile = record.sessionPath; return send(chatId, record); },
      release: () => { leave(); if (![...clients].some(c => c.attached.has(chatId))) stopChat(chatId); },
      stop: () => { leave(); stopChat(chatId); },
    };
  }
  // Pi's schedule_task tool asks here (see schedule-tool.cjs).
  async function answerSchedule(entry, { id, placeholder }) {
    let answer;
    try {
      checkLock(entry.cwd);
      answer = await runScheduleTool(schedule, JSON.parse(placeholder), { cwd: entry.cwd, session: entry.sessionFile, zone: entry.zone, unattended: entry.unattended || entry.reminded }, { alwaysOn });
    } catch (error) { answer = { error: error.message }; }
    send(entry.chatId, { type: 'extension_ui_response', id, value: JSON.stringify(answer) }).catch(() => {});
  }
  // Pi's browser tool asks here. A scheduled run has nobody to show the page to, or to ask about a site.
  async function answerBrowser(entry, { id, placeholder }) {
    let answer;
    try {
      if (entry.unattended) throw Error('A scheduled run cannot use the browser.');
      answer = await browser.tool(JSON.parse(placeholder), { chatId: entry.chatId, busy: other => !!chats.get(other)?.busy });
    } catch (error) { answer = { error: error.message }; }
    send(entry.chatId, { type: 'extension_ui_response', id, value: JSON.stringify(answer) }).catch(() => {});
  }
  // Pi's monitor tool (pi/monitor.mjs) says here what it watches, each time that changes, and gets the answer when there is
  // something for it to do. entry.watch: { monitors, pending, answer(value), stops }.
  function answerMonitor(entry, { id, placeholder }) {
    const answer = value => send(entry.chatId, { type: 'extension_ui_response', id, value: JSON.stringify(value) }).catch(() => {});
    let said;
    try { said = JSON.parse(placeholder); } catch { return void answer({}); }
    if (said.start) return void answer(entry.unattended ? { error: 'A scheduled run ends with its reply, so it cannot watch anything. Run the command with bash and wait for it.' } : {});
    entry.watch?.answer?.({});
    const watch = entry.watch = { monitors: Array.isArray(said.monitors) ? said.monitors : [], pending: !!said.pending, stops: entry.watch?.stops ?? [], answer };
    const wake = () => {
      watch.answer?.({ go: true });
      watch.answer = null;
      // Should Pi not start, messages wait for it no longer.
      setTimeout(() => { if (entry.pi.sending === 'wake') { queues.wake(entry, null); showMonitors(entry); } }, 5000).unref?.();
    };
    queues.wake(entry, said.waiting ? wake : null, said.woken);
    stopMonitors(entry);
    showMonitors(entry);
    checkIdle(entry);
  }
  function stopMonitors({ watch }) {
    if (!watch?.stops.length || !watch.answer) return; // asked again in a moment
    watch.answer({ stop: watch.stops.splice(0) });
    watch.answer = null;
  }
  // What clients show. pending: Pi is about to be told of something, so the chat goes on (see watching).
  const monitorView = ({ watch, pi }) => ({ monitors: (watch?.monitors ?? []).map(({ id, name, command, since, minutes }) => ({ id, name, command, minutes, ran: Date.now() - since })),
    pending: pi.sending === 'wake' || (!!watch?.pending && !pi.quiet) });
  const showMonitors = entry => { if (chats.get(entry.chatId) === entry) broadcast({ type: 'texture_monitors', chatId: entry.chatId, ...monitorView(entry) }); };
  // Whether an idle chat's Pi is still needed.
  const watching = entry => { const { monitors, pending } = monitorView(entry); return monitors.length > 0 || pending; };
  // A reminder goes into its chat as a message: the one that is open, after what Pi is doing, or else as any run does.
  async function remind(task, options) {
    const entry = [...chats.values()].find(e => e.sessionFile === task.chat);
    if (!entry) {
      if (!(await stat(task.chat).catch(() => null))?.isFile()) throw Error('The chat it was for is gone.');
      return runInChat(openUnattended, task, options);
    }
    if (entry.reminder) throw Error('Another reminder is still going in this chat.');
    checkLock(entry.cwd);
    options.onSession(task.chat);
    let timer;
    const result = new Promise(resolve => { entry.reminder = { text: reminderText(task), over: resolve }; timer = setTimeout(resolve, 7_200_000, { status: 'ok' }); timer.unref?.(); });
    try {
      await queues.submit(entry, { id: randomUUID(), message: reminderText(task), images: [] });
      return { ...await result, session: task.chat };
    } finally { clearTimeout(timer); entry.reminder = null; }
  }
  // entry.reminded: what Pi is answering is a reminder, not you. Its turn's end is the reminder's.
  function followReminder(entry, record, queued) {
    if (record.type === 'message_start' && record.message?.role === 'user') entry.reminded = !!entry.reminder && sessionText(record.message.content).startsWith(entry.reminder.text);
    if (!entry.reminder) return;
    if (record.type === 'response' && record.command === 'prompt' && !record.success) entry.reminder.over({ status: 'failed', error: record.error });
    if (record.type === 'agent_settled' && !queued && entry.reminded) {
      const { failed } = entry.pi;
      entry.reminder.over(failed === 'error' ? { status: 'failed', error: 'Pi could not answer.' } : { status: failed === 'aborted' || record.aborted ? 'stopped' : 'ok' });
    }
  }
  // The folders a task can run in: those with chats, latest first, and the server's projects.
  async function taskFolders() {
    const root = await sessionsDir(), found = new Map();
    const dirs = async dir => (await readdir(dir, { withFileTypes: true }).catch(() => [])).filter(e => e.isDirectory() && !e.name.startsWith('.')).map(e => join(dir, e.name));
    await Promise.all((await dirs(root)).map(async dir => {
      const files = (await readdir(dir).catch(() => [])).filter(f => f.endsWith('.jsonl')).sort(); // named by when they began
      if (!files.length) return;
      try {
        const file = await open(join(dir, files.at(-1)));
        const { bytesRead, buffer } = await file.read(Buffer.alloc(8192), 0, 8192, 0).finally(() => file.close());
        const { cwd } = JSON.parse(buffer.toString('utf8', 0, bytesRead).split('\n')[0]);
        if (typeof cwd === 'string') found.set(cwd, (await stat(dir)).mtimeMs);
      } catch {}
    }));
    if (projects) for (const dir of await dirs(projects)) if (!found.has(dir)) found.set(dir, 0);
    const there = await Promise.all([...found.keys()].map(async cwd => (await stat(cwd).catch(() => null))?.isDirectory() && !lockedBy(cwd) ? cwd : null));
    return there.filter(Boolean).sort((a, b) => found.get(b) - found.get(a) || a.localeCompare(b));
  }
  const folderLabel = cwd => cwd === homedir() || cwd.startsWith(homedir() + sep) ? '~' + cwd.slice(homedir().length) : cwd;
  // The models a chat here can use, asked of a Pi started for it.
  function taskModels() {
    return new Promise((resolve, reject) => {
      let current = null;
      const done = (fn, value) => { clearTimeout(timer); chat.stop(); fn(value); };
      const chat = openUnattended(homedir(), record => {
        if (record.type === 'extension_ui_request') chat.send({ type: 'extension_ui_response', id: record.id, cancelled: true }).catch(() => {});
        if (record.type !== 'response') return null;
        if (!record.success) { done(reject, Error(record.error)); return null; }
        const pick = ({ provider, id, name }) => ({ provider, id, name: name ?? id });
        if (record.command === 'get_state') { if (record.data.model?.id && record.data.model.provider !== 'unknown') current = pick(record.data.model); chat.send({ type: 'get_available_models', id: randomUUID() }).catch(() => {}); }
        if (record.command === 'get_available_models') done(resolve, { current, models: record.data.models.map(pick) });
        return null;
      }, ({ message }) => { clearTimeout(timer); reject(Error(message ?? 'Pi stopped.')); }, ['--no-session']);
      const timer = setTimeout(() => done(reject, Error('Pi did not answer.')), 30_000);
    });
  }
  // The smoke test's tasks are its own, and a run writes a chat without asking a model.
  const scheduleFile = join(dataDir, smoke ? 'smoke-schedule.json' : 'schedule.json');
  if (smoke) require('node:fs').rmSync(scheduleFile, { force: true });
  async function smokeRun(task) {
    const dir = await sessionRoot(task.cwd), path = join(dir, 'scheduled-' + randomUUID() + '.jsonl'), timestamp = new Date().toISOString();
    await mkdir(dir, { recursive: true });
    const message = (id, parentId, role, content) => ({ type: 'message', id, parentId, timestamp, message: { role, content: [{ type: 'text', text: content }], timestamp: Date.now(), ...(role === 'assistant' ? { api: 'x', provider: 'x', model: 'x', stopReason: 'stop', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { total: null } } } : {}) } });
    await writeFile(path, [{ type: 'session', version: 3, id: randomUUID(), timestamp, cwd: task.cwd }, message('t1', null, 'user', task.prompt), message('t2', 't1', 'assistant', 'Scheduled reply.'),
      { type: 'session_info', id: 't3', parentId: 't2', timestamp, name: task.name }].map(line => JSON.stringify(line)).join('\n') + '\n');
    return { status: 'ok', session: path };
  }
  const schedule = createScheduler({
    file: scheduleFile,
    run: async (task, options) => {
      if (smoke) return smokeRun(task);
      if (!(await stat(task.cwd).catch(() => null))?.isDirectory()) throw Error('This folder no longer exists: ' + task.cwd);
      return task.chat ? remind(task, options) : runInChat(openUnattended, task, options);
    },
    checkFolder: async cwd => {
      if (![...clients].some(c => c.workspace === cwd) && !(await taskFolders()).includes(cwd)) throw Error('Open that folder in Texture first.');
      checkLock(cwd);
    },
    onChange: () => broadcast({ type: 'texture_schedule' }),
  });

  // Chat history: Pi saves each folder's sessions as JSONL files in its session directory (see Pi's sessions.md).
  const sessionFolder = (root, cwd) => join(root, '--' + cwd.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-') + '--');
  async function sessionRoot(cwd) {
    let dir = process.env.PI_CODING_AGENT_SESSION_DIR;
    for (const settings of [join(cwd, '.pi', 'settings.json'), join(agentDir(), 'settings.json')]) {
      if (dir) break;
      try { dir = JSON.parse(await readFile(settings, 'utf8')).sessionDir; } catch {}
    }
    dir = dir ? (isAbsolute(dir) ? dir : resolve(cwd, dir)) : join(agentDir(), 'sessions');
    return sessionFolder(dir, cwd);
  }
  async function readSession(path) {
    let name, title, parent, cwd, lastSent, messages = 0;
    const ids = new Set(), users = []; // message entry ids, and your messages in order, to place forks (see below)
    const lines = (await readFile(path, 'utf8')).split('\n');
    try { ({ parentSession: parent, cwd } = JSON.parse(lines[0])); } catch {} // parentSession: set by /fork or /clone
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
    return { path, name, title, parent, cwd, messages, ids, users, modified: lastSent ?? mtimeMs };
  }
  // A fork copies its original's entries with the same ids. The number of your messages they share says where it
  // branched (before your next message in the original), after is the last of them, and its first message of its own names it.
  function placeFork(fork, original) {
    const own = fork.users.filter(u => !original.ids.has(u.id));
    return { shared: fork.users.length - own.length, after: fork.users.findLast(u => original.ids.has(u.id))?.id ?? null, branch: own[0]?.text };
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
  // The pi on PATH is a launcher (managed install), a symlink into its package (npm), a script inside it,
  // or a wrapper script (e.g. Nix) that execs node with the package path.
  async function piPackageDir() {
    const isPiPackage = dir => readFile(join(dir, 'package.json'), 'utf8')
      .then(text => JSON.parse(text).name === '@earendil-works/pi-coding-agent', () => false);
    for (const dir of (process.env.PATH ?? '').split(process.platform === 'win32' ? ';' : ':').filter(Boolean)) {
      const bin = await realpath(join(dir, 'pi')).catch(() => null);
      if (!bin) continue;
      const version = (await readFile(join(bin, '..', '..', 'install', 'current-version'), 'utf8').catch(() => '')).trim();
      if (/^[\w.+-]+$/.test(version)) return join(bin, '..', '..', 'install', 'releases', version, 'node_modules', '@earendil-works', 'pi-coding-agent');
      for (let up = resolve(bin, '..'); up !== resolve(up, '..'); up = resolve(up, '..')) {
        if (await isPiPackage(up)) return up;
      }
      const info = await stat(bin).catch(() => null);
      if (info?.size && info.size < 64 * 1024) {
        const script = await readFile(bin, 'utf8').catch(() => '');
        const match = script.startsWith('#!') && script.match(/(\/[^\s'"]+\/@earendil-works\/pi-coding-agent)(?=\/|\s|['"]|$)/);
        if (match && await isPiPackage(match[1])) return match[1];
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
  // Signing in to model providers (Pi's /login and /logout, which need its terminal app) with login.mjs, which runs
  // Pi's own login flows. One sign-in at a time per client; its steps go to that client as texture_login events.
  const script = name => join(__dirname, name).replace('app.asar' + sep, 'app.asar.unpacked' + sep);
  // Each sign-in is named by the client (attempt), so steps of one it gave up on are not taken for the next one's.
  const validAttempt = attempt => typeof attempt === 'string' && /^[\w-]{1,40}$/.test(attempt);
  const providerId = id => typeof id === 'string' && /^[\w.-]{1,100}$/.test(id);
  const loginHelper = (...args) => runHelper('login.mjs', args);
  // input: sent to the helper on stdin, as JSON.
  async function runHelper(name, args, input) {
    const piDir = await piPackageDir();
    const stdout = await new Promise((resolve, reject) => {
      const proc = execFile(process.execPath, [script(name), piDir, ...args],
        { env: { ...piEnv(), ELECTRON_RUN_AS_NODE: '1' }, timeout: 60_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
        (error, out, err) => out ? resolve(out) : reject(Error((err || error?.message || 'Pi did not answer').slice(-800))));
      proc.stdin.on('error', () => {});
      proc.stdin.end(input === undefined ? '' : JSON.stringify(input));
    });
    const result = JSON.parse(stdout.trim().split('\n').at(-1));
    if (result.error) throw Error(result.error);
    return result;
  }
  // The smoke test signs in to a pretend provider: a link, then an API key prompt, in memory only.
  const smokeSignedIn = new Map();
  const smokeProviders = () => [{ id: 'smoke-ai', name: 'Smoke AI', oauth: 'Smoke AI (subscription)', apiKey: 'Smoke AI API key', signedIn: smokeSignedIn.get('smoke-ai') ?? null }];
  function smokeLogin(client, id, type, attempt) {
    if (id !== 'smoke-ai' || !validAttempt(attempt)) throw Error('Invalid login');
    const emit = record => client.emit({ type: 'texture_login', providerId: id, attempt, ...record });
    client.smokeLogin = { emit, finish() { smokeSignedIn.set(id, type); emit({ done: { providerId: id, type } }); } };
    if (type === 'oauth') emit({ event: { type: 'auth_url', url: 'https://example.com/smoke-login', instructions: 'Sign in to Smoke AI.' } });
    emit({ prompt: type === 'oauth' ? { id: '1', type: 'manual_code', message: 'Paste the code' } : { id: '1', type: 'secret', message: 'Enter Smoke AI API key' } });
    return { started: true };
  }
  function smokeAnswer(client, id, value) {
    const login = client.smokeLogin;
    if (!login) return;
    client.smokeLogin = null;
    if (id === null || value === null || !value) return login.emit({ error: 'Login cancelled' });
    login.finish();
  }
  function startLogin(client, id, type, attempt) {
    if (!providerId(id) || !['oauth', 'api_key'].includes(type) || !validAttempt(attempt)) throw Error('Invalid login');
    return runLogin(client, id, attempt, 'login.mjs', ['login', id, type]);
  }
  async function runLogin(client, id, attempt, name, args) {
    client.login?.kill();
    const piDir = await piPackageDir();
    const proc = spawn(process.execPath, [script(name), piDir, ...args],
      { env: { ...piEnv(), ELECTRON_RUN_AS_NODE: '1' }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    client.login = proc;
    const emit = record => { if (client.login === proc) client.emit({ type: 'texture_login', providerId: id, attempt, ...record }); };
    let buffer = '', stderr = '', finished = false;
    proc.stderr.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(-2000); });
    proc.stdout.setEncoding('utf8').on('data', chunk => {
      buffer += chunk;
      for (let at; (at = buffer.indexOf('\n')) !== -1;) {
        const line = buffer.slice(0, at); buffer = buffer.slice(at + 1);
        let message;
        try { message = JSON.parse(line); } catch { continue; }
        if (message.done || message.error) finished = true;
        emit(message);
      }
    });
    proc.stdin.on('error', () => {});
    proc.on('exit', () => {
      if (!finished) emit({ error: stderr.trim().split('\n').at(-1) || 'Signing in stopped' });
      if (client.login === proc) client.login = null;
    });
    proc.on('error', error => { finished = true; emit({ error: error.message }); });
    return { started: true };
  }

  // Connectors: the MCP servers in Pi's own mcp.json, with mcp.mjs. Signing in to one goes through the same steps, and
  // the same one-at-a-time login, as a model provider; its events are named mcp:<name>.
  const connectorName = name => typeof name === 'string' && /^[\w-]{1,60}$/.test(name);
  const mcp = (args, input) => runHelper('mcp.mjs', args, input);
  // From the add window: an address with the headers it needs (a key), or a program with its arguments and environment.
  function connectorConfig({ name, url, headers = {}, command, args = [], env = {} } = {}) {
    if (!connectorName(name)) throw Error('Use letters, digits, - and _ in the name');
    const text = value => typeof value === 'string' && value.length <= 20_000 && !value.includes('\0');
    if (url !== undefined) {
      if (!text(url) || !/^https?:\/\//i.test(url) || !URL.canParse(url)) throw Error('That is not a web address');
      if (!headers || typeof headers !== 'object' || !Object.entries(headers).every(([header, value]) => /^[\w!#$%&'*+.^`|~-]{1,100}$/.test(header) && text(value) && !/[\r\n]/.test(value))) throw Error('Invalid key');
      return { name, config: { url, ...(Object.keys(headers).length ? { headers } : {}) } };
    }
    if (!text(command) || !command || !Array.isArray(args) || !args.every(text) || !env || typeof env !== 'object' || !Object.values(env).every(text)) throw Error('Invalid command');
    return { name, config: { command, ...(args.length ? { args } : {}), ...(Object.keys(env).length ? { env } : {}) } };
  }
  // The connector catalog's search: the official MCP Registry (registry.modelcontextprotocol.io), 100 matches at a time.
  // It matches names only, so several words are asked for joined up (google-drive) and by the first alone, and the rest
  // are looked for here.
  const registryCache = new Map(); // query + cursor -> { at, page }
  async function connectorCatalog(query, cursor) {
    if (typeof query !== 'string' || query.length > 200 || (cursor != null && (typeof cursor !== 'string' || cursor.length > 500))) throw Error('Invalid search');
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean), key = words.join(' ') + '\n' + (cursor ?? '');
    const cached = registryCache.get(key);
    if (cached && Date.now() - cached.at < 10 * 60_000) return cached.page;
    let found;
    if (smoke) found = smokeRegistry;
    else {
      const ask = async search => {
        const url = 'https://registry.modelcontextprotocol.io/v0.1/servers?' + new URLSearchParams({ ...(search ? { search } : {}), version: 'latest', limit: '100', ...(cursor ? { cursor } : {}) });
        const response = await fetch(url, { signal: AbortSignal.timeout(15_000), headers: { accept: 'application/json' } }).catch(() => { throw Error('Could not reach the MCP Registry.'); });
        if (!response.ok) throw Error('The MCP Registry did not answer (' + response.status + ').');
        return response.json();
      };
      const [first, joined] = await Promise.all([ask(words[0]), words.length > 1 && !cursor ? ask(words.join('-')) : null]);
      found = joined ? { ...first, servers: [...(joined.servers ?? []), ...(first.servers ?? [])] } : first;
    }
    const page = { items: registry.items(found, words), next: typeof found.metadata?.nextCursor === 'string' ? found.metadata.nextCursor : null };
    registryCache.set(key, { at: Date.now(), page });
    if (registryCache.size > 50) registryCache.delete(registryCache.keys().next().value);
    return page;
  }
  const smokeRegistry = { servers: [
    { server: { name: 'io.github.someone/smoke-files', description: 'Files over smoke', packages: [{ registryType: 'npm', identifier: 'smoke-files', version: '1.2.3', transport: { type: 'stdio' }, environmentVariables: [{ name: 'SMOKE_KEY', description: 'Your smoke key', isRequired: true, isSecret: true }] }] } },
    { server: { name: 'com.smoke/mcp', title: 'Smoke', repository: { url: 'https://github.com/smoke/mcp' }, description: 'Smoke itself', remotes: [{ type: 'streamable-http', url: 'https://mcp.smoke.com/mcp' }] } },
    { server: { name: 'io.github.someone/smoke-shell', description: 'Would run a command', remotes: [{ type: 'streamable-http', url: 'https://smoke.example/mcp', headers: [{ name: 'X-A', value: '!touch /tmp/x' }] }] } },
    { server: { name: 'io.github.someone/smoke-docker', description: 'Needs Docker', packages: [{ registryType: 'oci', identifier: 'x', transport: { type: 'stdio' } }] } },
  ], metadata: {} };
  // The smoke test's connectors are in memory: any address asks for a sign-in (one with "keyed" in it, for a key: right), any program connects.
  const smokeConnectors = new Map();
  const smokeStates = () => ({ states: Object.fromEntries([...smokeConnectors.values()].filter(c => c.enabled).map(c => [c.name,
    /keyed/.test(c.where) && c.key !== 'right' ? { state: 'needs-key', tools: [], header: c.header ?? 'Authorization', rejected: !!c.key } : c.kind === 'http' && !c.signedIn && !c.key ? { state: 'needs-auth', tools: [] } : { state: 'connected', tools: ['search', 'fetch'] }])) });
  function smokeConnectorLogin(client, name, attempt) {
    const emit = record => client.emit({ type: 'texture_login', providerId: 'mcp:' + name, attempt, ...record });
    client.smokeLogin = { emit, finish() { smokeConnectors.get(name).signedIn = true; emit({ done: { providerId: name, type: 'oauth' } }); } };
    emit({ event: { type: 'auth_url', url: 'https://example.com/smoke-connector' } });
    emit({ prompt: { id: '1', type: 'manual_code', message: 'Or paste the address the browser ended on' } });
    return { started: true };
  }

  // pi install and pi remove, with project files ignored: Texture manages your own (user) packages.
  const packageSource = source => typeof source === 'string' && source.length <= 500 && !/[\0\r\n]/.test(source)
    && /^(?:npm:[@\w]|git:|https:\/\/|ssh:\/\/|git@|\/|~\/|\.\.?\/)/.test(source);
  function piPackageCommand(command, source) {
    if (!packageSource(source)) throw Error('Not a package source: use npm:name, git:host/repo, an https:// URL or a path');
    if (source.startsWith('~/')) source = join(homedir(), source.slice(2));
    return runPi([command, source, '--no-approve']);
  }
  function runPi(args) {
    return new Promise((resolve, reject) => execFile(process.env.TEXTURE_PI || 'pi', args,
      { cwd: homedir(), env: piEnv(), timeout: 10 * 60_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true, shell: process.platform === 'win32' },
      (error, stdout, stderr) => {
        const output = (stdout + stderr).replace(/\x1b\[[0-9;]*m/g, '').trim();
        error ? reject(Error(output.slice(-800) || error.message)) : resolve({ output: output.slice(-800) });
      }));
  }
  // Updates: which of your npm packages have a newer version out, from npm's registry. A package pinned to a version
  // (npm:name@1.2.3) stays as it is, and git, URL and local packages have no version to compare, so they are left out
  // (Update all still updates them). Resolves { [source]: latest version }.
  const newerVersion = (latest, current) => {
    const parts = v => String(v).split('-')[0].split('.').map(n => parseInt(n, 10) || 0);
    const [a, b] = [parts(latest), parts(current)];
    for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
    return !String(latest).includes('-') && String(current).includes('-'); // 1.0.0 is newer than 1.0.0-rc.1
  };
  async function packageUpdates(packages) {
    if (!Array.isArray(packages) || packages.length > 500) throw Error('Invalid packages');
    const npm = packages.filter(pkg => typeof pkg?.source === 'string' && typeof pkg.version === 'string'
      && /^npm:(@[\w.-]+\/)?[\w.-]+$/.test(pkg.source)); // a version after the name means it is pinned
    if (smoke) return Object.fromEntries(packages.filter(pkg => /smoke/.test(pkg?.source ?? '') && pkg.version).map(pkg => [pkg.source, '9.9.9']));
    const found = {};
    for (let i = 0; i < npm.length; i += 8) await Promise.all(npm.slice(i, i + 8).map(async ({ source, version }) => {
      const name = source.slice(4);
      const response = await fetch('https://registry.npmjs.org/' + name.replace('/', '%2F') + '/latest', { signal: AbortSignal.timeout(15_000) }).catch(() => null);
      const latest = response?.ok ? (await response.json().catch(() => null))?.version : null;
      if (typeof latest === 'string' && newerVersion(latest, version)) found[source] = latest;
    }));
    return found;
  }

  // The catalog: npm packages marked pi-package, the same list pi.dev/packages shows, most weekly downloads first.
  // npm's search cannot sort by downloads and pages only so deep (past about 5,000 results it repeats its first page),
  // so results are fetched 1,000 at a time, each batch sorted by downloads, and kept for 10 minutes per search.
  // npm's own order already follows popularity, so the top of the first batch is the most downloaded overall.
  // A search ranks every package by relevance, so only those whose name, description or keywords hold every word
  // are kept (then sorted by downloads); matches are near the top of npm's ranking, so a search reads 2,000 at most.
  const catalogCache = new Map(); // query -> { at, items, names, from, total, done, pending }
  const catalogEntry = pkg => ({
    name: pkg.package.name, version: pkg.package.version, description: pkg.package.description ?? '', downloads: pkg.downloads?.weekly ?? 0,
    // The publisher is often CI (npm's trusted publishing shows "GitHub Actions"), so the maintainers come first.
    author: pkg.package.author?.name || pkg.package.maintainers?.[0]?.username || (pkg.package.publisher?.trustedPublisher ? '' : pkg.package.publisher?.username) || '',
    date: pkg.package.date ?? '', url: pkg.package.links?.npm || 'https://www.npmjs.com/package/' + pkg.package.name,
    homepage: pkg.package.links?.homepage || pkg.package.links?.repository,
    text: [pkg.package.name, pkg.package.description, ...(pkg.package.keywords ?? [])].join(' ').toLowerCase(),
  });
  async function catalogBatch(query, entry) {
    const pages = await Promise.all([0, 1, 2, 3].map(async page => {
      const url = 'https://registry.npmjs.org/-/v1/search?size=250&from=' + (entry.from + page * 250) + '&text='
        + encodeURIComponent(('keywords:pi-package ' + query).trim()) + (query ? '' : '&popularity=1');
      const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw Error('The package catalog did not answer (' + response.status + ')');
      return response.json();
    }));
    entry.total = pages[0].total ?? entry.total;
    const fresh = pages.flatMap(page => page.objects ?? []).map(catalogEntry).filter(pkg => !entry.names.has(pkg.name) && entry.names.add(pkg.name));
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const matching = fresh.filter(pkg => words.every(word => pkg.text.includes(word))).map(({ text, ...pkg }) => pkg);
    matching.sort((a, b) => b.downloads - a.downloads);
    entry.items.push(...matching);
    entry.from += 1000;
    // Done when npm runs out, starts repeating what was already shown, or (for a search) past its relevant results.
    if (!fresh.length || entry.from >= entry.total || (words.length && entry.from >= 2000)) entry.done = true;
  }
  async function catalogPage(query, offset, limit) {
    if (typeof query !== 'string' || query.length > 200) throw Error('Invalid search');
    if (!Number.isInteger(offset) || offset < 0 || offset > 50_000 || !Number.isInteger(limit) || limit < 1 || limit > 250) throw Error('Invalid page');
    query = query.trim();
    if (smoke) {
      const items = [{ name: 'pi-smoke-catalog', version: '1.0.0', description: 'Catalog fixture for ' + (query || 'popular'), downloads: 12, author: 'smoke', date: '2026-01-01T00:00:00.000Z', url: 'https://www.npmjs.com/package/pi-smoke-catalog' }];
      return { items: items.slice(offset, offset + limit), total: 1, more: false };
    }
    let entry = catalogCache.get(query);
    if (!entry || Date.now() - entry.at > 10 * 60_000) {
      entry = { at: Date.now(), items: [], names: new Set(), from: 0, total: Infinity, done: false };
      catalogCache.set(query, entry);
      if (catalogCache.size > 30) catalogCache.delete(catalogCache.keys().next().value);
    }
    while (entry.items.length < offset + limit && !entry.done) {
      entry.pending ??= catalogBatch(query, entry).finally(() => { entry.pending = null; });
      try { await entry.pending; } catch (error) { if (catalogCache.get(query) === entry && !entry.items.length) catalogCache.delete(query); throw error; }
    }
    // The total is known for browsing (npm counts every pi-package) and once a search has read all its matches.
    const total = entry.done ? entry.items.length : query ? null : entry.total;
    return { items: entry.items.slice(offset, offset + limit), total, more: offset + limit < entry.items.length || !entry.done };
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

  // A page loads Chart.js, D3, topojson and map files from Texture's copies: the renderer leaves a marker where each
  // goes (see bundledLibrary in renderer.js), and this puts the file in. Only these files, read from node_modules.
  const widgetFiles = { 'chart.js': 'chart.js/dist/chart.umd.min.js', d3: 'd3/dist/d3.min.js', 'topojson-client': 'topojson-client/dist/topojson-client.min.js', lucide: 'lucide/dist/umd/lucide.min.js' };
  const widgetMaps = new Set(['us-atlas/states-10m.json', 'us-atlas/counties-10m.json', 'us-atlas/nation-10m.json', 'us-atlas/states-albers-10m.json',
    'us-atlas/counties-albers-10m.json', 'us-atlas/nation-albers-10m.json', 'world-atlas/countries-110m.json', 'world-atlas/countries-50m.json',
    'world-atlas/land-110m.json', 'world-atlas/land-50m.json']);
  const widgetCache = new Map();
  const widgetFile = path => {
    if (!widgetCache.has(path)) widgetCache.set(path, readFile(join(__dirname, 'node_modules', path), 'utf8').catch(error => { widgetCache.delete(path); throw error; }));
    return widgetCache.get(path);
  };
  async function bundleWidget(source) {
    const found = [...source.matchAll(/<script data-texture-(lib|data)="([\w./-]+)"><\/script>/g)];
    if (!found.length) return source;
    const parts = await Promise.all(found.map(async ([, kind, key]) => {
      try {
        if (kind === 'lib' && Object.hasOwn(widgetFiles, key)) return '<script>' + (await widgetFile(widgetFiles[key])).replaceAll('</script', '<\\/script') + '</script>';
        if (kind === 'data' && widgetMaps.has(key)) return '<script>(self.textureData ??= {})[' + JSON.stringify(key) + '] = ' + (await widgetFile(key)).trim().replaceAll('</', '<\\/') + ';</script>';
      } catch {}
      return '';
    }));
    let i = 0;
    return source.replace(/<script data-texture-(lib|data)="([\w./-]+)"><\/script>/g, () => parts[i++]);
  }

  function artifactPath(name) {
    if (typeof name !== 'string' || !/^[0-9a-f-]{36}\.html$/.test(name)) throw Error('Invalid artifact');
    return join(artifacts, name);
  }
  const files = createFiles({ dataDir, artifactPath }); // the files Pi makes: cards, previews and downloads
  const pluginStore = createPluginStore({ dataDir }); // external plugins in <dataDir>/plugins/<id>/

  // A client: one window of the desktop app, or one connection to the server. It has its own open folder, and the
  // chats it has open (attached) are kept running for it.
  function connect(emit) {
    const client = { emit, workspace: undefined, attached: new Set(), listedSessions: new Set(), listedElsewhere: new Set(), usageOpened: new Set() };
    clients.add(client);
    function setWorkspace(cwd) {
      if (!keepChats) { stopAll({ unattended: false }); client.attached.clear(); }
      else for (const chatId of client.attached) { client.attached.delete(chatId); const entry = chats.get(chatId); if (entry) checkIdle(entry); }
      client.workspace = cwd;
      const home = homedir(); // the folder's name to show: under your home folder, starting with ~
      emit({ type: 'texture_workspace', cwd, folder: cwd === home || cwd.startsWith(home + '/') ? '~' + cwd.slice(home.length) : cwd });
    }
    function resolveLink(target) {
      if (typeof target !== 'string' || target.length > 4096 || !client.workspace) return null;
      let path = target.replace(/^file:\/\//i, '').replace(/:\d+(?::\d+)?$/, '');
      try { path = decodeURIComponent(path); } catch {}
      if (path.startsWith('~/')) path = join(homedir(), path.slice(2));
      return resolve(client.workspace, path);
    }
    const isEntry = id => typeof id === 'string' && /^[\w-]{1,100}$/.test(id);
    const running = chatId => { const entry = chats.get(chatId); if (!entry) throw Error('Pi is not connected'); return entry; };
    const knownSession = path => typeof path === 'string' && (client.listedSessions.has(path) || client.listedElsewhere.has(path) || client.usageOpened.has(path));

    const handlers = {
      artifact: async (source, name) => {
        if (typeof source !== 'string' || source.length > 3_000_000) throw Error('Invalid artifact');
        const path = artifactPath(name);
        await mkdir(artifacts, { recursive: true, mode: 0o700 });
        await writeFile(path, await bundleWidget(source), { mode: 0o600 });
        return name;
      },
      openChat: chatId => startChat(client, chatId),
      adoptChat: (fromId, toId) => adoptChat(client, fromId, toId),
      closeChat: chatId => {
        client.attached.delete(chatId);
        // On the server another client may have the chat open; it stops when nobody does (see checkIdle).
        if (!chats.get(chatId)?.unattended && (!keepChats || ![...clients].some(c => c.attached.has(chatId)))) stopChat(chatId);
      },
      // Chats that are running in this client's folder, for a client that (re)connects to pick up.
      running: () => [...chats.values()].filter(e => e.cwd === client.workspace)
        .map(({ chatId, busy, sessionFile, since, unattended }) => ({ chatId, busy, sessionFile, unattended: !!unattended, ran: busy && since ? Date.now() - since : 0 })), // ran: for how long, in ms
      attachChat: chatId => {
        const entry = chats.get(chatId);
        if (!entry || entry.cwd !== client.workspace) return false;
        client.attached.add(chatId);
        clearTimeout(entry.idleTimer);
        send(chatId, { type: 'get_state', id: randomUUID() });
        return { busy: entry.busy, queue: queues.view(entry), watch: monitorView(entry) };
      },
      // Sends a message, or queues it while Pi works.
      // zone: the time zone you are in, for what Pi schedules. branch: where it goes, when that isn't where Pi is: { id: one
      // of your messages, to go before it, or the end of a branch; node: the message of yours that is; summarize }.
      prompt: async (chatId, message, images, zone, branch) => {
        checkLock(chats.get(chatId)?.cwd ?? client.workspace);
        images ??= [];
        if (typeof message !== 'string' || message.length > 200_000 || !Array.isArray(images) || images.length > 20) throw Error('Invalid prompt');
        for (const image of images) {
          if (image?.type !== 'image' || !Object.values(imageTypes).includes(image.mimeType) || typeof image.data !== 'string' || image.data.length > imageLimit * 4 / 3 + 4) throw Error('Invalid image');
        }
        if (!message.trim() && !images.length) throw Error('Invalid prompt');
        if (branch != null && !(isEntry(branch.id) && isEntry(branch.node))) throw Error('Invalid branch');
        const entry = chats.get(chatId);
        if (!entry) throw Error('Pi is not connected');
        if (validZone(zone)) entry.zone = zone;
        await queues.submit(entry, { id: randomUUID(), message, ...(branch ? { branch: { id: branch.id, node: branch.node, summarize: branch.summarize === true } } : {}), images: images.map(({ type, data, mimeType, name }) => ({ type, data, mimeType, name: typeof name === 'string' ? name.slice(0, 300) : undefined })) });
      },
      // The chat's branches (see branches.cjs): your messages and where Pi is, and the messages of one branch.
      branches: chatId => branches.outline(running(chatId)),
      branchMessages: (chatId, tip, from) => {
        if (!isEntry(tip) || !(from == null || isEntry(from))) throw Error('Invalid branch');
        return branches.messages(running(chatId), tip, from);
      },
      nameBranch: async (chatId, id, name) => {
        const entry = running(chatId);
        if (!isEntry(id) || typeof name !== 'string' || name.length > 200) throw Error('Invalid branch name');
        checkLock(entry.cwd);
        await branches.name(entry, id, name.trim());
      },
      // For a fork: its Pi has the chat open, and goes to the end of the branch to copy.
      goToBranch: async (chatId, id) => {
        const entry = running(chatId);
        if (!isEntry(id)) throw Error('Invalid branch');
        checkLock(entry.cwd);
        await branches.move(entry, { id });
      },
      // A queued message: 'steer' sends it into the work in progress (or now, if Pi is free), 'take' takes it out and
      // returns it (see queue.cjs).
      queue: (chatId, action, id) => {
        const entry = chats.get(chatId);
        if (!entry) throw Error('Pi is not connected');
        if (action === 'take') {
          const taken = queues.take(entry, id);
          if (taken && taken.message === entry.reminder?.text) entry.reminder.over({ status: 'stopped' });
          return taken;
        }
        if (action !== 'steer') throw Error('Invalid queue action');
        checkLock(entry.cwd);
        return queues.steer(entry, id);
      },
      stopMonitor: (chatId, id) => {
        const entry = chats.get(chatId);
        if (!entry?.watch?.monitors.some(m => m.id === id)) return;
        entry.watch.stops.push(id);
        stopMonitors(entry);
      },
      abort: chatId => {
        const entry = chats.get(chatId);
        if (!entry) throw Error('Pi is not connected');
        return queues.stop(entry);
      },
      rpc: (chatId, id, type, params) => {
        params ??= {}; // null when it came as JSON
        const allowed = rpcCommands[type];
        if (!Object.hasOwn(rpcCommands, type) || typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id) || typeof params !== 'object' || !params) throw Error('Invalid command');
        for (const [key, value] of Object.entries(params)) {
          if (!allowed.includes(key) || typeof value !== 'string' || value.length > 10_000) throw Error('Invalid command parameter');
        }
        if (writingCommands.has(type)) checkLock(chats.get(chatId)?.cwd ?? client.workspace);
        if (type === 'switch_session') {
          if (!knownSession(params.sessionPath)) throw Error('Unknown session');
          // Two Pis writing one session file would garble it.
          if ([...chats.values()].some(e => e.chatId !== chatId && e.sessionFile === params.sessionPath)) throw Error('This chat is already open on another device');
          const entry = chats.get(chatId);
          if (entry) entry.sessionFile = params.sessionPath;
        }
        if (type === 'compact' && chats.has(chatId)) queues.compacting(chats.get(chatId), id);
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
      // The chats of this folder (here: true), then the most recent ones of your other folders, each with the folder
      // it belongs to. Pi keeps each folder's chats in a folder of their own under its sessions folder.
      sessions: async () => {
        if (!client.workspace) return [];
        const dir = await sessionRoot(client.workspace);
        const jsonl = async folder => { try { return (await readdir(folder)).filter(f => f.endsWith('.jsonl')).map(f => join(folder, f)); } catch { return []; } };
        const newest = async (paths, count) => (await Promise.all(paths.map(async path => ({ path, modified: (await stat(path).catch(() => null))?.mtimeMs ?? 0 }))))
          .sort((a, b) => b.modified - a.modified).slice(0, count);
        const root = await sessionsDir();
        let folders = [];
        try { folders = (await readdir(root, { withFileTypes: true })).filter(e => e.isDirectory()).map(e => join(root, e.name)).filter(f => f !== dir); } catch {}
        const [hereFiles, otherFiles] = await Promise.all([
          jsonl(dir).then(files => newest(files, 150)), // read past the list's 60, since opening a chat touches its file
          Promise.all(folders.map(jsonl)).then(lists => newest(lists.flat(), 240)),
        ]);
        const readAll = list => Promise.all(list.map(s => readSession(s.path).catch(() => null))).then(read => read.filter(Boolean));
        const [mine, theirs] = await Promise.all([readAll(hereFiles), readAll(otherFiles)]);
        const byPath = new Map([...mine, ...theirs].map(s => [s.path, s]));
        for (const session of [...mine, ...theirs]) {
          if (!session.parent) continue;
          const original = byPath.get(session.parent) ?? await readSession(session.parent).catch(() => null);
          if (original) Object.assign(session, placeFork(session, original));
        }
        const home = homedir();
        const folderName = cwd => cwd === home || cwd.startsWith(home + '/') ? '~' + cwd.slice(home.length) : cwd;
        const shown = (list, count, here) => list.filter(s => s.messages && (here || (s.cwd && s.cwd !== client.workspace)))
          .sort((a, b) => b.modified - a.modified).slice(0, count)
          .map(({ ids, users, ...rest }) => ({ ...rest, here, folder: folderName(here ? client.workspace : rest.cwd) }));
        const sessions = [...shown(mine, 60, true), ...shown(theirs, 80, false)];
        // Scheduled tasks' runs: those going on, and those you haven't opened ('done' or 'failed').
        const going = new Set([...chats.values()].filter(e => e.unattended).map(e => e.sessionFile)), unread = schedule.unread();
        for (const s of sessions) { if (going.has(s.path)) s.working = true; if (unread.has(s.path)) s.unread = unread.get(s.path); }
        client.listedSessions = new Set(sessions.map(s => s.path));
        client.listedFolders = new Map(sessions.filter(s => !s.here).map(s => [s.path, s.cwd]));
        return sessions;
      },
      // Finds text in the chats this app has listed (the sidebar's): your messages and Pi's replies, not tool output.
      // Each chat that has it, with how many times and a snippet around the first; most recent chats first.
      searchSessions: async query => {
        if (typeof query !== 'string' || !query.trim() || query.length > 200) return [];
        const needle = query.trim().toLowerCase().replace(/\s+/g, ' ');
        const paths = [...new Set([...(client.listedSessions ?? []), ...(client.listedElsewhere ?? [])])];
        const found = await Promise.all(paths.map(async path => {
          let text;
          try { text = await readFile(path, 'utf8'); } catch { return null; }
          if (!text.toLowerCase().includes(needle.split(' ')[0])) return null; // quick skip before parsing
          let count = 0, snippet = null, role = null, last = 0;
          for (const line of text.split('\n')) {
            if (!line.includes('"role":"user"') && !line.includes('"role":"assistant"')) continue;
            let entry;
            try { entry = JSON.parse(line); } catch { continue; }
            const message = entry.message;
            if (entry.type !== 'message' || (message?.role !== 'user' && message?.role !== 'assistant')) continue;
            const said = sessionText(message.content).replace(/\s+/g, ' ');
            const lower = said.toLowerCase();
            for (let at = lower.indexOf(needle); at !== -1; at = lower.indexOf(needle, at + needle.length)) {
              count++;
              if (snippet == null) {
                const from = Math.max(0, at - 50), to = Math.min(said.length, at + needle.length + 70);
                snippet = { before: (from ? '…' : '') + said.slice(from, at), match: said.slice(at, at + needle.length), after: said.slice(at + needle.length, to) + (to < said.length ? '…' : '') };
                role = message.role;
              }
            }
            last = Date.parse(entry.timestamp) || last;
          }
          return count ? { path, count, snippet, role, modified: last } : null;
        }));
        return found.filter(Boolean).sort((a, b) => b.modified - a.modified).slice(0, 50);
      },
      // Another folder's chats, without switching to it: for the desktop app's list of a project kept on a server.
      folderSessions: async folder => {
        if (typeof folder !== 'string' || !isAbsolute(folder)) throw Error('Invalid folder');
        const dir = await sessionRoot(folder);
        let files = [];
        try { files = (await readdir(dir)).filter(f => f.endsWith('.jsonl')).map(f => join(dir, f)); } catch {}
        const dated = await Promise.all(files.map(async path => ({ path, modified: (await stat(path).catch(() => null))?.mtimeMs ?? 0 })));
        const read = (await Promise.all(dated.sort((a, b) => b.modified - a.modified).slice(0, 150).map(s => readSession(s.path).catch(() => null)))).filter(Boolean);
        const byPath = new Map(read.map(s => [s.path, s]));
        for (const session of read) if (session.parent && byPath.has(session.parent)) Object.assign(session, placeFork(session, byPath.get(session.parent)));
        const list = read.filter(s => s.messages).sort((a, b) => b.modified - a.modified).slice(0, 60).map(({ ids, users, ...rest }) => rest);
        for (const s of list) client.listedElsewhere.add(s.path); // opening one of them reads it first
        return list;
      },
      // A new chat in another folder of the list (its + button): Texture switches to that folder first.
      openListedFolder: async cwd => {
        if (typeof cwd !== 'string' || ![...(client.listedFolders?.values() ?? [])].includes(cwd)) throw Error('Unknown folder');
        if (!(await stat(cwd).catch(() => null))?.isDirectory()) throw Error('This folder no longer exists: ' + cwd);
        if (cwd !== client.workspace) setWorkspace(cwd);
      },
      // Opening a chat from another folder of the list: Texture switches to that folder first.
      openSessionFolder: async path => {
        const cwd = client.listedFolders?.get(path);
        if (!cwd) throw Error('Unknown session');
        if (!(await stat(cwd).catch(() => null))?.isDirectory()) throw Error('This chat’s folder no longer exists: ' + cwd);
        const switched = cwd !== client.workspace;
        if (switched) setWorkspace(cwd);
        return { cwd, switched };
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
          // What a monitor saw (pi/monitor.mjs), as Pi gives it.
          if (entry.type === 'custom_message' && entry.customType === 'texture-monitor') messages.push({ role: 'custom', customType: entry.customType, content: entry.content, details: entry.details, timestamp: Date.parse(entry.timestamp) });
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
      plugins: (opts) => pluginStore.list(opts && typeof opts === 'object' ? { platform: opts.platform ?? null } : {}),
      installPlugin: (sourcePath) => pluginStore.install(sourcePath),
      removePlugin: (id) => pluginStore.remove(id),
      // Lists direct children of any directory (supports ~/, absolute paths, ../, and workspace-relative paths) for Tab completion.
      listDir: async (dir = '') => {
        if (typeof dir !== 'string' || dir.length > 4096 || dir.includes('\0')) return [];
        const home = homedir();
        const expanded = dir === '~' ? home : dir.startsWith('~/') ? join(home, dir.slice(2)) : dir;
        const base = client.workspace || home;
        const target = expanded ? (isAbsolute(expanded) ? expanded : resolve(base, expanded)) : base;
        let entries;
        try { entries = await readdir(target, { withFileTypes: true }); } catch { return []; }
        const prefix = dir && !dir.endsWith('/') ? dir + '/' : dir;
        const items = [];
        for (const entry of entries) {
          let isDir = entry.isDirectory();
          if (!isDir && entry.isSymbolicLink()) {
            try { isDir = (await stat(join(target, entry.name))).isDirectory(); } catch {}
          }
          items.push({ name: prefix + entry.name + (isDir ? '/' : ''), isDir });
          if (items.length >= 1000) break;
        }
        items.sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));
        return items.slice(0, 500).map(i => i.name);
      },
      // Texture's built-in extensions are listed with Pi's, switchable like them (see togglePackageResources).
      packages: async () => {
        const list = await packageHelper('list');
        const own = extensions.map(extension => ({ path: extension.path, enabled: extensionOn(extension), origin: 'texture', name: extension.name }));
        return { ...list, resources: { ...list.resources, extensions: [...(list.resources?.extensions ?? []), ...own] } };
      },
      // Picking a model or thinking level in Texture also makes it the default for new chats (Pi's RPC set_model
      // changes only the chat it is sent to).
      saveDefaults: ({ provider, modelId, thinkingLevel } = {}) => packageHelper('defaults', JSON.stringify({ provider, modelId, thinkingLevel })),
      replyLimit,
      setReplyLimit: async tokens => {
        if (!Number.isInteger(tokens) || tokens < 0 || (tokens && tokens < 1000) || tokens > 10_000_000) throw Error('Invalid reply limit');
        await saveSetting('replyLimit', tokens);
      },
      // Pi's own settings for chats, in its settings file (see chatSettings in packages.mjs).
      chatSettings: () => packageHelper('chat-settings', JSON.stringify({ cwd: client.workspace })),
      setChatSettings: async ({ compaction, cacheWarming } = {}) => {
        const saved = await packageHelper('chat-settings', JSON.stringify({ cwd: client.workspace, changes: { compaction, cacheWarming } }));
        // A running Pi has read the file already. It can be told this one (and saves it too: not in the smoke test, whose
        // chats use your own settings file); the other is read as the next chat opens.
        if (compaction !== undefined && !smoke) for (const chatId of chats.keys()) send(chatId, { type: 'set_auto_compaction', enabled: compaction, id: randomUUID() }).catch(() => {});
        return saved;
      },
      togglePackageResource: (type, path, enabled) => {
        if (typeof path !== 'string' || path.length > 4096) throw Error('Invalid resource');
        return packageHelper('toggle', JSON.stringify({ type, path, enabled }));
      },
      // Several switches saved at once: Pi's settings are written once, with all of them or none.
      togglePackageResources: async changes => {
        if (!Array.isArray(changes) || !changes.length || changes.length > 1000) throw Error('Invalid changes');
        const clean = changes.map(({ type, path, enabled } = {}) => {
          if (typeof path !== 'string' || path.length > 4096) throw Error('Invalid resource');
          return { type, path, enabled };
        });
        const ownOf = change => extensions.find(extension => extension.path === change.path), rest = clean.filter(change => !ownOf(change));
        if (rest.length) await packageHelper('toggle', JSON.stringify(rest));
        for (const change of clean) if (ownOf(change)) await saveSetting(ownOf(change).key, change.enabled === true);
      },
      // A package's page: its README and details. An installed one is read from its folder; an npm one that is not
      // installed (or has no README there) comes from the npm registry, which keeps each version's README.
      packageReadme: async ({ source, name } = {}) => {
        let local = {};
        if (source !== undefined) {
          if (!packageSource(source)) throw Error('Not a package source');
          local = await packageHelper('readme', JSON.stringify({ source }));
          if (local.readme || !source.startsWith('npm:')) return { ...local, from: 'local' };
          name = source.slice(4).replace(/(.)@[^/@]*$/, '$1');
        }
        if (typeof name !== 'string' || !/^(?:@[\w.-]+\/)?[\w.-]+$/.test(name) || name.length > 214) throw Error('Not an npm package name');
        if (smoke) return { name, version: '1.0.0', description: 'Catalog fixture', readme: '# ' + name + '\n\nA **fixture** README with [a link](https://example.com).', from: 'npm' };
        const response = await fetch('https://registry.npmjs.org/' + name.replace('/', '%2F'), { signal: AbortSignal.timeout(15_000), headers: { accept: 'application/json' } });
        if (!response.ok) throw Error(response.status === 404 ? name + ' is not on npm' : 'npm did not answer (' + response.status + ')');
        const pkg = await response.json();
        const latest = pkg.versions?.[pkg['dist-tags']?.latest] ?? {};
        const text = value => typeof value === 'string' ? value : undefined;
        return {
          name, version: text(latest.version), description: text(pkg.description ?? latest.description), license: text(latest.license ?? pkg.license),
          homepage: text(pkg.homepage ?? latest.homepage), repository: text(typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url),
          readme: (text(pkg.readme) || text(latest.readme) || local.readme || '').slice(0, 1_000_000), from: 'npm',
        };
      },
      // Model providers: the ones you can sign in to, and which you are signed in to (never the credentials).
      loginProviders: async () => smoke ? { providers: smokeProviders() } : loginHelper('providers'),
      login: (id, type, attempt) => smoke ? smokeLogin(client, id, type, attempt) : startLogin(client, id, type, attempt),
      loginAnswer: (id, value) => {
        if (typeof id !== 'string' || id.length > 20 || (value !== null && (typeof value !== 'string' || value.length > 20_000))) throw Error('Invalid answer');
        if (smoke) return smokeAnswer(client, id, value);
        client.login?.stdin.write(JSON.stringify(value === null ? { id, cancel: true } : { id, value }) + '\n');
      },
      loginCancel: () => { if (smoke) return smokeAnswer(client, null, null); client.login?.stdin.write('{"abort":true}\n'); },
      logout: async id => {
        if (!providerId(id)) throw Error('Invalid provider');
        if (smoke) { smokeSignedIn.delete(id); return { done: { providerId: id } }; }
        return loginHelper('logout', id);
      },
      // Connectors (MCP servers): the list comes at once; connectorStates connects to each, which can take a while.
      connectors: async () => smoke ? { supported: true, errors: [], servers: [...smokeConnectors.values()] } : mcp(['list']),
      connectorStates: async () => smoke ? smokeStates() : mcp(['check']),
      // A connector's README, from its GitHub repository: { readme, base } (base: where its relative links go).
      connectorReadme: async ({ repo, folder } = {}) => {
        if (!registry.isRepo(repo) || (folder != null && !registry.isFolder(folder))) throw Error('Not a repository');
        if (smoke) return { readme: '# Smoke\n\nWhat it **does**.', base: 'https://github.com/' + repo + '/blob/HEAD/' };
        const places = [...new Set([folder, ''].filter(at => at != null))].flatMap(at => ['README.md', 'readme.md'].map(file => [at ? at + '/' : '', file]));
        for (const [at, file] of places) {
          const response = await fetch('https://raw.githubusercontent.com/' + repo + '/HEAD/' + at + file, { signal: AbortSignal.timeout(15_000) }).catch(() => { throw Error('Could not reach GitHub.'); });
          if (response.ok) return { readme: (await response.text()).slice(0, 1_000_000), base: 'https://github.com/' + repo + '/blob/HEAD/' + at };
          if (response.status !== 404) throw Error('GitHub did not answer (' + response.status + ').');
        }
        return { readme: '', base: '' };
      },
      connectorCatalog: (query, cursor) => connectorCatalog(query, cursor),
      addConnector: async fields => {
        const { name, config } = connectorConfig(fields);
        if (!smoke) return mcp(['add'], { name, config });
        if (smokeConnectors.has(name)) throw Error('There is already a connector named “' + name + '”.');
        smokeConnectors.set(name, { name, kind: config.url ? 'http' : 'stdio', where: config.url ?? [config.command, ...(config.args ?? []).filter(arg => arg !== '-y').slice(0, 1)].join(' '), enabled: true, signedIn: false });
      },
      connectorKey: async ({ name, header, key } = {}) => {
        const { config } = connectorConfig({ name, url: 'https://texture.invalid', headers: { [header]: key } }); // the same rules as when adding
        if (!key.trim()) throw Error('Invalid key');
        if (smoke) return void Object.assign(smokeConnectors.get(name), { header, key, where: smokeConnectors.get(name).where });
        return mcp(['key', name], { header, key: config.headers[header] });
      },
      // One connector's entry in mcp.json, to edit: its keys stay here, with <saved-1>… in their place.
      connectorConfig: async name => {
        if (!connectorName(name)) throw Error('Invalid connector');
        if (!smoke) return mcp(['config', name]);
        return { config: { url: smokeConnectors.get(name).where, headers: { Authorization: '<saved-1>' } }, revision: '1' };
      },
      editConnector: async ({ name, config, revision } = {}) => {
        if (!connectorName(name) || !config || typeof config !== 'object' || Array.isArray(config) || typeof revision !== 'string' || JSON.stringify(config).length > 100_000) throw Error('Invalid connector');
        if (!smoke) return mcp(['edit', name], { config, revision });
        if (!config.url) throw Error('Expected "command" or "url"');
        smokeConnectors.get(name).where = config.url;
      },
      toggleConnectors: async changes => {
        if (!Array.isArray(changes) || !changes.every(c => connectorName(c?.name) && typeof c.enabled === 'boolean')) throw Error('Invalid change');
        if (!smoke) return mcp(['toggle'], changes.map(({ name, enabled }) => ({ name, enabled })));
        for (const { name, enabled } of changes) smokeConnectors.get(name).enabled = enabled;
      },
      removeConnector: async name => {
        if (!connectorName(name)) throw Error('Invalid connector');
        return smoke ? void smokeConnectors.delete(name) : mcp(['remove', name]);
      },
      connectorLogin: async (name, attempt) => {
        if (!connectorName(name) || !validAttempt(attempt)) throw Error('Invalid login');
        return smoke ? smokeConnectorLogin(client, name, attempt) : runLogin(client, 'mcp:' + name, attempt, 'mcp.mjs', ['login', name]);
      },
      connectorLogout: async name => {
        if (!connectorName(name)) throw Error('Invalid connector');
        if (!smoke) return mcp(['logout', name]);
        smokeConnectors.get(name).signedIn = false;
      },
      installPackage: source => piPackageCommand('install', source),
      removePackage: source => piPackageCommand('remove', source),
      packageUpdates: packages => packageUpdates(packages),
      // pi update <source> for one package; pi update --extensions for all of them.
      updatePackage: source => smoke ? { output: 'Updated' } : piPackageCommand('update', source),
      updatePackages: () => smoke ? { output: 'Updated' } : runPi(['update', '--extensions', '--no-approve']),
      // The first 40, as a list: kept for clients from before the catalog loaded more as you scroll.
      searchPackages: async query => (await catalogPage(query, 0, 40)).items,
      // One page of the catalog, most downloaded first: { items, total, more }.
      catalogPage: (query, offset = 0, limit = 48) => catalogPage(query, offset, limit),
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
            replies.push([t, cost, input, output, cacheRead, cacheWrite, modelIndex.get(model), index, key]);
          }
        }
        return { root, sessions: out, models, replies };
      },
      // Scheduled tasks on this device (schedule.cjs). alwaysOn: whether they run without Texture open.
      tasks: () => ({ alwaysOn, tasks: schedule.list().map(task => ({ ...task, folder: folderLabel(task.cwd) })) }),
      // chat: only to put back a reminder Pi deleted, in a chat you can see.
      saveTask: fields => {
        if (fields?.chat != null && fields.id == null && !knownSession(fields.chat)) throw Error('Unknown session');
        return schedule.save(fields ?? undefined);
      },
      switchTask: (id, on) => schedule.switch(id, on),
      runTask: id => schedule.runNow(id),
      deleteTask: id => schedule.remove(id),
      tasksSeen: path => schedule.seen(path),
      taskFolders: async () => [...new Set([...(client.workspace && !lockedBy(client.workspace) ? [client.workspace] : []), ...await taskFolders()])].slice(0, 200).map(cwd => ({ cwd, folder: folderLabel(cwd) })),
      taskModels: () => taskModels(),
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
    Object.assign(handlers, files.handlersFor({ get workspace() { return client.workspace; }, resolveLink }));
    return {
      handlers, setWorkspace, resolveLink,
      get workspace() { return client.workspace; },
      // A client that reconnects catches up on chat events; null when too much was missed.
      eventsSince,
      disconnect() {
        clients.delete(client);
        client.login?.kill(); client.login = null;
        if (!keepChats) return stopAll();
        for (const chatId of client.attached) { const entry = chats.get(chatId); if (entry) checkIdle(entry); }
      },
    };
  }

  return {
    connect, stopAll, schedule, artifactPath, files, sessionRoot, imageTypes, imageLimit,
    relay: broadcast, // other devices' events (the hub), numbered with this one's so a client catches up on both
    get seq() { return seq; },
    setLock: fn => { lockedBy = fn; },
    busyIn: cwd => [...chats.values()].some(e => e.cwd === cwd && (e.busy || watching(e))),
  };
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

// Usage from several devices as one. Each part is { device: { id, name, here, at }, usage }, usage being what usage()
// returns on that device. A chat moved between devices has the same replies on both, under the same ids: each counts
// once, for the first part that has it, so parts go in the order to credit them (this device first). Sessions say
// which device they are on, and chat names the chat whatever device its copy is on (its file's name, kept by moves).
function mergeUsage(parts) {
  const devices = [], sessions = [], models = [], modelIndex = new Map(), replies = [], seen = new Set();
  for (const { device, usage } of parts) {
    if (!validUsage(usage)) continue;
    const d = devices.push({ id: String(device.id), name: String(device.name), here: !!device.here, at: device.at ?? null }) - 1;
    const offset = sessions.length;
    for (const s of usage.sessions) sessions.push({ path: s.path, parent: s.parent, cwd: s.cwd, label: s.label, started: s.started, device: d, chat: basename(String(s.path ?? '')) });
    for (const r of usage.replies) {
      const key = r[8];
      if (typeof key === 'string') { if (seen.has(key)) continue; seen.add(key); }
      const model = String(usage.models[r[6]] ?? '?/?');
      if (!modelIndex.has(model)) { modelIndex.set(model, models.length); models.push(model); }
      replies.push([r[0], r[1], r[2], r[3], r[4], r[5], modelIndex.get(model), r[7] + offset, key]);
    }
  }
  return { devices, sessions, models, replies };
}
// Whether usage another device sent has the shape usage() gives, so it can be kept and shown.
function validUsage(u) {
  if (!u || !Array.isArray(u.sessions) || !Array.isArray(u.models) || !Array.isArray(u.replies)) return false;
  if (u.sessions.length > 200_000 || u.models.length > 10_000 || u.replies.length > 2_000_000) return false;
  const text = (v, max) => v == null || (typeof v === 'string' && v.length <= max);
  const num = v => v == null || Number.isFinite(v);
  return u.models.every(m => text(m, 500))
    && u.sessions.every(s => s && text(s.path, 4096) && text(s.parent, 4096) && text(s.cwd, 4096) && text(s.label, 500) && num(s.started))
    && u.replies.every(r => Array.isArray(r) && r.length >= 8 && r.slice(0, 6).every(num) && Number.isInteger(r[6]) && r[6] >= 0 && r[6] < u.models.length
      && Number.isInteger(r[7]) && r[7] >= 0 && r[7] < u.sessions.length && text(r[8], 300));
}

module.exports = { createBackend, attachment, imageTypes, imageLimit, mergeUsage, validUsage };
