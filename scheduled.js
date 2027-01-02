// Scheduled: prompts that run by themselves at set times (schedule.cjs), on this device and on each of your servers.
// The list shows every device's; adding or changing one opens a window. Times show on this device's clock.
let taskLists = new Map(); // device -> { alwaysOn, tasks } or { problem }
let tasksLoad = 0, tasksLoaded = 0, taskEdit = null;
const taskModelLists = new Map(); // device -> { current, models }, asked once
const taskCall = (device, method, ...args) => pkgCallOn(device, method, ...args).catch(err => {
  const message = cleanError(err);
  throw Error(/Unknown request/.test(message) ? 'Update this server to schedule tasks on it.' : message);
});
const taskDevices = () => ['local', ...pkgServers().filter(d => d.status === 'online').map(d => d.id)];
const taskPlace = device => device === 'local' ? (pi.remote ? pi.hub ? 'This phone' : 'This server' : 'This computer') : deviceOf(device).name;
const taskIcons = { run: 'play', edit: 'pencil', remove: 'trash-2' };
function taskIcon(icon, label, onclick) {
  const b = loginButton('', onclick, 'pkg-icon ' + icon);
  b.title = label; b.setAttribute('aria-label', label);
  b.innerHTML = textureIconHTML(taskIcons[icon] ?? icon);
  return b;
}
function taskNote(text = '', isError = false) { $('scheduled-status').textContent = text; $('scheduled-status').classList.toggle('error', isError); }

async function loadTasks() {
  const load = ++tasksLoad;
  const lists = await Promise.all(taskDevices().map(async device => [device, await taskCall(device, 'tasks').catch(err => ({ problem: err.message, tasks: [] }))]));
  if (load !== tasksLoad) return;
  taskLists = new Map(lists); tasksLoaded = load;
  taskChatInFront();
  if (view === 'scheduled') noticeTasks();
  renderTasks();
}
// Seeing the list takes the mark off the sidebar's Scheduled; the chats stay marked until you open them.
function noticeTasks() {
  for (const [device, list] of taskLists) if (list.tasks.some(t => t.fresh)) { for (const t of list.tasks) t.fresh = false; taskCall(device, 'tasksSeen').catch(() => {}); }
}
function taskChatOpened(path, device = 'local') {
  const mine = (taskLists.get(device)?.tasks ?? []).filter(t => t.unread.includes(path));
  if (!mine.length) return;
  for (const t of mine) { t.unread = t.unread.filter(p => p !== path); if (t.last?.session === path) t.fresh = false; }
  for (const s of sessions) if (s.path === path && s.device === device) s.unread = undefined;
  taskCall(device, 'tasksSeen', path).catch(() => {});
}
// Looking at a run as it ends, or coming back to it, is reading it.
function taskChatInFront() { if (!view && document.visibilityState === 'visible' && active?.sessionFile) taskChatOpened(active.sessionFile, active.device); }
document.addEventListener('visibilitychange', taskChatInFront);
// What the page hears of (onEvent in renderer.js): a device's tasks changed, or there are other devices to ask.
let tasksSoon;
function scheduleEvent({ type, device }) {
  if (type === 'texture_schedule' || type === 'texture_devices' || (!device && ['texture_workspace', 'texture_resync'].includes(type))) {
    clearTimeout(tasksSoon);
    tasksSoon = setTimeout(() => { loadTasks(); if (type === 'texture_schedule') refreshHistory(); }, 100);
  }
}

const taskClock = t => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
function taskTime(t) {
  const days = Math.round((startOfDay(t) - startOfDay(Date.now())) / dayMs);
  const date = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days > 1 && days < 7 ? new Date(t).toLocaleDateString(undefined, { weekday: 'long' })
    : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(new Date(t).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
  return date + ' ' + taskClock(t);
}
const taskZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const taskCity = zone => zone.split('/').pop().replace(/_/g, ' ');
const taskDay = (d, weekday = 'short') => new Date(Date.UTC(2023, 0, 1 + d)).toLocaleDateString(undefined, { weekday, timeZone: 'UTC' }); // 2023 began on a Sunday
const taskWeek = [1, 2, 3, 4, 5, 6, 0];
function taskRepeatText({ when, zone }) {
  if (when.type === 'once') return 'Once';
  if (when.type === 'hours') return when.every === 1 ? 'Every hour' : 'Every ' + when.every + ' hours';
  const days = when.type === 'daily' ? 'Daily' : when.days.join() === '1,2,3,4,5' ? 'Weekdays' : taskWeek.filter(d => when.days.includes(d)).map(d => taskDay(d)).join(', ');
  return days + (zone === taskZone() ? '' : ' at ' + when.time + ' in ' + taskCity(zone));
}
// How the last run went: [dot colour, words, details].
function taskLastText({ last, run, paused }) {
  if (run) return ['wait', 'Running'];
  if (!last) return ['off', 'Not run yet'];
  const { status, error, declined, ended } = last, time = ago(ended);
  if (status === 'failed') return ['bad', (paused ? 'Paused, failed 3 times: ' : 'Failed ' + time + ': ') + error, error];
  if (status === 'interrupted') return ['bad', 'Cut short ' + time, error];
  if (status === 'stopped') return ['off', 'Stopped ' + time];
  return declined ? ['ask', 'Ran ' + time + ', a question was declined', declined] : ['on', 'Ran ' + time];
}
function taskRow(device, task) {
  const act = (method, ...args) => async () => { taskNote(); try { await taskCall(device, method, task.id, ...args); } catch (err) { taskNote(err.message, true); } loadTasks(); };
  const [dot, words, details] = taskLastText(task), session = task.run?.session ?? task.last?.session ?? task.chat;
  const last = loginEl(session ? 'button' : 'span', { className: 'task-last' + (dot === 'bad' ? ' bad' : ''), title: (details ? details + '\n' : '') + (session ? 'Open its chat' : '') },
    loginEl('span', { className: 'connector-dot ' + dot }), loginEl('span', { className: 'task-words', textContent: words }));
  if (session) { last.type = 'button'; last.onclick = () => openTaskChat(device, session); }
  const box = switchInput(task.enabled, task.name + ': on', 'task:' + task.id);
  box.disabled = false;
  box.onchange = () => {
    // Its one time has passed: a new one is needed first.
    if (box.checked && task.when.type === 'once' && task.when.at <= Date.now()) { box.checked = false; return openTask(device, task); }
    act('switchTask', box.checked)();
  };
  const run = taskIcon('run', task.run ? 'Running' : 'Run now', act('runTask'));
  run.disabled = !!task.run;
  return loginEl('article', { className: 'pkg-card task' + (task.enabled ? '' : ' off') + (task.unread.length ? ' unread' : '') },
    loginEl('div', { className: 'task-text' }, loginEl('strong', { textContent: task.name, title: task.prompt }),
      loginEl('span', { className: 'pkg-meta' }, loginEl('span', { className: 'task-next', textContent: task.next ? taskTime(task.next) : task.when.type === 'once' && task.last ? 'Done' : 'Off' }),
        ' · ' + taskRepeatText(task) + ' · ', loginEl('span', { title: task.cwd, textContent: (task.chat ? 'Reminder in ' : '') + (task.folder.split(/[\\/]/).pop() || task.folder) })),
      last),
    loginEl('div', { className: 'task-actions' }, run, taskIcon('edit', 'Edit', () => openTask(device, task)),
      taskIcon('remove', 'Delete', () => { if (confirm('Delete “' + task.name + '”? Its chats stay.')) act('deleteTask')(); }), box));
}
function renderTasks() {
  for (const card of document.querySelectorAll('.schedule-card')) card.refresh();
  const all = [...taskLists.values()].flatMap(list => list.tasks), fresh = all.filter(t => t.fresh);
  const mark = $('scheduled-mark');
  mark.hidden = !fresh.length;
  mark.classList.toggle('failed', fresh.some(t => t.last?.status !== 'ok'));
  mark.setAttribute('aria-label', mark.classList.contains('failed') ? 'A run failed' : 'New runs');
  if (view !== 'scheduled') return;
  const focused = document.activeElement?.dataset?.focusKey;
  const several = taskLists.size > 1;
  $('scheduled-list').replaceChildren(...[...taskLists].flatMap(([device, { alwaysOn, tasks, problem }]) => {
    if (several && !tasks.length && !problem) return [];
    const note = problem ?? (alwaysOn ? '' : 'Runs only while Texture is open');
    return [loginEl('section', { className: 'pkg-list' },
      several || (note && (tasks.length || problem)) ? loginEl('p', { className: 'task-place' }, several ? loginEl('strong', { textContent: taskPlace(device) }) : null, note ? loginEl('span', { textContent: note }) : null) : null,
      ...tasks.slice().sort((a, b) => (a.next ?? Infinity) - (b.next ?? Infinity) || b.created - a.created).map(task => taskRow(device, task)))];
  }));
  if (!all.length && ![...taskLists.values()].some(l => l.problem)) $('scheduled-list').append(loginEl('p', { className: 'pkg-empty', textContent: 'Have Pi do something at set times, such as a check every morning.' }));
  if (focused) $('scheduled-list').querySelector('[data-focus-key="' + CSS.escape(focused) + '"]')?.focus();
}
async function openTaskChat(device, path) {
  const listed = () => sessions.some(s => s.path === path && s.device === device);
  if (!listed()) await refreshHistory();
  if (!listed()) return taskNote('That chat isn’t in the list of chats.', true);
  const open = [...chats.values()].find(c => c.sessionFile === path && c.device === device);
  if (!open) return openSaved(path, device);
  taskChatOpened(path, device);
  activate(open);
}

// What Pi scheduled from a chat (its schedule_task tool, pi/schedule.mjs): the task as it is now, and Undo while the chat
// is still where it happened. details: { action, task, before } from schedule-tool.cjs.
function scheduleCard(chat, { action, task: made, before } = {}, live) {
  if (!['create', 'update', 'delete'].includes(action) || typeof made?.id !== 'string' || !made.when) return;
  const since = live ? tasksLoad : 0; // a list asked for before this happened doesn't have it yet
  let undone = false;
  const now = () => taskLists.get(chat.device)?.tasks.find(t => t.id === made.id);
  const name = loginEl('strong'), words = loginEl('span', { className: 'schedule-words' });
  const open = loginEl('button', { type: 'button', className: 'schedule-open', onclick: () => { const task = now(); if (task) openTask(chat.device, task); else showView('scheduled'); } }, name, words);
  const undo = loginButton('Undo', async () => {
    undo.disabled = true;
    try {
      if (action === 'create') await taskCall(chat.device, 'deleteTask', made.id);
      else {
        const id = await taskCall(chat.device, 'saveTask', { ...before, id: action === 'delete' ? undefined : before.id });
        if (action === 'delete' ? !before.enabled : before.enabled !== !!now()?.enabled) await taskCall(chat.device, 'switchTask', id, before.enabled);
      }
      undone = true;
    } catch (err) { undo.title = words.textContent = err.message; undo.disabled = false; return; }
    card.refresh(); loadTasks();
  });
  const card = loginEl('article', { className: 'message schedule-card' }, open, undo);
  open.insertAdjacentHTML('afterbegin', textureIconHTML('clock'));
  card.refresh = () => {
    const known = tasksLoaded > since, listed = now(), gone = undone ? action === 'create' : action === 'delete' || (known && !listed);
    const task = listed ?? made;
    name.textContent = task.name;
    const next = task.next ? taskTime(task.next) : task.when.type === 'once' && listed?.last ? 'Done' : 'Off';
    words.textContent = gone ? 'Deleted' : undone ? 'Undone' : next + ' · ' + taskRepeatText(task) + (task.chat || task.reminder ? ' · Reminder' : '');
    card.classList.toggle('gone', gone);
    undo.hidden = !live || undone || (gone && action !== 'delete') || (action === 'create' && next === 'Done');
  };
  card.refresh();
  if (chat === active) follow();
  chat.el.append(card);
}

// The window for a new task, or to change one.
const taskDialog = $('task-dialog');
const taskField = id => $('task-' + id);
async function openTask(device = 'local', task = null, cwd = null) {
  const devices = taskDevices().filter(d => !taskLists.get(d)?.problem);
  if (!task) device = devices.includes(active?.device) ? active.device : devices[0] ?? 'local';
  taskEdit = { device, task, cwd, zone: task && ['daily', 'days'].includes(task.when.type) ? task.zone : taskZone() };
  $('task-title').textContent = task ? 'Edit task' : 'New task';
  $('task-save').textContent = task ? 'Save' : 'Add';
  $('task-save').disabled = false;
  $('task-error').textContent = '';
  taskField('prompt').value = task?.prompt ?? '';
  taskField('name').value = task?.name ?? '';
  const when = task?.when ?? { type: 'daily', time: '09:00' };
  const soon = new Date(when.type === 'once' && when.at > Date.now() ? when.at : Math.ceil((Date.now() + 1) / 3_600_000) * 3_600_000);
  taskField('at').value = new Date(soon - soon.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  taskField('time').value = when.time ?? '09:00';
  taskField('every').value = when.every ?? 6;
  for (const box of taskField('days').querySelectorAll('input')) box.checked = (when.days ?? [1, 2, 3, 4, 5]).includes(Number(box.value));
  setTaskRepeat(when.type);
  $('task-device').parentElement.hidden = !!task || devices.length < 2;
  taskField('cwd').parentElement.hidden = taskField('model').parentElement.hidden = !!task?.chat; // a reminder has its chat's
  $('task-device').replaceChildren(...devices.map(d => new Option(taskPlace(d), d, false, d === device)));
  fillTaskDevice();
  taskDialog.showModal();
  if (!touchScreen.matches) taskField('prompt').focus();
}
// The projects and models of the device it runs on. The models take Pi a moment; until then there is what it has now.
async function fillTaskDevice() {
  const edit = taskEdit, { device, task, cwd: preferredCwd } = edit;
  $('task-place-note').textContent = taskLists.get(device)?.alwaysOn === false ? 'Runs only while Texture is open.' : '';
  const project = taskField('cwd'), model = taskField('model');
  const known = task ? [{ cwd: task.cwd, folder: task.folder }] : preferredCwd ? [{ cwd: preferredCwd, folder: preferredCwd }] : [];
  const showFolders = list => {
    const seen = task?.cwd ?? preferredCwd;
    const all = [...known, ...list.filter(f => f.cwd !== seen)], path = f => f.folder.replace(/\\/g, '/'), names = uniqueNames(all.map(path));
    project.replaceChildren(...all.map(f => { const option = new Option(names.get(path(f)), f.cwd); option.title = f.folder; return option; }));
    if (preferredCwd) project.value = preferredCwd;
  };
  const showModels = list => {
    const key = m => m ? JSON.stringify([m.provider, m.id]) : '', chosen = model.value || key(task?.model), starred = starredModels();
    const options = list ? list.models.slice() : [];
    if (task?.model && !options.some(m => key(m) === key(task.model))) options.unshift(task.model);
    options.sort((a, b) => starred.has(b.provider + '/' + b.id) - starred.has(a.provider + '/' + a.id));
    const groups = new Map();
    for (const m of options) groups.set(m.provider, [...groups.get(m.provider) ?? [], m]);
    model.replaceChildren(new Option(list?.current ? 'Default (' + list.current.name + ')' : 'Default', ''), ...[...groups].map(([label, models]) => {
      const group = loginEl('optgroup', { label });
      group.append(...models.map(m => { const option = new Option(m.name, key(m)); option.dataset.name = m.name; return option; }));
      return group;
    }));
    model.value = chosen;
    if (model.selectedIndex < 0) model.value = '';
  };
  showFolders([]); model.replaceChildren(); showModels(taskModelLists.get(device));
  const problem = err => { if (edit === taskEdit) $('task-error').textContent = err.message; };
  taskCall(device, 'taskFolders').then(list => { if (edit === taskEdit) showFolders(list); }).catch(problem);
  if (!taskModelLists.has(device)) taskCall(device, 'taskModels').then(list => { taskModelLists.set(device, list); if (edit === taskEdit) showModels(list); }, () => {}); // Default still works
}
const taskRepeat = () => taskField('repeat').querySelector('[aria-pressed="true"]').dataset.type;
function setTaskRepeat(type) {
  for (const b of taskField('repeat').children) b.setAttribute('aria-pressed', String(b.dataset.type === type));
  taskField('at').hidden = type !== 'once';
  taskField('time').hidden = type !== 'daily' && type !== 'days';
  taskField('days').hidden = type !== 'days';
  taskField('hours').hidden = type !== 'hours';
  showTaskNext();
}
function taskWhen() {
  const type = taskRepeat(), had = taskEdit.task?.when;
  if (type === 'once') return { type, at: taskField('at').value ? new Date(taskField('at').value).getTime() : NaN };
  if (type === 'hours') { const every = Number(taskField('every').value); return { type, every, ...(had?.type === 'hours' && had.every === every ? { from: had.from } : {}) }; }
  return { type, time: taskField('time').value, ...(type === 'days' ? { days: [...taskField('days').querySelectorAll('input:checked')].map(box => Number(box.value)) } : {}) };
}
function showTaskNext() {
  const line = $('task-next');
  line.classList.remove('error');
  try {
    const next = scheduleTimes.nextRun(scheduleTimes.cleanWhen(taskWhen(), Date.now()), Date.now(), taskEdit.zone);
    if (next === null) throw Error('That time has passed.');
    line.textContent = 'Next: ' + taskTime(next) + (taskEdit.zone !== taskZone() && !taskField('time').hidden ? ' (the time above is ' + taskCity(taskEdit.zone) + '’s)' : '');
  } catch (err) { line.textContent = err.message; line.classList.add('error'); }
}
taskField('days').append(...taskWeek.map(d => loginEl('label', { title: taskDay(d, 'long') }, loginEl('input', { type: 'checkbox', value: d, ariaLabel: taskDay(d, 'long') }), loginEl('span', { textContent: taskDay(d) }))));
for (const b of taskField('repeat').children) b.onclick = () => setTaskRepeat(b.dataset.type);
$('task-form').addEventListener('input', event => { $('task-error').textContent = ''; if (event.target.closest('.task-when')) showTaskNext(); });
$('task-device').onchange = () => { taskEdit.device = $('task-device').value; taskEdit = { ...taskEdit }; fillTaskDevice(); };
$('task-cancel').onclick = () => taskDialog.close();
taskDialog.addEventListener('close', () => { taskEdit = null; });
$('task-form').onsubmit = async event => {
  event.preventDefault();
  const { device, task, zone } = taskEdit, option = taskField('model').selectedOptions[0];
  const [provider, id] = option?.value ? JSON.parse(option.value) : [];
  $('task-save').disabled = true;
  try {
    await taskCall(device, 'saveTask', { ...(task ? { id: task.id } : {}), prompt: taskField('prompt').value, name: taskField('name').value.trim(), cwd: taskField('cwd').value,
      model: id ? { provider, id, name: option.dataset.name } : null, when: taskWhen(), zone });
    taskDialog.close();
    taskNote();
    loadTasks();
  } catch (err) { $('task-error').textContent = err.message; }
  $('task-save').disabled = false;
};
$('scheduled-nav').onclick = () => showView('scheduled');
$('task-new').onclick = () => openTask();
if (typeof plugins !== 'undefined') {
  plugins.registerBuffer({
    id: 'scheduled',
    title: 'Scheduled',
    description: 'Manage scheduled tasks and reminders',
    keywords: ['schedule', 'cron', 'timer', 'reminders', 'tasks', 'automate'],
    source: 'texture',
    placement: 'main',
    accepts: ['folder'],
    mount: () => { loadTasks(); },
    onContext: item => {
      if (item?.type === 'folder') {
        loadTasks();
        openTask(item.device ?? 'local', null, item.path);
      }
    },
    methods: {
      list: {
        description: 'List scheduled tasks across devices',
        call: () => [...taskLists.entries()].map(([device, data]) => ({ device, ...data })),
      },
      refresh: {
        description: 'Reload scheduled tasks',
        call: () => loadTasks(),
      },
    },
  });
  plugins.registerAction({
    id: 'scheduled:for-folder',
    title: 'Schedule check on folder',
    description: 'Create a scheduled task targeting a folder',
    keywords: ['schedule', 'cron', 'timer', 'folder', 'automate'],
    source: 'texture',
    accepts: ['folder'],
    run: item => plugins.openBuffer('scheduled', { context: item }),
  });
}
// Times such as "5m ago" and what is next move on while the list is open.
setInterval(() => { if (view === 'scheduled' && document.visibilityState === 'visible') renderTasks(); }, 60_000);
