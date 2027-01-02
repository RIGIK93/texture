// What Pi watches in the background (its monitor tool, pi/monitor.mjs): the running commands at the end of the chat, each
// with Stop, and among the messages what they printed, folded to a line. The backend tells every client (texture_monitors).
// chat.monitors: [{ id, name, command, minutes, since }]. chat.monitorNews: Pi is about to be told of something.
const monitorIconNames = { pulse: 'activity', stop: 'square' };
const monitorIcon = name => textureIconHTML(monitorIconNames[name] ?? name);

// A chat like this keeps its Pi when you go to another one.
const keepsPi = chat => !!(chat.busy || chat.monitors?.length || chat.monitorNews);

function setMonitors(chat, { monitors = [], pending = false } = {}) {
  chat.monitors = monitors.map(({ ran, ...m }) => ({ ...m, since: Date.now() - ran }));
  chat.monitorNews = pending;
}

let monitorsShown = '', monitorTimer;
// Called with every change of the chat in front (see controls).
function renderMonitors() {
  const list = document.getElementById('monitors'), chat = active, monitors = (!chat?.opening && chat?.monitors) || [];
  const shown = JSON.stringify([chat?.id, monitors.map(m => m.id)]);
  if (shown === monitorsShown) return;
  monitorsShown = shown;
  clearInterval(monitorTimer);
  list.hidden = !monitors.length;
  const times = [];
  list.replaceChildren(...monitors.map(m => {
    const row = document.createElement('li');
    row.title = m.command;
    row.innerHTML = monitorIcon('pulse') + '<span class="monitor-name"></span><span class="monitor-time"></span><button type="button" title="Stop">' + monitorIcon('stop') + '</button>';
    row.querySelector('.monitor-name').textContent = m.name;
    const time = row.querySelector('.monitor-time'), stop = row.querySelector('button');
    time.title = 'Stops after ' + m.minutes + ' min';
    times.push(() => { time.textContent = clock(Date.now() - m.since); });
    stop.setAttribute('aria-label', 'Stop ' + m.name);
    stop.onclick = async () => {
      stop.disabled = true;
      try { await api(chat.device).stopMonitor(chat.id, m.id); } catch (err) { stop.disabled = false; error(cleanError(err), chat); }
    };
    return row;
  }));
  const tick = () => { for (const show of times) show(); };
  tick();
  if (times.length) { monitorTimer = setInterval(tick, 1000); follow(); }
}

// What monitors printed, or that they ended: among the steps while Pi works, else on its own.
function monitorEvents(chat, details, at) {
  if (!Array.isArray(details?.events)) return;
  const rows = details.events.map(({ name, lines, left, end }) => {
    lines = Array.isArray(lines) ? lines : [];
    const row = document.createElement(chat.work ? 'li' : 'div');
    row.className = 'monitor-event';
    row.innerHTML = '<details><summary>' + monitorIcon('pulse') + '<span class="monitor-name"></span><span class="monitor-last"></span></summary><pre class="monitor-output"></pre></details>';
    row.querySelector('.monitor-name').textContent = name;
    row.querySelector('.monitor-last').textContent = lines.at(-1) ?? '';
    if (end) {
      const failed = end.how === 'failed' || end.how === 'flood' || (end.how === 'done' && end.code !== 0);
      const words = { time: 'Time limit', flood: 'Too much output', user: 'Stopped', closed: 'Stopped', failed: 'Failed' }[end.how] ?? (end.code ? 'Exit ' + end.code : failed ? 'Failed' : 'Done');
      row.querySelector('summary').append(Object.assign(document.createElement('span'), { className: 'monitor-end' + (failed ? ' failed' : ''), textContent: words, title: end.text ?? '' }));
    }
    row.querySelector('pre').textContent = [left ? '… ' + left + ' earlier lines' : '', ...lines, end?.text ? '(' + end.text + ')' : ''].filter(Boolean).join('\n');
    return row;
  });
  if (chat.work) chat.work.list.append(...rows);
  else {
    const waiting = chat.waiting?.line, article = document.createElement('article');
    article.className = 'message monitor-message';
    article.append(...rows);
    chat.el.append(article);
    if (waiting) { chat.el.append(waiting); placeTodos(chat); }
    if (chat === active) document.getElementById('welcome').hidden = true;
  }
  if (chat === active) follow();
}
