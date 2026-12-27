// Branches: other versions of a message, in the same chat. The pencil on a message of yours tries again from there, the
// arrows beside it (‹ 1/2 ›) look at its versions, and the overview beside the chat lists them all.
// Looking never moves Pi: a version is drawn from the chat's saved entries, over the branch Pi is on. Pi goes there only
// when you send (see branches.cjs, which reads the tree, and queue.cjs, which moves Pi right before the message).
// chat.tree: { nodes, here, moves }, null before it is read and false when the chat's device can't (an older Texture).
// chat.view: the last message of the branch you look at, null for Pi's own; its part of the chat is in chat.other.
// chat.edit: the message being edited. chat.sum: whether to take a summary along. chat.kept: the box before you edited.
const branchIcons = {
  tree: '<path d="M21 12h-8"/><path d="M21 6H8"/><path d="M21 18h-8"/><path d="M3 6v4c0 1.1.9 2 2 2h3"/><path d="M3 10v6c0 1.1.9 2 2 2h3"/>',
  edit: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', back: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  summary: '<path d="M21 6H3"/><path d="M15 12H3"/><path d="M17 18H3"/>', name: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
};
const branchIcon = name => {
  if (name === 'left' || name === 'right') {
    const def = window.lucide?.icons?.[name === 'left' ? 'ChevronLeft' : 'ChevronRight'];
    if (def) return window.lucide.createElement(def, { 'aria-hidden': 'true' }).outerHTML;
  }
  return '<svg viewBox="0 0 24 24" aria-hidden="true">' + branchIcons[name] + '</svg>';
};
const branchNode = (chat, id) => chat.tree ? chat.tree.nodes.find(n => n.id === id) : undefined;
// Your messages from the start of the chat to one of them.
function branchPath(chat, id) {
  const byId = new Map(chat.tree ? chat.tree.nodes.map(n => [n.id, n]) : []), path = [];
  for (let node = byId.get(id); node; node = byId.get(node.parent)) path.unshift(node);
  return path;
}
const shownPath = chat => branchPath(chat, chat.view ?? chat.tree?.here);
const hasBranches = chat => !!chat?.tree && chat.tree.nodes.length > branchPath(chat, chat.tree.here).length;
const versionsOf = (chat, node) => chat.tree.nodes.filter(n => n.after === node.after);
// Where a branch was left: Pi's place when that is in it, else its latest message.
function branchEnd(chat, id) {
  if (branchPath(chat, chat.tree.here).some(n => n.id === id)) return chat.tree.here;
  const within = new Set([id]);
  for (const node of chat.tree.nodes) if (within.has(node.parent)) within.add(id = node.id); // in the order they were sent
  return id;
}
// Your messages in the chat as Pi has it, and as it is shown (with the part that stands in for Pi's).
const piUsers = chat => [...chat.el.querySelectorAll('.message.user')].filter(el => !el.closest('.version'));
const shownUsers = chat => [...chat.el.querySelectorAll('.message.user')].filter(el => !chat.other || el.closest('.version') || el.compareDocumentPosition(chat.other.el) & Node.DOCUMENT_POSITION_FOLLOWING);

// What is on screen of a chat while another branch is shown in it, for the search.
const shownBlocks = chat => [...[...chat.el.children].slice(0, [...chat.el.children].indexOf(chat.other.el)), ...chat.other.el.children];

// Reads the tree again: after a turn, a new message of yours, or another client's change.
async function loadBranches(chat) {
  if (!chat?.ready || chat.tree === false || !chats.has(chat.id)) return;
  if (chat.opening) return loadBranchesSoon(chat); // its messages aren't drawn yet
  const load = chat.treeLoad = {};
  let tree;
  try { tree = await api(chat.device).branches(chat.id); } catch (err) { if (/Unknown request/.test(err.message)) chat.tree = false; return; }
  if (chat.treeLoad !== load || chat.hold || chat.opening) return;
  chat.tree = tree;
  if (chat.edit && !branchNode(chat, chat.edit)) stopEdit(chat);
  if (chat.view && !branchNode(chat, chat.view)) chat.view = null;
  tagUsers(piUsers(chat), branchPath(chat, tree.here));
  if (chat.view && !chat.other) await viewBranch(chat, chat.view); // the chat was drawn again meanwhile
  drawBranches(chat);
  if (!chat.editDraft || chat !== active) return;
  const { id, text } = chat.editDraft; // an edit you left
  chat.editDraft = null;
  if (!chat.edit && branchNode(chat, id) && tree.moves && !heldElsewhere(chat)) startEdit(chat, id, { text });
}
function loadBranchesSoon(chat) { clearTimeout(chat.treeTimer); chat.treeTimer = setTimeout(loadBranches, 200, chat); }

// Which entry each message on screen is. A long chat Pi has summarized shows only its end, and a message just sent may not
// be in the tree yet, so they are lined up by their text.
function tagUsers(articles, path) {
  const plain = text => text.replace(/\s+/g, ' ').trim().slice(0, 200), texts = articles.map(el => plain(messageText.get(el) ?? ''));
  const known = path.map(n => plain(n.text.replace(imageNote, '')));
  let shift = Math.min(0, path.length - articles.length);
  if (path.length > articles.length) shift = path.length - articles.length;
  const fits = by => texts.every((text, i) => known[i + by] === undefined || known[i + by].startsWith(text.slice(0, 150)) || text.startsWith(known[i + by]));
  const by = [shift, shift + 1, shift + 2, 0].find(s => s >= 0 && fits(s));
  articles.forEach((el, i) => { const node = by === undefined ? null : path[i + by]; if (node) el.dataset.entry = node.id; else delete el.dataset.entry; });
}

// What the tree adds to the messages: versions, the summary a branch began with, and what an edit would replace.
function drawBranches(chat) {
  if (!chat.tree) return;
  chat.el.classList.toggle('can-branch', chat.tree.moves);
  for (const el of chat.el.querySelectorAll('.edit-from')) if (el.dataset.entry !== chat.edit) el.classList.remove('edit-from');
  const away = !!heldElsewhere(chat);
  for (const el of chat.el.querySelectorAll('.message.user')) {
    const node = branchNode(chat, el.dataset.entry), actions = el.querySelector('.message-actions');
    if (!actions) continue;
    actions.querySelector('.edit-button').disabled = !node || away;
    if (node && node.id === chat.edit) el.classList.add('edit-from');
    const all = node ? versionsOf(chat, node) : [], at = all.indexOf(node), state = all.length > 1 ? at + 1 + '/' + all.length : '';
    let pager = actions.querySelector('.versions');
    if ((pager?.dataset.state ?? '') !== state) {
      if (!state) pager.remove();
      else {
        if (!pager) {
          pager = document.createElement('span');
          pager.className = 'versions';
          pager.innerHTML = '<button type="button" title="Previous version" aria-label="Previous version">' + branchIcon('left') + '</button><span></span><button type="button" title="Next version" aria-label="Next version">' + branchIcon('right') + '</button>';
          actions.append(pager);
        }
        pager.dataset.state = pager.children[1].textContent = state;
        pager.children[0].disabled = at === 0; pager.children[2].disabled = at === all.length - 1;
      }
      actions.classList.toggle('has-versions', !!state);
    }
    const line = el.previousElementSibling?.matches('.branch-summary') ? el.previousElementSibling : null;
    if (node?.summary && !line) el.before(branchSummary(chat, node));
    else if (!node?.summary) line?.remove();
  }
  if (chat === active) { renderForks(); controls(); }
}
function branchSummary(chat, node) {
  const el = document.createElement('details'), all = versionsOf(chat, node), from = new Set(branchPath(chat, node.summary.from).map(n => n.id)), at = all.findIndex(n => from.has(n.id));
  el.className = 'message branch-summary';
  el.innerHTML = '<summary>' + branchIcon('summary') + '<span></span></summary><div class="message-body"></div>';
  el.querySelector('span').textContent = at < 0 ? 'Summary of another branch' : 'Summary of version ' + (at + 1);
  rich(el.lastElementChild, node.summary.text);
  return el;
}

// Shows a branch in place of Pi's, from where they part; what Pi does meanwhile goes on underneath. null: Pi's own again.
// The message picked stays where it is on the screen.
async function viewBranch(chat, view, { from = null, to = null } = {}) {
  if (view && branchPath(chat, chat.tree.here).some(n => n.id === view)) view = null;
  const turn = chat.viewing = {}, top = from?.isConnected ? from.getBoundingClientRect().top : null;
  let messages, path, own, part;
  if (view) {
    path = branchPath(chat, view); own = branchPath(chat, chat.tree.here);
    part = path.findIndex((n, i) => n !== own[i]);
    // Where they part is above what Pi's chat still shows: all of it, then.
    if (own[part] && !piUsers(chat).some(el => el.dataset.entry === own[part].id)) part = 0;
    try { messages = await api(chat.device).branchMessages(chat.id, path.at(-1).tip, path[part].id); }
    catch (err) { return error(cleanError(err), chat); }
    if (chat.viewing !== turn || !chats.has(chat.id)) return;
  }
  endVersion(chat);
  chat.view = view;
  if (view) {
    const el = document.createElement('section');
    el.className = 'version';
    let at = own[part] && piUsers(chat).find(user => user.dataset.entry === own[part].id);
    while (at?.previousElementSibling?.matches('.fork-links, .branch-summary')) at = at.previousElementSibling;
    if (!at && !part) at = chat.el.firstElementChild;
    if (at) at.before(el); else chat.el.append(el);
    chat.other = { id: chat.id, device: chat.device, sessionFile: chat.sessionFile, title: chat.title, el, tools: new Map(), busy: false };
    replayMessages(chat.other, messages);
    tagUsers([...el.querySelectorAll('.message.user')], path.slice(part));
  }
  drawBranches(chat);
  if (chat !== active) return;
  pinned = false;
  const target = to && shownUsers(chat).find(el => el.dataset.entry === to);
  if (target && top !== null) scroll.scrollTop += target.getBoundingClientRect().top - top;
  else if (target) showMessage(target);
  else { pinned = true; scroll.scrollTop = scroll.scrollHeight; }
  showToBottom();
}
function endVersion(chat) {
  if (!chat.other) return;
  chat.el.append(...chat.other.el.querySelectorAll(':scope > [data-live]')); // what was said while you looked
  chat.other.el.remove();
  chat.other = null;
}
function showMessage(el) {
  scroll.scrollTo({ top: scroll.scrollTop + el.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 24, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
// One of your messages, wherever it is; from: the message pressed, which it takes the place of.
function goToMessage(chat, id, from) {
  stopEdit(chat);
  const shown = shownUsers(chat).find(el => el.dataset.entry === id);
  if (shown) { pinned = false; showMessage(shown); return controls(); }
  return viewBranch(chat, branchEnd(chat, id), { from, to: id });
}

// Editing: the message goes into the box, and sending it makes another version. What was in the box comes back after.
async function startEdit(chat, id, draft) {
  if (!shownUsers(chat).some(el => el.dataset.entry === id)) await viewBranch(chat, branchEnd(chat, id), { to: id });
  const article = shownUsers(chat).find(el => el.dataset.entry === id);
  if (!article || chat !== active || prompt.disabled) return false;
  if (!chat.edit) chat.kept = { text: prompt.value, attachments, replies };
  Object.assign(chat, { edit: id, sum: !!draft?.summarize });
  prompt.value = draft?.text ?? messageText.get(article) ?? '';
  attachments = draft?.attachments ?? [...article.querySelectorAll('.message-images img')].map(img => {
    const [, mimeType, data] = /^data:([^;]+);base64,(.*)$/s.exec(img.src) ?? [];
    return { kind: 'image', name: 'Image', mimeType, data };
  }).filter(image => image.data);
  replies = []; renderReplies(); renderAttachments(); hideMenu();
  drawBranches(chat);
  prompt.focus({ preventScroll: true });
  prompt.setSelectionRange(prompt.value.length, prompt.value.length);
  article.scrollIntoView({ block: 'nearest' });
  return true;
}
// restore: false when the box has moved on (the message was sent).
function stopEdit(chat) {
  if (!chat.edit) return;
  const { kept } = chat;
  Object.assign(chat, { edit: null, sum: false, kept: null });
  for (const el of chat.el.querySelectorAll('.edit-from')) el.classList.remove('edit-from');
  putBack(chat, kept);
}
function putBack(chat, kept) {
  if (!kept) return;
  if (chat !== active) return void Object.assign(chat, { draft: kept.text, attachments: kept.attachments, replies: kept.replies });
  prompt.value = kept.text;
  ({ attachments, replies } = kept);
  renderAttachments(); renderReplies(); saveDraftNow();
}
// × or Esc: no edit; or back to where Pi is.
function leaveBranch(chat = active) {
  if (!chat || chat.sending || !(chat.edit || chat.view)) return false;
  if (chat.edit) { stopEdit(chat); drawBranches(chat); } else { chat.sum = false; viewBranch(chat, null); }
  return true;
}
// Where what you send goes, when that isn't where Pi is.
function branchToSend(chat) {
  const node = branchNode(chat, chat.edit ?? chat.view);
  return node && { id: chat.edit ? node.id : node.tip, node: node.id, summarize: !!chat.sum && branchLeft(chat).length > 0 };
}
// What Pi leaves behind by going there.
function branchLeft(chat) {
  const stays = new Set(branchPath(chat, chat.edit ? branchNode(chat, chat.edit)?.parent : chat.view).map(n => n.id));
  return branchPath(chat, chat.tree.here).filter(n => !stays.has(n.id));
}

// Pi went to another branch (event: your messages on its path before and now), so its part of the chat changes: what
// is no longer on it goes, and what is on it comes. Anything Pi says until that is there waits.
async function branchMoved(chat, { was, path, tip }) {
  if (chat.opening) return;
  const nodes = ids => ids.map(id => branchNode(chat, id) ?? { id, text: '' });
  const users = piUsers(chat);
  if (users.some(el => !el.dataset.entry)) tagUsers(users, nodes(was));
  let part = was.findIndex((id, i) => id !== path[i]);
  if (part < 0) part = was.length;
  const mine = chat.sending || chat.view === path.at(-1);
  endVersion(chat);
  if (mine) chat.view = null;
  if (was[part]) {
    let at = piUsers(chat).find(el => el.dataset.entry === was[part]);
    if (!at) { part = 0; at = chat.el.firstElementChild; }
    while (at?.previousElementSibling?.matches('.fork-links, .branch-summary')) at = at.previousElementSibling;
    while (at) { const next = at.nextElementSibling; if (!at.matches('.notice')) at.remove(); at = next; }
  }
  dropWaiting(chat);
  Object.assign(chat, { work: null, partial: null, preview: null, todos: null, todoBox: null, forkSignature: null });
  if (chat.edit && mine) for (const el of chat.el.querySelectorAll('.edit-from')) el.classList.remove('edit-from');
  if (path[part]) {
    chat.hold = [];
    try {
      const messages = await api(chat.device).branchMessages(chat.id, tip, path[part]);
      if (chats.has(chat.id)) replayMessages(chat, messages);
    } catch (err) { error(cleanError(err), chat); }
    const held = chat.hold ?? [];
    chat.hold = null;
    for (const event of held) onEvent(event);
  }
  if (chat === active && !chat.view) { pinned = true; scroll.scrollTop = scroll.scrollHeight; }
  loadBranches(chat);
}

// The strip in the message box, only when sending would leave the branch Pi is on: the files that stay as Pi changed
// them, whether to take a summary along, and the way out. Called with every change of the chat in front (see controls).
let stripShown = '';
function renderBranches(away) {
  const chat = active, strip = document.getElementById('branch-strip');
  branchPane?.draw();
  const on = !!chat && !!chat.tree && !away && !chat.opening && !chat.sending && !!(chat.edit || chat.view) && !view;
  const left = on ? branchLeft(chat) : [], files = [...new Set(left.flatMap(n => n.files))];
  const now = on ? JSON.stringify([chat.id, !!chat.edit, !!chat.sum, left.length > 0, files]) : '';
  document.getElementById('branches-toggle').hidden = !hasBranches(chat) || !!view;
  if (now === stripShown) return;
  stripShown = now;
  strip.hidden = !on;
  if (!on) return;
  strip.querySelector('.strip-mark').innerHTML = branchIcon(chat.edit ? 'edit' : 'tree');
  const text = strip.querySelector('.strip-files'), sum = strip.querySelector('.strip-summary'), leave = strip.querySelector('.strip-leave');
  text.textContent = files.length ? files.length + (files.length === 1 ? ' file stays' : ' files stay') + ' changed' : '';
  text.title = files.join('\n');
  sum.hidden = !left.length;
  sum.setAttribute('aria-pressed', String(!!chat.sum));
  leave.innerHTML = branchIcon(chat.edit ? 'close' : 'back');
  leave.title = chat.edit ? 'Cancel (Esc)' : 'Back to where Pi is (Esc)';
  leave.setAttribute('aria-label', leave.title);
}

// The overview, beside the chat or over the whole screen on a phone: your messages only. The branch Pi is on is a straight
// line and the others hang off it; a ring marks where Pi is. Long stretches fold, and a branch can have a name (Pi's label).
let branchPane = null;
function openBranches() { (branchPane ??= makeBranchPane()).toggle(); }
function makeBranchPane() {
  const $ = id => document.getElementById(id), el = document.createElement('aside');
  el.className = 'file-viewer branches-pane'; el.id = 'branches-pane'; el.hidden = true;
  el.setAttribute('aria-label', 'Branches');
  el.innerHTML = '<div class="file-viewer-bar"><button type="button" class="file-action branches-close" title="Close" aria-label="Close">' + branchIcon('close') + '</button><strong class="file-name">Branches</strong></div><ol class="branch-list"></ol>';
  document.body.append(el);
  const side = sidePane(el, { key: 'branchesWidth', label: 'Branches width', usual: 340 }), list = el.lastElementChild, controls = $('window-controls'), toggle = $('branches-toggle');
  let open = false, shown = '', naming = null;
  function fit() {
    const show = open && fileViewer.el.hidden && !view && hasBranches(active);
    if (show === !el.hidden) return;
    el.hidden = !show;
    window.browserPane?.fit(); // gives way to this one, or comes back
    side.show(show);
    if (show) el.firstElementChild.append(controls); // the window's own buttons stay in its corner
    else if (el.contains(controls)) document.querySelector('.main .bar').append(controls);
    if (show && document.body.classList.contains('file-full')) { closeKeyboard(); el.querySelector('.branches-close').focus({ focusVisible: false }); }
  }
  const setOpen = value => { if (open === value) return false; open = value; naming = null; toggle.setAttribute('aria-pressed', String(open)); draw(); return true; };
  function draw() {
    fit();
    if (el.hidden) { shown = ''; return; }
    const chat = active, away = !!heldElsewhere(chat), rows = branchRows(chat), now = JSON.stringify([chat.id, away, naming, rows]);
    if (now === shown) return;
    if (naming && el.contains(document.activeElement) && shown && JSON.parse(shown)[2] === naming) return; // not under your typing
    const top = shown && JSON.parse(shown)[0] === chat.id ? list.scrollTop : null;
    shown = now;
    list.replaceChildren(...rows.map(row => drawRow(chat, row, away)));
    if (top === null) (list.querySelector('.viewed') ?? list.lastElementChild)?.scrollIntoView({ block: 'center' }); else list.scrollTop = top;
    list.querySelector('input')?.focus();
  }
  function drawRow(chat, row, away) {
    const li = document.createElement('li'), H = touchScreen.matches ? 44 : 32, mid = H / 2, X = d => d * 18 + 9, x = X(row.depth), dim = [], lit = [];
    const line = (path, on) => (on ? lit : dim).push(path);
    row.through.forEach((on, i) => { if (on !== null) line('M' + X(i) + ' 0V' + H, on); });
    if (row.up === 'side') line('M' + X(row.depth - 1) + ' 0V' + (mid - 6) + 'q0 6 6 6H' + (x - 5), row.on);
    if (row.fold) line('M' + x + ' 0V' + (mid - 9) + [-4, 0, 4].map(y => 'M' + (x - 0.9) + ' ' + (mid + y) + 'h1.8').join('') + 'M' + x + ' ' + (mid + 9) + 'V' + H, row.on);
    else {
      if (row.up === 'line') line('M' + x + ' 0V' + (mid - 5), row.on);
      if (row.down !== null) line('M' + x + ' ' + (mid + 5) + 'V' + H, row.down);
    }
    if (row.fork) line('M' + (x - 5) + ' ' + mid + 'h9', false);
    const dot = row.fold || row.fork ? '' : '<circle class="' + (row.here ? 'here' : row.on ? 'on' : '') + '" cx="' + x + '" cy="' + mid + '" r="' + (row.here ? 5.5 : 4) + '"/>' + (row.here ? '<circle class="on" cx="' + x + '" cy="' + mid + '" r="2.5"/>' : '');
    li.className = [row.on && 'on', row.viewed && 'viewed', row.fold && 'fold', row.name && 'named'].filter(Boolean).join(' ');
    li.innerHTML = '<svg class="branch-lines" width="' + (x + 11) + '" height="' + H + '" aria-hidden="true"><path d="' + (dim.join('') || 'M0 0') + '"/><path class="on" d="' + (lit.join('') || 'M0 0') + '"/>' + dot + '</svg>';
    if (naming === row.id) {
      const input = document.createElement('input');
      input.maxLength = 80; input.placeholder = 'Name'; input.setAttribute('aria-label', 'Branch name'); input.value = row.name ?? '';
      let over = false;
      const done = async save => {
        if (over) return;
        over = true; naming = null; shown = '';
        const name = input.value.trim();
        if (save && name !== (row.name ?? '')) {
          const node = branchNode(chat, row.id);
          if (node) node.label = name || undefined;
          api(chat.device).nameBranch(chat.id, node?.named ?? row.id, name).catch(err => { error(cleanError(err), chat); loadBranches(chat); });
        }
        draw();
      };
      input.onkeydown = event => {
        if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); done(true); }
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); done(false); }
      };
      input.onblur = () => done(true);
      li.append(input);
      return li;
    }
    const button = document.createElement('button'), text = document.createElement('span'), when = document.createElement('span');
    button.type = 'button'; button.className = 'branch-row'; button.title = row.fork ? 'Open this fork' : row.fold ? 'Show them' : row.full;
    if (row.fork) button.innerHTML = icons.fork; else if (row.name) button.innerHTML = branchIcon('name');
    text.className = 'branch-text'; text.textContent = row.text;
    when.className = 'branch-when'; when.textContent = row.when;
    if (row.here) button.setAttribute('aria-current', 'true');
    button.append(text, when);
    button.onclick = () => {
      if (row.fold) { (chat.unfolded ??= new Set()).add(row.id); return draw(); }
      if (document.body.classList.contains('file-full')) setOpen(false);
      if (row.fork) goToChat(row.fork); else goToMessage(chat, row.id);
    };
    li.append(button);
    if (!row.fork && !row.fold && !away && chat.tree.moves && (!touchScreen.matches || row.start)) {
      const name = document.createElement('button');
      name.type = 'button'; name.className = 'branch-name'; name.title = 'Name this branch'; name.setAttribute('aria-label', name.title);
      name.innerHTML = branchIcon('name');
      name.onclick = () => { naming = row.id; draw(); };
      li.append(name);
    }
    return li;
  }
  el.querySelector('.branches-close').onclick = () => setOpen(false);
  addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || el.hidden || document.querySelector('dialog[open]') || !(document.body.classList.contains('file-full') || el.contains(document.activeElement)) || naming) return;
    event.preventDefault(); event.stopPropagation();
    setOpen(false);
  }, true);
  new MutationObserver(draw).observe(fileViewer.el, { attributeFilter: ['hidden'] });
  touchScreen.addEventListener('change', () => { shown = ''; draw(); });
  return { el, draw, toggle: () => setOpen(!open || el.hidden) || draw(), close: () => !el.hidden && setOpen(false) };
}
// The overview's rows. on: part of the branch you look at; through: the lines of branches further out that pass by.
function branchRows(chat) {
  const { nodes, here } = chat.tree, pi = new Set(branchPath(chat, here).map(n => n.id)), seen = new Set(shownPath(chat).map(n => n.id)), viewed = chat.view ?? here, rows = [];
  const kids = new Map();
  for (const node of nodes) kids.set(node.parent, [...kids.get(node.parent) ?? [], node]);
  const latest = new Map(); // when each branch was last worked in
  nodes.forEach((node, i) => latest.set(node.id, i));
  for (const node of [...nodes].reverse()) latest.set(node.parent, Math.max(latest.get(node.parent) ?? 0, latest.get(node.id)));
  const forks = forksOf(chat).filter(f => f.after !== undefined), forksAt = id => forks.filter(f => f.after === id);
  // Pi's branch, or else the latest, goes straight on: it comes last.
  const next = id => { const all = kids.get(id) ?? [], main = all.find(n => pi.has(n.id)) ?? [...all].sort((a, b) => latest.get(a.id) - latest.get(b.id)).at(-1); return main ? [...all.filter(n => n !== main), main] : []; };
  const plain = text => text.replace(/^(?:>.*\n+)+(?=\S)/, '').replace(/\s+/g, ' ').trim().slice(0, 160) || 'Image';
  const add = row => rows.push({ fold: false, here: false, viewed: false, name: null, fork: null, start: false, when: '', full: '', down: null, ...row });
  const addForks = (list, depth, through) => { for (const f of list) add({ id: f.path, fork: f.path, text: f.branch || sessionName(f), when: ago(f.modified), depth, up: depth ? 'side' : 'top', on: false, through }); };
  const walk = (node, depth, up, through) => {
    while (node) {
      const run = [];
      for (let n = node; n && up === 'line' && !n.label && n.id !== here && n.id !== viewed && !forksAt(n.id).length; n = next(n.id)[0]) { if (next(n.id).length !== 1) break; run.push(n); }
      if (run.length > 2 && !chat.unfolded?.has(node.id)) {
        add({ id: node.id, fold: true, text: run.length + ' messages', depth, up, on: seen.has(node.id), through });
        node = next(run.at(-1).id)[0];
        continue;
      }
      const after = next(node.id), main = after.at(-1), mine = forksAt(node.id), { id } = node;
      add({ id, text: node.label || plain(node.text), full: node.text, name: node.label ?? null, here: id === here, viewed: id === viewed, start: up !== 'line' || (kids.get(node.parent)?.length ?? 0) > 1,
        when: after.length ? '' : ago(node.at), depth, up, on: seen.has(id), through, down: after.length || mine.length ? after.some(n => seen.has(n.id)) : null });
      // The line down to the next message passes the branches that hang off this one.
      after.slice(0, -1).forEach((n, i) => walk(n, depth + 1, 'side', [...through, after.slice(i + 1).some(x => seen.has(x.id))]));
      mine.forEach((f, i) => addForks([f], depth + 1, [...through, main ? seen.has(main.id) : i < mine.length - 1 ? false : null]));
      node = main; up = 'line';
    }
  };
  addForks(forksAt(null), 0, []);
  next(null).forEach(node => walk(node, 0, 'top', []));
  return rows;
}

document.getElementById('branches-toggle').onclick = () => openBranches();
document.querySelector('#branch-strip .strip-leave').onclick = () => { leaveBranch(); focusPrompt(); };
document.querySelector('#branch-strip .strip-summary').onclick = () => { active.sum = !active.sum; controls(); };
