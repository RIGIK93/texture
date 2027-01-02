// Queued messages: what you send while Pi works waits above the message box and goes out in order as Pi finishes.
// The backend holds the queue (queue.cjs) and tells every client about it (texture_queue); this shows it.
// chat.queue: { held, items: [{ id, text, images, going, branch }], summing }. held: it waits for you, after Stop or a failed reply.
const queueIconNames = {
  branch: 'list-tree', waiting: 'clock', held: 'pause', image: 'image',
  steer: 'corner-down-right', send: 'arrow-up', edit: 'pencil', remove: 'x',
};
const queueIcon = name => textureIconHTML(queueIconNames[name] ?? name);
// Commands that change the session Pi is working in.
const notWhileWorking = new Set(['compact', 'clone']);

// A server with an older Texture can't queue: it says so here, before anything is sent, so your text stays.
async function canQueue(chat) {
  const here = chat.device === 'local';
  if (here && !pi.remote) return; // the desktop app itself; the Android app can be newer than the server it is on
  try { await api(chat.device).queue(chat.id, 'take', ''); } catch (err) {
    throw /Unknown request/.test(err.message) ? Error('Update Texture on ' + (here ? 'your server' : deviceOf(chat.device).name) + ' to queue messages while Pi works.') : err;
  }
}

let queueShown = '';
// Called with every change of the chat in front (see controls). readOnly: another device has the project.
function renderQueue(readOnly) {
  const list = document.getElementById('queue'), chat = active;
  const { items = [], held = false } = (!chat?.opening && chat?.queue) || {};
  const shown = JSON.stringify([chat?.id, held, !!chat?.busy, !!readOnly, items]);
  if (shown === queueShown) return;
  queueShown = shown;
  list.hidden = !items.length;
  list.replaceChildren(...items.map(item => {
    const row = document.createElement('li');
    row.innerHTML = queueIcon(item.branch ? 'branch' : held && !item.going ? 'held' : 'waiting');
    row.firstChild.setAttribute('class', 'queue-mark');
    const text = document.createElement('span');
    text.className = 'queue-text';
    text.textContent = item.text.replace(/^(?:>.*\n+)+(?=\S)/, '').replace(/\s+/g, ' ').trim(); // without the reply it quotes
    text.title = (item.branch ? 'Goes to another branch\n\n' : '') + item.text;
    row.append(text);
    if (item.images) {
      const images = document.createElement('span');
      images.className = 'queue-images';
      images.innerHTML = queueIcon('image');
      images.append(item.images);
      images.title = item.images === 1 ? '1 image' : item.images + ' images';
      row.append(images);
    }
    if (item.going) {
      row.className = 'going';
      const state = document.createElement('span');
      state.className = 'queue-state';
      state.textContent = 'Sending…';
      state.title = item.branch ? '' : 'Pi reads it after its current step';
      row.append(state);
      return row;
    }
    const buttons = document.createElement('span');
    buttons.className = 'queue-buttons';
    const button = (name, label, title, run, words = '') => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'queue-' + name; b.title = title; b.disabled = !!readOnly;
      b.setAttribute('aria-label', label);
      b.innerHTML = queueIcon(name === 'send' && steering ? 'steer' : name);
      b.append(words);
      b.onclick = async () => {
        for (const other of buttons.children) other.disabled = true;
        try { await run(); } catch (err) { error(cleanError(err), chat); }
        queueShown = ''; // drawn again, whatever came of it
        controls();
      };
      buttons.append(b);
    };
    const steering = chat.busy && !item.branch; // a message for another branch can't join the work
    button('send', steering ? 'Steer' : 'Send', steering ? 'Send into the current work now' : chat.busy ? 'Stop Pi and send now' : 'Send now; the rest follow', () => api(chat.device).queue(chat.id, 'steer', item.id), steering ? 'Steer' : 'Send');
    button('edit', 'Edit', 'Edit', () => editQueued(chat, item.id));
    button('remove', 'Remove', 'Remove', () => api(chat.device).queue(chat.id, 'take', item.id));
    row.append(buttons);
    return row;
  }));
}

// Puts a queued message back in the message box, before anything already typed there.
async function editQueued(chat, id) {
  const item = await api(chat.device).queue(chat.id, 'take', id);
  if (!item) return; // it went out meanwhile
  const images = item.images.map(image => ({ kind: 'image', name: image.name ?? 'Image', mimeType: image.mimeType, data: image.data }));
  if (item.branch && chat === active && chat.tree) {
    const { id, node, summarize } = item.branch;
    if (id === node && await startEdit(chat, node, { text: item.message, attachments: images, summarize })) return;
    if (id !== node) { await viewBranch(chat, node); chat.sum = summarize; }
  }
  const joined = typed => item.message + (typed.trim() ? '\n\n' + typed : '');
  if (chat !== active) { // you moved to another chat in the meantime: it waits there
    chat.draft = joined(chat.draft);
    chat.attachments = [...images, ...chat.attachments];
    return;
  }
  prompt.value = joined(prompt.value);
  attachments = [...images, ...attachments];
  renderAttachments();
  saveDraftNow();
  prompt.focus();
  prompt.setSelectionRange(item.message.length, item.message.length);
}
