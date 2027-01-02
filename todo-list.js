// The to-do list Pi keeps while it works, in the chat, right above the line that says what Pi is doing: how far it is and
// the current step; open it for all of them. It goes when everything is done. Pi has no to-do list of its own: packages add one, and draw it for the terminal
// only. Their tools' results carry the list too, so it is read from there.
//
// One reader per tool, by its name: takes the result's details, returns [{ text, state, now }] or null when it is not the
// shape it knows (the tool's line in the chat is all there is then). state: 'todo', 'doing' or 'done'; now: the
// step's wording while it is being done, if it has one.
const todoReaders = {
  // @juicesharp/rpiv-todo: every result has the whole list.
  todo(details) {
    const states = { pending: 'todo', in_progress: 'doing', completed: 'done', deleted: 'deleted' };
    if (!Array.isArray(details?.tasks) || !details.tasks.every(t => typeof t?.subject === 'string' && Object.hasOwn(states, t.status))) return null;
    return details.tasks.filter(t => t.status !== 'deleted')
      .map(t => ({ text: t.subject, state: states[t.status], now: typeof t.activeForm === 'string' ? t.activeForm : '' }));
  },
};
const todoIcons = { todo: 'circle', doing: 'circle-dot', done: 'circle-check' };
const todoWords = { todo: 'To do', doing: 'In progress', done: 'Done' };

// A tool ended: when it keeps a to-do list, the chat has the new one.
function readTodos(chat, toolName, result) {
  const tasks = Object.hasOwn(todoReaders, toolName ?? '') && todoReaders[toolName](result?.details);
  if (!tasks) return;
  chat.todos = tasks;
  renderTodos(chat);
}

// Called with every change of the chat in front (see controls), and when its list changes.
function renderTodos(chat = active) {
  if (!chat?.el || chat.opening) return; // drawn whole once it has opened
  const tasks = chat.todos ?? [], shown = JSON.stringify(tasks);
  if (chat.todoBox?.shown === shown) return;
  const done = tasks.filter(t => t.state === 'done').length, current = tasks.find(t => t.state === 'doing') ?? tasks.find(t => t.state === 'todo');
  if (!current) { chat.todoBox?.el.remove(); chat.todoBox = null; return; }
  if (!chat.todoBox) {
    const el = document.createElement('details');
    el.className = 'todos'; el.setAttribute('aria-label', 'To-do list');
    el.append(document.createElement('summary'), document.createElement('ul'));
    el.addEventListener('toggle', () => showCurrentTodo(el));
    chat.todoBox = { el };
  }
  chat.todoBox.shown = shown;
  const box = chat.todoBox.el;
  const icon = state => {
    const svg = textureIcon(todoIcons[state], { class: 'todo-' + state, role: 'img', 'aria-label': todoWords[state] });
    if (state === 'doing') svg.querySelector('circle[r="1"]')?.classList.add('todo-dot');
    return svg;
  };
  const text = words => Object.assign(document.createElement('span'), { className: 'todo-text', textContent: words, title: words });
  const count = Object.assign(document.createElement('span'), { className: 'todo-count', textContent: done + ' of ' + tasks.length });
  box.querySelector('summary').replaceChildren(icon(current.state), text((current.state === 'doing' && current.now) || current.text), count);
  const list = box.querySelector('ul');
  list.replaceChildren(...tasks.map(task => {
    const row = document.createElement('li');
    row.className = task.state;
    row.append(icon(task.state), text(task.text));
    return row;
  }));
  placeTodos(chat);
  showCurrentTodo(box);
}
// Right above what Pi is doing now; when it is doing nothing, above what it did last.
function placeTodos(chat) {
  const box = chat.todoBox?.el;
  if (!box) return;
  const there = box.parentNode === chat.el, line = chat.work?.el ?? chat.waiting?.line ?? (there ? null : [...chat.el.querySelectorAll(':scope > .work')].pop());
  if (line ? line.previousElementSibling !== box : !there) { if (line) line.before(box); else chat.el.append(box); }
}
// In a list longer than its box, the current step is in view.
function showCurrentTodo(box) {
  const list = box.querySelector('ul'), row = list.querySelector('.doing') ?? list.querySelector('.todo');
  if (row) list.scrollTop = row.offsetTop - list.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
}
