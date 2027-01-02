// Files Pi makes: a compact card under its answer for each document, spreadsheet, PDF, image or web page it created or
// changed, which opens beside the chat (documents in a sandboxed page, file-view.js) or in the image viewer. Links to
// such files in a reply open the same card. files.cjs reads the files, on this device or the one the chat runs on.
const fileKinds = {
  word: 'docx docm dotx doc odt rtf epub pages', sheet: 'xlsx xlsm xls ods csv tsv numbers', slides: 'pptx pptm ppsx potx ppt odp', pdf: 'pdf',
  web: 'html htm', image: 'png jpg jpeg gif webp svg bmp avif', media: 'mp4 webm mov mp3 wav m4a ogg',
};
const fileLook = Object.fromEntries(Object.entries(fileKinds).flatMap(([look, list]) => list.split(' ').map(ext => [ext, look])));
const fileIcons = {
  word: textureIconHTML('file-text'),
  sheet: textureIconHTML('table'),
  slides: textureIconHTML('presentation'),
  pdf: textureIconHTML('file-type'),
  web: textureIconHTML('globe'),
  image: textureIconHTML('image'),
  media: textureIconHTML('circle-play'),
  open: widgetIcons.open,
  folder: stepIcons.list,
  save: textureIconHTML('download'),
};
const showableExt = '(?:' + Object.keys(fileLook).join('|') + ')';
// Whether a link's target is a file with a card (a web address isn't).
const isShowable = target => new RegExp('\\.' + showableExt + '$', 'i').test(target) && !/^(?!file:)[a-z][a-z0-9+.-]+:/i.test(target);
const fileSize = n => n < 1024 ? n + ' B' : n < 1024 * 1024 ? Math.round(n / 1024) + ' KB' : (n / 1024 / 1024).toFixed(1) + ' MB';

// The calls for the device a file is on ('local': this one; for the web and phone, the server).
const elsewhere = device => !!device && device !== 'local';
const fileCall = (device, method, ...args) => elsewhere(device) ? pi.deviceCall(device, method, args) : pi[method](...args);
// { target: what fileInfo knows of it }, with mtime in this device's time. None when the device can't say.
async function askFiles(device, targets) {
  if (!targets.length) return { files: {}, ahead: 0 };
  const { now, files } = await fileCall(device, 'fileInfo', targets).catch(() => ({ now: Date.now(), files: {} }));
  return { files, ahead: now - Date.now() };
}
const chatWith = node => [...chats.values()].find(chat => chat.el.contains(node)) ?? active;

// Files named in a step: what Pi wrote or edited, and anything a command or another tool mentions. Which of those were
// really made is told by when they changed (showFileCards).
const quotedFile = new RegExp('(["\'`])([^"\'`\\n]{1,300}?\\.' + showableExt + ')\\1', 'gi');
const plainFile = new RegExp('[^\\s"\'`<>|;(),=\\[\\]{}*?]{1,300}?\\.' + showableExt + '(?![\\w.-]*\\w)', 'gi');
// A line that is a file's name, or ends in one after a colon, as ls and scripts print them: the name may have spaces.
const lineFile = new RegExp('(?:^|: )[ \\t]*([^\\s"\'`<>|:][^\\n"\'`<>|:]{0,300}?\\.' + showableExt + ')[ \\t]*$', 'gim');
function noteFiles(work, name, args, output) {
  if (['read', 'grep', 'find', 'ls', 'show_widget', 'visualize_read_me'].includes(name)) return;
  const found = work.files ??= new Map(); // target -> whether Pi's own write or edit made it
  // Names in a command and its output may be from a folder it went to.
  const into = name === 'bash' ? [...String(args?.command ?? '').matchAll(/\bcd\s+["']?([^\s"';&|]+)/g)].slice(0, 5).map(m => m[1].replace(/\/$/, '')) : [];
  const mention = text => {
    text = String(text).slice(0, 200_000);
    for (const target of [...[...text.matchAll(quotedFile)].map(m => m[2]), ...[...text.matchAll(plainFile)].map(m => m[0]), ...[...text.matchAll(lineFile)].map(m => m[1]).filter(name => name.includes(' '))]) {
      if (!isShowable(target)) continue;
      for (const path of [target, ...(/^[/~]/.test(target) ? [] : into.map(folder => folder + '/' + target))]) if (found.size < 200 && !found.has(path)) found.set(path, false);
    }
  };
  const written = (name === 'write' || name === 'edit') && typeof args?.path === 'string';
  if (written && isShowable(args.path)) return void found.set(args.path, true);
  for (const value of Object.values(args ?? {})) if (typeof value === 'string') mention(value); // a script it wrote may name what it makes
  if (!written) mention(output ?? '');
}
// The cards for a finished stretch of work, under the answer it led to. at: when it ended, for a chat being reopened.
async function showFileCards(chat, work, at) {
  if (!work.files?.size) return;
  const targets = [...work.files.keys()], since = work.started - 2000, until = at ? at + 5000 : Infinity;
  const { files, ahead } = await askFiles(chat.device, targets);
  const made = new Map();
  for (const target of targets) {
    const file = files[target], changed = file && (at ? file.mtime : file.mtime - ahead);
    // Outside the project there is nothing to show; on this computer it can still be opened.
    if (!file || made.has(file.path) || (file.outside && (pi.remote || elsewhere(chat.device)))) continue;
    if (work.files.get(target) || (changed >= since && changed <= until)) made.set(file.path, file);
  }
  if (!made.size || !work.el.isConnected) return;
  const cards = [...made.values()].map(file => fileCard(file, chat.device));
  const next = work.el.nextElementSibling;
  const box = fileBox(next?.matches('.message.assistant') ? next : work.el);
  if (chat === active) follow();
  const extra = cards.splice(6);
  box.append(...cards);
  if (!extra.length) return;
  const more = Object.assign(document.createElement('button'), { type: 'button', className: 'file-more', textContent: extra.length + ' more' });
  more.onclick = () => more.replaceWith(...extra);
  box.append(more);
}
// The cards under a message, made when it has none yet.
function fileBox(message) {
  if (message.nextElementSibling?.matches('.file-cards')) return message.nextElementSibling;
  const box = Object.assign(document.createElement('div'), { className: 'file-cards' });
  message.after(box);
  return box;
}

function fileCard(file, device) {
  const ext = file.name.split('.').pop().toLowerCase(), look = fileLook[ext] ?? 'word';
  const card = document.createElement('section');
  card.className = 'artifact file-card';
  card.dataset.path = file.path;
  card.innerHTML = '<div class="artifact-bar"><button type="button" class="file-main"><span class="file-icon">' + fileIcons[look] + '</span><span class="file-name"></span><span class="file-meta"></span></button>' +
    '<button type="button" class="file-action file-save"></button></div><p class="file-problem" role="status" hidden></p>';
  const main = card.querySelector('.file-main'), save = card.querySelector('.file-save'), problem = card.querySelector('.file-problem');
  card.querySelector('.file-name').textContent = main.title = file.name;
  card.querySelector('.file-meta').textContent = ext.toUpperCase() + ' · ' + fileSize(file.size);
  const say = text => { problem.textContent = text ?? ''; problem.hidden = !text; };
  const reveals = !pi.remote && !elsewhere(device); // the file is on this computer
  save.innerHTML = fileIcons[reveals ? 'folder' : 'save'];
  save.title = reveals ? 'Show in folder' : 'Download';
  save.setAttribute('aria-label', save.title);
  const keep = () => reveals ? pi.showFile(file.path) : pi.remote ? pi.downloadFile(device, file.path) : pi.saveDeviceFile(device, file.path);
  save.onclick = () => { say(); keep().catch(err => say(fileError(err))); };

  const shows = file.kind && !file.outside;
  let loading = false, themed = true; // themed: it has the app's colors, not its own
  card.open = async () => {
    if (loading) return;
    say();
    if (!shows) return (reveals ? pi.openPath(file.path) : keep()).catch(err => say(fileError(err)));
    loading = true;
    card.classList.add('loading');
    try {
      if (file.kind === 'image') { const { mime, data } = await fileCall(device, 'fileData', file.path); showImage('data:' + mime + ';base64,' + data); return; }
      const page = crypto.randomUUID() + '.html';
      if (file.kind === 'html') {
        const source = new TextDecoder().decode(Uint8Array.from(atob((await fileCall(device, 'fileData', file.path)).data), c => c.charCodeAt(0)));
        if (source.length > 2_500_000) throw Error('This file is too large to show here (' + fileSize(file.size) + ').');
        themed = plainPage(source);
        await pi.artifact(sanitizePage(themed ? source + '<style>' + fileTheme().css + ':where(:root){background:var(--paper);color:var(--text)}</style>' : source), page);
      } else if (elsewhere(device)) await pi.deviceFilePreview(device, file.path, viewerPage(file.kind, file.name), page);
      else await pi.filePreview(file.path, viewerPage(file.kind, file.name), page);
      const iframe = document.createElement('iframe');
      iframe.setAttribute('sandbox', 'allow-scripts');
      iframe.title = file.name;
      if (!card.isConnected || card.closest('[hidden]')) return; // you went elsewhere meanwhile
      const failed = err => { if (document.body.classList.contains('file-full')) fileViewer.close(); say(fileError(err)); };
      fileViewer.show({ card, name: file.name, iframe, themed, save, keep: () => { say(); keep().catch(failed); }, open: () => pi.openArtifact(page, file.name.slice(0, 200)).catch(failed) });
      iframe.src = pageURL(page);
    } catch (err) { say(fileError(err)); }
    finally { loading = false; card.classList.remove('loading'); }
  };
  card.retint = () => {
    const shown = fileViewer.showing(card);
    if (!shown || !themed) return;
    if (file.kind === 'html') card.open();
    else shown.contentWindow?.postMessage({ fileTheme: fileTheme() }, '*');
  };
  if (shows && file.kind !== 'image') main.setAttribute('aria-expanded', 'false');
  card.getContext = () => ({ type: 'file', path: file.path, device, kind: file.kind ?? null, name: file.name });
  main.onclick = () => {
    if (fileViewer.showing(card)) return fileViewer.close();
    if (typeof plugins !== 'undefined' && plugins.matchBuffers(card.getContext()).length) {
      return plugins.open(card.getContext());
    }
    return card.open();
  };
  return card;
}
// A pane beside the chat: its width, the edge you drag, and full screen where there is no room for both.
// key: where its width is kept. Only one is shown at a time.
// usual: its width until you drag it; half without one.
function sidePane(el, { key, label, usual }) {
  const least = 320, edge = document.createElement('div'); // px, for the chat and for the pane
  let width = Number(localStorage.getItem(key)) || 0; // 0: half
  edge.className = 'side-resize file-resize'; edge.tabIndex = 0; edge.title = 'Drag to resize · double-click to reset'; edge.hidden = true;
  for (const [name, value] of Object.entries({ role: 'separator', 'aria-orientation': 'vertical', 'aria-label': label, 'aria-controls': el.id, 'aria-valuemin': least })) edge.setAttribute(name, value);
  el.before(edge);
  function fit() {
    if (el.hidden) return;
    const room = innerWidth - $('sidebar').offsetWidth, most = room - least, full = narrow.matches || most < least;
    document.body.classList.toggle('file-full', full);
    edge.hidden = full;
    const now = Math.round(Math.min(most, Math.max(least, width || usual || room / 2)));
    el.style.setProperty('--file-width', now + 'px');
    edge.setAttribute('aria-valuenow', now); edge.setAttribute('aria-valuemax', Math.max(least, most));
  }
  function setWidth(value, save = true) {
    width = value && Math.max(least, Math.round(value));
    fit();
    if (save) width ? localStorage.setItem(key, String(width)) : localStorage.removeItem(key);
  }
  new ResizeObserver(fit).observe(document.body); new ResizeObserver(fit).observe($('sidebar'));
  edge.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault();
    edge.setPointerCapture(event.pointerId);
    document.body.classList.add('side-resizing');
    const right = el.getBoundingClientRect().right, move = e => setWidth(right - e.clientX, false);
    const up = e => {
      edge.removeEventListener('pointermove', move); edge.removeEventListener('pointerup', up); edge.removeEventListener('pointercancel', up);
      document.body.classList.remove('side-resizing');
      setWidth(el.offsetWidth);
    };
    edge.addEventListener('pointermove', move); edge.addEventListener('pointerup', up); edge.addEventListener('pointercancel', up);
  });
  edge.addEventListener('dblclick', () => setWidth(0));
  edge.addEventListener('keydown', event => {
    const step = { ArrowLeft: 16, ArrowRight: -16 }[event.key];
    if (!step) return;
    event.preventDefault();
    setWidth(el.offsetWidth + step);
  });
  return { show: shown => { if (shown) return fit(); edge.hidden = true; if (!document.querySelector('.file-viewer:not([hidden])')) document.body.classList.remove('file-full'); } };
}
// The open file: beside the chat where there is room for both (drag the edge between them), else over the whole window.
// It belongs to the chat it was opened in, and closes when you leave that.
const fileViewer = (() => {
  const el = document.createElement('aside');
  el.className = 'file-viewer'; el.id = 'file-viewer'; el.hidden = true;
  el.innerHTML = '<div class="file-viewer-bar"><button type="button" class="file-action file-viewer-close" title="Close" aria-label="Close">' + textureIconHTML('x') + '</button>' +
    '<strong class="file-name"></strong><button type="button" class="file-action file-window" title="Open in a window" aria-label="Open in a window">' + fileIcons.open + '</button>' +
    '<button type="button" class="file-action file-viewer-save"></button></div>';
  document.body.append(el);
  const side = sidePane(el, { key: 'fileWidth', label: 'File width' });
  const part = name => el.querySelector(name), main = document.querySelector('.main'), controls = $('window-controls');
  let card = null;
  const currentContext = () => card?.getContext?.() ?? null;
  function close() {
    if (el.hidden) return false;
    const from = card, inside = el.contains(document.activeElement);
    el.hidden = true; card = null;
    el.querySelector('iframe')?.remove();
    side.show(false);
    main.querySelector('.bar').append(controls);
    left.disconnect();
    from?.classList.remove('shown');
    from?.querySelector('.file-main').setAttribute('aria-expanded', 'false');
    if (inside && from?.checkVisibility()) from.querySelector('.file-main').focus();
    if (typeof plugins !== 'undefined') plugins.emit('file:close', { path: from?.dataset?.path ?? null });
    return true;
  }
  const left = new MutationObserver(() => { if (!card?.isConnected || card.closest('[hidden]')) close(); });
  // shown: { card, name, iframe, themed, save (its button on the card), keep, open }
  function show(shown) {
    if (card !== shown.card) close();
    ({ card } = shown);
    el.setAttribute('aria-label', shown.name);
    part('.file-name').textContent = part('.file-name').title = shown.name;
    const save = part('.file-viewer-save');
    save.innerHTML = shown.save.innerHTML; save.title = shown.save.title; save.setAttribute('aria-label', save.title); save.onclick = shown.keep;
    part('.file-window').onclick = shown.open;
    el.classList.toggle('themed', shown.themed);
    el.querySelector('iframe')?.remove();
    el.append(shown.iframe);
    card.classList.add('shown');
    card.querySelector('.file-main').setAttribute('aria-expanded', 'true');
    if (typeof plugins !== 'undefined') plugins.emit('file:open', currentContext());
    if (!el.hidden) return;
    el.hidden = false;
    part('.file-viewer-bar').append(controls); // the window's own buttons stay in its corner
    for (let node = card.parentElement; node && node !== document.body; node = node.parentElement) left.observe(node, { attributeFilter: ['hidden'], childList: true });
    side.show(true);
    if (document.body.classList.contains('file-full')) { closeKeyboard(); part('.file-viewer-close').focus({ focusVisible: false }); }
  }
  part('.file-viewer-close').onclick = close;
  addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || el.hidden || document.querySelector('dialog[open]') || !(document.body.classList.contains('file-full') || el.contains(document.activeElement))) return;
    event.preventDefault(); event.stopPropagation();
    close();
  }, true);
  const open = async item => {
    if (!item?.path) return null;
    const device = item.device ?? active?.device ?? 'local';
    const existing = [...document.querySelectorAll('.file-card')].find(c => c.dataset.path === item.path);
    if (existing?.open) { await existing.open(); return existing.getContext?.() ?? item; }
    const file = (await askFiles(device, [item.path])).files[item.path];
    if (!file || (file.outside && !elsewhere(device))) return pi.openPath(item.path);
    const box = active?.el?.querySelector('.file-cards') ?? null;
    const targetCard = fileCard(file, device);
    if (box) box.prepend(targetCard);
    await targetCard.open();
    return targetCard.getContext?.() ?? item;
  };
  return { el, show, close, showing: of => of === card ? el.querySelector('iframe') : null, getContext: currentContext, open };
})();
const openFileItem = item => fileViewer.open(item);
if (typeof plugins !== 'undefined') {
  plugins.registerBuffer({
    id: 'file-viewer',
    title: 'File viewer',
    description: 'Preview the current document or artifact beside the chat',
    keywords: ['preview', 'document', 'pdf', 'viewer', 'file'],
    source: 'texture',
    placement: 'side',
    selfMounted: true,
    accepts: ['file'],
    getContext: () => fileViewer.getContext(),
    onContext: item => { if (item?.type === 'file') fileViewer.open(item); },
    methods: {
      current_file: {
        description: 'Return metadata for the file currently shown in the preview pane',
        call: () => fileViewer.getContext(),
      },
      close: {
        description: 'Close the file preview pane',
        call: () => fileViewer.close(),
      },
    },
  });
}
const fileError = err => { const text = cleanError(err); return /^Unknown request/.test(text) ? 'That device runs an older Texture server: update it to see its files here.' : text; };

// Open files follow the theme as it changes.
new MutationObserver(() => { for (const card of document.querySelectorAll('.file-card')) card.retint?.(); }).observe(document.documentElement, { attributeFilter: ['data-theme'] });
// The theme as a file's page sees it, from the colors Texture is showing now.
function fileTheme() {
  const css = getComputedStyle(document.documentElement), v = name => css.getPropertyValue(name).trim();
  const mode = /light/.test(css.colorScheme) ? 'light' : 'dark';
  return { mode, css: ':root{color-scheme:' + mode + ';--paper:' + v('--bg') + ';--side:' + v('--side') + ';--panel:' + v('--panel') + ';--line:' + v('--line') + ';--strong:' + v('--focus-line') + ';--text:' + v('--text') + ';--muted:' + v('--muted') + ';--accent:' + v('--accent') + '}::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:var(--side)}' };
}
// Whether a web page leaves its colors to the browser. One that sets or draws any is shown as it was made.
const plainPage = source => !/background|colou?r\s*[:=]|bgcolor|<(?:canvas|svg)\b/i.test(source);

// The page a document is shown in: files.cjs puts the viewer and the file where the markers are, and sanitizePage adds
// the policy that keeps it offline.
function viewerPage(kind, name) {
  const page = new DOMParser().parseFromString('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title></title><style></style><style id="theme"></style></head><body><main id="view"></main></body></html>', 'text/html');
  page.title = name;
  page.querySelector('style').textContent = viewerStyle;
  const theme = fileTheme();
  page.documentElement.dataset.mode = theme.mode;
  page.getElementById('theme').textContent = theme.css;
  page.body.dataset.kind = kind;
  for (const lib of [...(kind === 'pdf' ? ['pdfjs'] : []), 'file-view']) { const script = page.createElement('script'); script.dataset.textureLib = lib; page.head.append(script); }
  const file = page.createElement('script'); file.dataset.textureFile = ''; page.body.append(file);
  return sanitizePage('<!doctype html>' + page.documentElement.outerHTML);
}
const viewerStyle = `*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--text);font:14px/1.5 system-ui,sans-serif}
.say,.note{margin:0;padding:22px 16px;text-align:center;color:var(--muted)}.note{padding:12px 16px;font-size:12px}
.word{max-width:800px;margin:0 auto;padding:28px clamp(16px,6vw,56px);font:11pt/1.5 Calibri,Carlito,'Segoe UI',system-ui,sans-serif;overflow-wrap:break-word}
.word p{margin:0 0 .6em;min-height:1em}.word :is(h1,h2,h3,h4,h5,h6){margin:1em 0 .4em;line-height:1.25}.word h1{font-size:20pt}.word h2{font-size:16pt}.word h3{font-size:13pt}.word :is(h4,h5,h6){font-size:11pt}
.word>:first-child{margin-top:0}.word .item{margin-bottom:.25em}.word .label{display:inline-block;min-width:1.6em;margin-left:-1.6em}
.word img{max-width:100%;height:auto;vertical-align:middle}.word .link{color:var(--accent);text-decoration:underline}.word .box{display:block;margin:.5em 0;padding:8px 10px;border:1px solid var(--line)}
.word .page-break{display:block;margin:1.4em 0;border-top:1px dashed var(--line)}.word .missing{display:inline-block;padding:4px 10px;border:1px dashed var(--strong);border-radius:6px;color:var(--muted);font-size:12px}
.word .wide{overflow-x:auto;margin:.6em 0}.word table{border-collapse:collapse}.word td{padding:4px 8px;border:1px solid var(--strong);vertical-align:top}.word td>p:last-child{margin-bottom:0}
.word .footnotes{margin-top:2em;padding:.8em 0 0 1.6em;border-top:1px solid var(--line);font-size:9pt}
.tabs{position:sticky;top:0;z-index:3;display:flex;gap:2px;overflow-x:auto;padding:6px 8px 0;background:var(--side);border-bottom:1px solid var(--line)}
.tabs button{flex:none;padding:6px 12px;border:1px solid transparent;border-bottom:0;border-radius:7px 7px 0 0;background:none;color:var(--muted);font:13px system-ui,sans-serif;cursor:pointer}
.tabs button[aria-selected=true]{background:var(--paper);border-color:var(--line);color:var(--text)}
.sheet{overflow-x:auto}.grid{border-collapse:separate;border-spacing:0;font-size:13px;font-variant-numeric:tabular-nums}
.grid :is(td,th){max-width:320px;padding:3px 8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border:solid var(--line);border-width:0 1px 1px 0;text-align:start}
.grid th{background:var(--side);color:var(--muted);font-weight:400;text-align:center}.grid tbody th{position:sticky;left:0}.grid .right{text-align:end}.grid .bold{font-weight:600}.grid .formula{color:var(--muted);font-family:ui-monospace,monospace;font-size:12px}
.pdf{padding:10px;background:var(--side)}.pdf .page{position:relative;isolation:isolate;max-width:1000px;margin:0 auto 10px;background:var(--paper);box-shadow:0 1px 4px rgb(0 0 0/18%)}.pdf .leaf{display:block;width:100%;height:100%}.pdf .photo{position:absolute}
.slides{padding:10px;background:var(--side)}.slide{position:relative;max-width:1400px;margin:0 auto 10px;overflow:hidden;background:var(--paper);box-shadow:0 1px 4px rgb(0 0 0/18%)}
.slides .stage{position:absolute;top:0;left:0;overflow:hidden;transform:scale(var(--scale));transform-origin:0 0;font:24px/1.2 Calibri,Carlito,system-ui,sans-serif}.slides svg{position:absolute;top:0;left:0;overflow:visible}
.slides .shape{position:absolute}.slides .text{position:absolute;inset:0;display:flex;flex-direction:column}.slides .text>div{flex:none}.slides .text.unwrapped{align-items:center}.slides .text.unwrapped .line{white-space:pre}.slides .text.plain{position:static;display:block}
.slides .line{white-space:pre-wrap;overflow-wrap:break-word}.slides .mark{display:inline-block;text-indent:0;white-space:pre}
.slides table{width:100%;border-collapse:collapse;table-layout:fixed}.slides td{overflow-wrap:break-word}
.slides .missing{position:absolute;inset:0;display:grid;place-items:center;border:2px dashed #8888;color:#888;font-size:20px}
[data-mode=light] .pdf .light .leaf{mix-blend-mode:multiply}[data-mode=dark] .pdf .light .leaf{filter:invert(1) hue-rotate(180deg);mix-blend-mode:screen}
.word .ink{color:var(--ink)}.word .fill{background:var(--fill)}[data-mode=dark] .word img{background:#fff}
[data-mode=dark] .word .ink{color:oklch(from var(--ink) max(l,.95 - .45*l) c h)}[data-mode=dark] .word .fill{background:oklch(from var(--fill) min(l,1.35 - l,.55) c h)}`;

// Links in the chat. In a chat on a server, its files are looked for there first, then the copy of the folder here.
async function resolveLinks(root, tokens) {
  const { device } = chatWith(root) ?? {};
  const [found, there] = await Promise.all([pi.resolvePaths(tokens).catch(() => ({})), elsewhere(device) ? askFiles(device, tokens.filter(isShowable)) : { files: {} }]);
  for (const [token, file] of Object.entries(there.files)) found[token] = file.path;
  return found;
}
// A link to such a file: opens its card under the message the link is in (one that is there already, if so). What can't
// be shown (outside the project, say) opens as other links do.
async function openFileLink(link, target) {
  const { device } = chatWith(link), message = link.closest('.message');
  const file = (await askFiles(device, [target])).files[target];
  if (!file || !message || (file.outside && !elsewhere(device))) return pi.openPath(target);
  const box = message.nextElementSibling?.matches('.file-cards') ? message.nextElementSibling : null;
  let card = [...box?.querySelectorAll('.file-card') ?? []].find(c => c.dataset.path === file.path);
  if (!card) { card = fileCard(file, device); fileBox(message).prepend(card); }
  const item = card.getContext?.() ?? { type: 'file', path: file.path, device };
  if (typeof plugins !== 'undefined' && plugins.matchBuffers(item).length) await plugins.open(item);
  else await card.open();
  card.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
