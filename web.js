// Texture in a browser or the Android app: stands in for the desktop app's preload (window.pi), talking to a Texture
// server over a WebSocket. Pi runs on the server; this page only shows it. What the desktop does with native windows
// (picking a folder, attaching files, opening files) is done here with the page's own dialogs.
(() => {
  const store = localStorage;
  // Served by the server itself, the page connects back to where it came from; the Android app asks where to go.
  const bundled = !/^https?:$/.test(location.protocol) || location.hostname === 'localhost' && !!window.Capacitor;
  const sameOrigin = !bundled;
  const clientId = crypto.randomUUID();
  let server = sameOrigin ? location.origin : store.getItem('textureServer') || '';
  let key = store.getItem('textureKey') || '';
  let socket, seq = 0, welcomed = false, listener, nextId = 1, retry = 0, retryTimer, everConnected = false;
  const pending = new Map(), waiting = [];

  // A pairing link, https://server/#key=..., carries the key: keep it and take it out of the address bar.
  // The desktop app's server window also says which folder and chat to open (after a handoff).
  const hashParams = new URLSearchParams(location.hash.slice(1));
  const fromHash = hashParams.get('key');
  let initialSession = hashParams.get('open');
  if (fromHash && /^[\w-]{24,}$/.test(fromHash)) { key = fromHash; store.setItem('textureKey', key); }
  if (hashParams.get('folder')) store.setItem('textureFolder:' + server, hashParams.get('folder'));
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);

  const wsURL = base => base.replace(/^http/, 'ws').replace(/\/+$/, '') + '/ws';
  function connect() {
    clearTimeout(retryTimer);
    if (!server || !key) return showConnect();
    let ws;
    try { ws = new WebSocket(wsURL(server)); } catch (err) { return showConnect(err.message); }
    socket = ws;
    let denied = false;
    ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', key, clientId: sessionStorage.getItem('textureClient:' + server) ?? clientId, since: everConnected ? seq : undefined, workspace: store.getItem('textureFolder:' + server) || undefined }));
    ws.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.type === 'denied') { denied = true; return; }
      if (message.type === 'welcome') {
        welcomed = true; retry = 0;
        sessionStorage.setItem('textureClient:' + server, message.clientId); // this tab only: a reload keeps its chats
        setBanner(null);
        hideConnect();
        const wasConnected = everConnected;
        everConnected = true;
        if (message.resumed) for (const event of message.events) deliver(event);
        // Too much missed to catch up: rejoin what still runs. A server that restarted starts the folder over instead.
        else { seq = message.seq; if (wasConnected && message.known) deliver({ type: 'texture_resync' }); }
        for (const send of waiting.splice(0)) send();
        return;
      }
      if (message.type === 'event') return deliver(message.record);
      if (message.type === 'result') {
        const call = pending.get(message.id);
        if (!call) return;
        pending.delete(message.id);
        message.error != null ? call.reject(Error(message.error)) : call.resolve(message.result);
      }
    };
    ws.onclose = event => {
      if (socket !== ws) return;
      welcomed = false;
      for (const call of pending.values()) call.reject(Error('Lost the connection to the server'));
      pending.clear();
      if (denied || event.code === 4003) { store.removeItem('textureKey'); key = ''; return showConnect('The server refused that access key.'); }
      if (event.code === 4004) return setBanner('Texture is open in another window. Reload to use it here.');
      if (!everConnected) return showConnect('Could not reach the server at ' + server + '.');
      setBanner('Reconnecting to the server…');
      retryTimer = setTimeout(connect, Math.min(15_000, 500 * 2 ** retry++));
    };
  }
  function deliver(record) {
    if (record.seq) seq = Math.max(seq, record.seq);
    if (record.type === 'texture_workspace') store.setItem('textureFolder:' + server, record.cwd);
    listener?.(record);
  }
  // Coming back to the app (the phone woke up): reconnect at once rather than when the retry timer says.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && everConnected && (!socket || socket.readyState > 1)) { retry = 0; connect(); }
  });
  addEventListener('online', () => { if (everConnected && (!socket || socket.readyState > 1)) { retry = 0; connect(); } });

  function call(method, ...args) {
    return new Promise((resolve, reject) => {
      const send = () => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, args }));
      };
      if (welcomed && socket?.readyState === 1) send();
      else waiting.push(send);
    });
  }

  // A thin bar at the top while the connection is down.
  let banner;
  function setBanner(text) {
    banner ??= Object.assign(document.createElement('div'), { id: 'connection-banner', role: 'status' });
    if (!banner.isConnected) document.body.append(banner);
    banner.textContent = text ?? '';
    banner.hidden = !text;
  }

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }
  function modal(className, ...children) {
    const dialog = el('dialog', { className });
    dialog.append(...children);
    document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove());
    return dialog;
  }

  // Where to connect and with which key; shown until the server accepts.
  let connectDialog;
  function showConnect(problem) {
    if (!document.body) return addEventListener('DOMContentLoaded', () => showConnect(problem), { once: true });
    connectDialog?.remove();
    const address = el('input', { type: 'url', placeholder: 'https://texture.example.com', value: server, autocomplete: 'url', required: true });
    const secret = el('input', { type: 'password', placeholder: 'Access key', value: key, autocomplete: 'current-password', required: true });
    const note = el('p', { className: 'connect-note', textContent: problem || 'The server shows its access key when it starts. You can also paste its pairing link here.' });
    if (problem) note.classList.add('error');
    const form = el('form', { method: 'dialog' },
      el('h2', { textContent: 'Connect to your Texture server' }), note,
      ...(sameOrigin ? [] : [el('label', {}, 'Server address', address)]),
      el('label', {}, 'Access key', secret),
      el('div', { className: 'actions' }, el('button', { type: 'submit', className: 'primary', textContent: 'Connect' })));
    // A pasted pairing link fills both fields.
    const takeLink = input => input.addEventListener('input', () => {
      const match = /^(https?:\/\/[^#\s]+?)\/?#key=([\w-]{24,})$/.exec(input.value.trim());
      if (match) { address.value = match[1]; secret.value = match[2]; }
    });
    takeLink(address); takeLink(secret);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!sameOrigin) {
        let url;
        try { url = new URL(address.value.trim()); } catch { return note.textContent = 'That is not a web address.'; }
        // Over plain HTTP the key travels unencrypted: fine at home, not across the internet.
        const home = /^(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|\[?::1\]?$|[\w-]+\.local$)/.test(url.hostname);
        if (url.protocol === 'http:' && !home && !confirm(url.host + ' does not use HTTPS, so your access key would be sent unencrypted. Connect anyway?')) return;
        server = url.origin;
        store.setItem('textureServer', server);
      }
      key = secret.value.trim();
      store.setItem('textureKey', key);
      note.textContent = 'Connecting…'; note.classList.remove('error');
      connect();
    });
    connectDialog = modal('connect-dialog', form);
    connectDialog.addEventListener('cancel', event => event.preventDefault());
    connectDialog.showModal();
    (sameOrigin || server ? secret : address).focus();
  }
  function hideConnect() { connectDialog?.close(); connectDialog = null; }

  // Open folder: browse the server's folders, or make a new one.
  async function pickFolder() {
    const info = await call('info');
    let current = info.workspace || info.projects;
    const list = el('ul', { className: 'folder-list' });
    const where = el('p', { className: 'folder-path' });
    const problem = el('p', { className: 'connect-note error', hidden: true });
    const go = async path => {
      try {
        const listing = await call('listDirs', path);
        current = listing.path;
        where.textContent = current;
        const rows = [];
        if (listing.parent) rows.push(el('li', {}, el('button', { type: 'button', textContent: '↑ ..', onclick: () => go(listing.parent) })));
        for (const name of listing.dirs) rows.push(el('li', {}, el('button', { type: 'button', textContent: name, onclick: () => go(listing.path.replace(/\/$/, '') + '/' + name) })));
        if (!listing.dirs.length) rows.push(el('li', { className: 'folder-empty', textContent: 'No folders here' }));
        list.replaceChildren(...rows);
        problem.hidden = true;
      } catch (err) { problem.textContent = err.message; problem.hidden = false; }
    };
    const shortcuts = el('div', { className: 'folder-shortcuts' },
      el('button', { type: 'button', textContent: 'Projects', onclick: () => go(info.projects) }),
      el('button', { type: 'button', textContent: 'Home', onclick: () => go(info.home) }),
      el('button', { type: 'button', textContent: 'New folder', onclick: async () => {
        const name = prompt('Name of the new folder in ' + current);
        if (!name) return;
        try { await go(await call('makeDir', current, name)); } catch (err) { problem.textContent = err.message; problem.hidden = false; }
      } }));
    const dialog = modal('folder-dialog',
      el('h2', { textContent: 'Open a folder on the server' }), shortcuts, where, list, problem,
      el('div', { className: 'actions' },
        el('button', { type: 'button', textContent: 'Cancel', onclick: () => dialog.close() }),
        el('button', { type: 'button', className: 'primary', textContent: 'Open this folder', onclick: async () => {
          try { await call('setFolder', current); dialog.close(); } catch (err) { problem.textContent = err.message; problem.hidden = false; }
        } })));
    dialog.showModal();
    await go(current);
  }

  // Attach: images go into the prompt; other files are uploaded and given to Pi as a path on the server.
  const imageTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
  const base64 = file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  function pickFiles() {
    return new Promise(resolve => {
      const input = el('input', { type: 'file', multiple: true });
      input.addEventListener('change', async () => {
        const out = [];
        for (const file of input.files) {
          if (file.size > 25 * 1024 * 1024) { alert(file.name + ' is over 25 MB.'); continue; }
          const data = await base64(file);
          if (imageTypes.includes(file.type) && file.size <= 10 * 1024 * 1024) out.push({ kind: 'image', name: file.name, mimeType: file.type, data });
          else out.push(await call('upload', file.name, data));
        }
        resolve(out);
      });
      input.addEventListener('cancel', () => resolve([]));
      input.click();
    });
  }

  // A file link in the chat: the file is on the server, so it is shown here.
  async function openPath(target) {
    const file = await call('readFile', target);
    let body;
    if (file.text != null) body = el('pre', { className: 'file-text', textContent: file.text });
    else if (file.image) body = el('img', { className: 'file-image', src: 'data:' + file.image + ';base64,' + file.data, alt: file.path });
    else if (file.dirs) body = el('pre', { className: 'file-text', textContent: file.dirs.join('\n') || '(empty folder)' });
    else body = el('p', { textContent: file.tooBig ? 'This file is too big to show here (' + Math.round(file.size / 1024 / 1024) + ' MB).' : 'This file is not text, so it is not shown here.' });
    const dialog = modal('file-dialog', el('h2', { textContent: file.path }), body,
      el('div', { className: 'actions' }, el('button', { type: 'button', textContent: 'Close', onclick: () => dialog.close() })));
    dialog.showModal();
    return { action: 'shown', path: file.path };
  }

  const artifactURL = name => server.replace(/\/+$/, '') + '/artifact/' + encodeURIComponent(name);
  const passthrough = ['openChat', 'adoptChat', 'closeChat', 'prompt', 'abort', 'files', 'resolvePaths', 'sessions', 'rpc', 'artifact',
    'packages', 'togglePackageResource', 'installPackage', 'removePackage', 'searchPackages', 'usage', 'openSessionFile', 'readTranscript',
    'reply', 'running', 'attachChat'];
  window.pi = {
    ...Object.fromEntries(passthrough.map(name => [name, (...args) => call(name, ...args)])),
    remote: true,
    takeInitialSession: () => { const path = initialSession; initialSession = null; return path; },
    pageURL: artifactURL,
    folder: pickFolder,
    pickFiles,
    openPath,
    openExternal: async url => {
      if (!/^(?:https?:\/\/|mailto:)/i.test(url)) throw Error('Unsupported link');
      window.open(url, '_blank', 'noopener,noreferrer');
      return { action: 'external', url };
    },
    openArtifact: async name => { window.open(artifactURL(name), '_blank', 'noopener,noreferrer'); },
    copyText: text => navigator.clipboard.writeText(text),
    showPackagePath: async path => { throw Error('That folder is on the server: ' + path); },
    onEvent: callback => { listener = callback; },
    disconnect: () => { store.removeItem('textureKey'); store.removeItem('textureServer'); location.reload(); },
  };
  connect();
})();
