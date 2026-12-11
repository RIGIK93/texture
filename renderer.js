const $ = id => document.getElementById(id);
const transcripts = $('transcript'), prompt = $('prompt'), scroll = $('scroll');
let scrollFrame;
// Pi's built-in CLI commands are not in get_commands; Texture runs the ones RPC supports itself.
const builtins = [
  { name: 'new', description: 'Start a new chat' },
  { name: 'model', description: 'Select a model', hint: '[provider/model]' },
  { name: 'thinking', description: 'Set the thinking level', hint: '[level]' },
  { name: 'compact', description: 'Compact the context, optionally with instructions', hint: '[instructions]' },
  { name: 'name', description: 'Set the session name, or show it', hint: '[name]' },
  { name: 'session', description: 'Show session information and statistics' },
  { name: 'fork', description: 'Start a new session from an earlier message' },
  { name: 'clone', description: 'Duplicate the session at its current position' },
  { name: 'copy', description: 'Copy the last reply to the clipboard' },
  { name: 'export', description: 'Export the session as HTML', hint: '[path]' },
].map(c => ({ ...c, source: 'texture' }));
// These need Pi's terminal interface, so Texture lists them and explains where to run them.
const terminalOnly = ['settings', 'scoped-models', 'login', 'logout', 'resume', 'tree', 'reload', 'import', 'share', 'bug', 'trust', 'mcp', 'llama', 'hotkeys', 'changelog', 'quit']
  .map(name => ({ name, description: 'Run this in the pi terminal app', source: 'terminal' }));
let piCommands = [], menuItems = [], menuIndex = 0;
const argCache = new Map();

const escapeHTML = text => text.replace(/[&<>]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char]);
const markupExtensions = [{
  name: 'page', level: 'block',
  start: source => source.search(/^(?:<!doctype html>\s*)?<html\b/im),
  tokenizer(source) {
    const match = /^(?:<!doctype html>\s*)?<html\b[\s\S]*?<\/html>/i.exec(source);
    if (match) return { type: 'page', raw: match[0] };
  },
  renderer: token => '<html-render data-source="' + encodeURIComponent(token.raw) + '"></html-render>\n',
}];
// Renders run their own scripts inside a sandboxed frame on a separate origin. The policy keeps them offline,
// and this pass removes what could load outside content or replace the policy.
function sanitizePage(source) {
  const page = new DOMParser().parseFromString(source, 'text/html');
  for (const element of page.querySelectorAll('base, link, meta[http-equiv], object, embed, applet, frame, frameset, iframe, script[src]')) {
    element.remove();
  }
  for (const element of page.querySelectorAll('*')) {
    for (const attribute of [...element.attributes]) {
      const value = attribute.value.trim();
      if (/^(?:srcdoc|action|formaction|ping)$/i.test(attribute.name) ||
          (/^(?:href|xlink:href)$/i.test(attribute.name) && !value.startsWith('#')) ||
          (/^(?:src|srcset|poster|background)$/i.test(attribute.name) && !/^(?:data|blob):/i.test(value))) {
        element.removeAttribute(attribute.name);
      }
    }
  }
  const policy = document.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
  // Reports the content height so the frame in the chat can fit it.
  const sizer = document.createElement('script');
  // Also on load: Chromium holds back resize events in frames scrolled out of view.
  sizer.textContent = "{const report = () => parent.postMessage({ textureHeight: Math.ceil(document.documentElement.getBoundingClientRect().height) }, '*'); new ResizeObserver(report).observe(document.documentElement); addEventListener('DOMContentLoaded', report); addEventListener('load', report);}";
  // Texture's thin scrollbars, in a grey that suits light and dark pages; first in <head>, so the page's own styles win.
  const scrollbars = document.createElement('style');
  scrollbars.textContent = '::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent}::-webkit-scrollbar-button{display:none;width:0;height:0}::-webkit-scrollbar-thumb{background:rgba(128,128,128,.45);background-clip:padding-box;border:3px solid transparent;border-radius:10px;min-height:36px}::-webkit-scrollbar-thumb:hover{background-color:rgba(128,128,128,.7)}';
  page.head.prepend(policy, scrollbars);
  page.head.append(sizer);
  return '<!doctype html>' + page.documentElement.outerHTML;
}
const pageURL = name => window.pi.pageURL ? pi.pageURL(name) : 'texture-artifact://preview/' + encodeURIComponent(name);

function artifactCard(embed) {
  const source = embed.dataset.source;
  embed.removeAttribute('data-source');
  const name = crypto.randomUUID() + '.html';
  const title = embed.dataset.title || 'Untitled webpage';
  const card = document.createElement('section');
  card.className = 'artifact';
  card.innerHTML = '<div class="artifact-bar"><strong class="artifact-name"></strong><span>WEBPAGE</span><button type="button" class="artifact-code">View HTML</button><button type="button" class="artifact-preview" hidden>Back to preview</button><button type="button" class="artifact-open">Open</button></div><div class="artifact-frame"><iframe title="" sandbox="allow-scripts"></iframe></div>';
  card.querySelector('.artifact-name').textContent = title;
  const iframe = card.querySelector('iframe');
  const frame = card.querySelector('.artifact-frame');
  iframe.title = title;
  card.querySelector('.artifact-open').onclick = () => window.pi.openArtifact(name, title).catch(showError);
  card.querySelector('.artifact-code').onclick = () => {
    const code = document.createElement('pre');
    code.className = 'artifact-source';
    code.textContent = source;
    frame.replaceWith(code);
    card.querySelector('.artifact-code').hidden = true;
    card.querySelector('.artifact-preview').hidden = false;
  };
  card.querySelector('.artifact-preview').onclick = () => {
    card.querySelector('.artifact-source').replaceWith(frame);
    card.querySelector('.artifact-code').hidden = false;
    card.querySelector('.artifact-preview').hidden = true;
  };
  // Start at the height this page had last time, so reopening a chat does not shift as its previews load.
  const key = pageKey(source);
  iframe.dataset.key = key;
  const known = pageHeights[key];
  if (known) frame.style.height = known + 'px';
  embed.replaceWith(card);
  window.pi.artifact(sanitizePage(source), name).then(() => { iframe.src = pageURL(name); }).catch(showError);
}

// Each page's last height, remembered by a hash of its HTML (the latest 300 pages).
const pageHeights = (() => { try { return JSON.parse(localStorage.getItem('pageHeights')) ?? {}; } catch { return {}; } })();
function pageKey(source) {
  let h = 0x811c9dc5;
  for (let i = 0; i < source.length; i++) h = Math.imul(h ^ source.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36) + ':' + source.length;
}
let saveHeights;
function rememberHeight(key, height) {
  if (!key || pageHeights[key] === height) return;
  delete pageHeights[key];
  pageHeights[key] = height;
  const keys = Object.keys(pageHeights);
  for (const old of keys.slice(0, Math.max(0, keys.length - 300))) delete pageHeights[old];
  clearTimeout(saveHeights);
  saveHeights = setTimeout(() => localStorage.setItem('pageHeights', JSON.stringify(pageHeights)), 500);
}
// Fit each render to the height its page reports, within limits. The first fit is immediate; later ones (the page
// changing size as you use it) animate.
addEventListener('message', event => {
  const height = Number(event.data?.textureHeight);
  if (!Number.isFinite(height)) return;
  const iframe = [...document.querySelectorAll('.artifact iframe')].find(f => f.contentWindow === event.source);
  if (!iframe) return;
  const frame = iframe.parentElement, fitted = Math.min(Math.max(height, 60), 720);
  if (!iframe.dataset.sized) frame.classList.add('instant');
  frame.style.height = fitted + 'px';
  if (!iframe.dataset.sized) { iframe.dataset.sized = 'true'; requestAnimationFrame(() => requestAnimationFrame(() => frame.classList.remove('instant'))); }
  rememberHeight(iframe.dataset.key, fitted);
});

marked.use({
  extensions: [...markupExtensions, {
    name: 'latex', level: 'inline',
    start: source => source.search(/\$|\\[([]/),
    tokenizer(source) {
      const match = /^(?:\$\$[\s\S]+?\$\$|\$(?!\$)[^\n$]+?\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/.exec(source);
      if (match) return { type: 'latex', raw: match[0] };
    },
    renderer: token => escapeHTML(token.raw),
  }],
  renderer: {
    code: token => {
      const match = /^(?:html|webpage)(?::(.+))?$/.exec(token.lang?.trim() ?? '');
      if (!match) return false;
      return '<html-render data-source="' + encodeURIComponent(token.text) + '" data-title="' + escapeHTML(match[1] ?? '') + '"></html-render>\n';
    },
  },
});

function rich(node, text) {
  node.replaceChildren(DOMPurify.sanitize(marked.parse(text), {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: ['html-render', 'a', 'article', 'aside', 'b', 'blockquote', 'br', 'caption', 'code', 'dd', 'del', 'details', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 's', 'section', 'small', 'span', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'th', 'thead', 'tr', 'u', 'ul'],
    ALLOWED_ATTR: ['colspan', 'rowspan', 'start', 'open', 'data-source', 'data-title', 'href', 'title'],
    ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false,
  }));
  for (const embed of node.querySelectorAll('html-render')) {
    try { embed.dataset.source = decodeURIComponent(embed.dataset.source ?? ''); }
    catch { embed.dataset.source = ''; }
  }
  renderMathInElement(node, {
    delimiters: [
      { left: '$$', right: '$$', display: true }, { left: '$', right: '$', display: false },
      { left: '\\[', right: '\\]', display: true }, { left: '\\(', right: '\\)', display: false },
    ],
    trust: false, throwOnError: false,
  });

}

// File paths in messages and tool details become links when they exist (relative to the project, absolute or ~/),
// so documents Pi mentions open with a click. Inline code that is just a path counts too, e.g. `renderer.js:42`.
const pathToken = /(?<![\w/~.-])(?:~\/|\.{1,2}\/|\/)?(?:[\w.+-][\w.@+-]*\/)*[\w.+-][\w.@+-]*(?::\d+(?::\d+)?)?/g; // @path refs link without the @
function looksLikePath(token) {
  const path = token.replace(/:\d+(?::\d+)?$/, '');
  return path.length > 2 && /[A-Za-z]/.test(path) && !/^\d/.test(path) && !path.startsWith('//')
    && ((path.includes('/') && path !== '/') || /\.[A-Za-z][A-Za-z0-9]{0,7}$/.test(path));
}
async function linkify(root) {
  const found = [];
  const skip = 'a, .katex, .artifact, .message-images, summary';
  for (const code of root.querySelectorAll('code')) {
    if (code.closest('pre') || code.closest(skip)) continue;
    const token = code.textContent.trim();
    if (looksLikePath(token) && !/\s/.test(token)) found.push({ element: code, token });
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: node => node.parentElement.closest(skip) || (node.parentElement.closest('code') && !root.matches('pre')) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  for (let node; (node = walker.nextNode());) {
    for (const match of node.textContent.matchAll(pathToken)) {
      const token = match[0].replace(/[.,;:!?)]+$/, m => /^:\d/.test(m) ? m : '');
      if (looksLikePath(token)) found.push({ node, index: match.index, token });
    }
  }
  if (!found.length) return;
  const resolved = await pi.resolvePaths([...new Set(found.map(f => f.token))].slice(0, 400)).catch(() => ({}));
  const link = (token, text) => {
    const a = document.createElement('a');
    a.className = 'file-link'; a.href = '#'; a.dataset.path = resolved[token]; a.title = resolved[token];
    a.textContent = text;
    return a;
  };
  for (const { element, token } of found.filter(f => f.element && resolved[f.token])) {
    const a = link(token, '');
    element.replaceWith(a);
    a.append(element); // keeps the code styling inside the link
  }
  // Wrap matches in text nodes, last first so earlier offsets stay valid.
  const byNode = new Map();
  for (const f of found) if (f.node && resolved[f.token]) byNode.set(f.node, [...(byNode.get(f.node) ?? []), f]);
  for (const [node, matches] of byNode) {
    if (!node.parentNode) continue;
    for (const { index, token } of matches.sort((a, b) => b.index - a.index)) {
      const rest = node.splitText(index);
      rest.splitText(token.length);
      rest.replaceWith(link(token, token));
    }
  }
}
// Quote selected: selecting text in the chat in front shows a Quote button (or press Ctrl/Cmd+Shift+Q), which adds
// the text to the message box as a Markdown quote with the cursor below it.
const quoteButton = $('quote');
function chatSelection() {
  const selection = getSelection();
  if (!active || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!active.el.contains(range.commonAncestorContainer)) return null;
  const text = selection.toString().replace(/ /g, ' ').trim();
  return text ? { text, range } : null;
}
function placeQuoteButton() {
  const found = chatSelection();
  if (!found) { quoteButton.hidden = true; return; }
  const rects = [...found.range.getClientRects()].filter(r => r.width || r.height);
  const last = rects.at(-1) ?? found.range.getBoundingClientRect();
  quoteButton.hidden = false;
  const { width, height } = quoteButton.getBoundingClientRect();
  const top = last.top - height - 8 < 60 ? last.bottom + 8 : last.top - height - 8;
  quoteButton.style.left = Math.max(8, Math.min(last.right - width / 2, innerWidth - width - 8)) + 'px';
  quoteButton.style.top = top + 'px';
}
function quoteSelection() {
  const found = chatSelection();
  if (!found || prompt.disabled) return false;
  const quote = found.text.split('\n').map(line => line.trim() ? '> ' + line : '>').join('\n');
  const before = prompt.value.replace(/\s+$/, '');
  prompt.value = (before ? before + '\n\n' : '') + quote + '\n\n';
  getSelection().removeAllRanges();
  quoteButton.hidden = true;
  prompt.focus();
  prompt.setSelectionRange(prompt.value.length, prompt.value.length);
  prompt.scrollTop = prompt.scrollHeight;
  return true;
}
document.addEventListener('selectionchange', () => requestAnimationFrame(placeQuoteButton));
scroll.addEventListener('scroll', () => { if (!quoteButton.hidden) placeQuoteButton(); });
quoteButton.addEventListener('mousedown', event => event.preventDefault()); // keep the selection
quoteButton.addEventListener('click', quoteSelection);
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'q' && quoteSelection()) event.preventDefault();
});

// Every link in the chat opens outside Texture: web links in the browser, paths in their app.
transcripts.addEventListener('click', event => {
  const a = event.target.closest('a');
  if (!a || !transcripts.contains(a)) return;
  event.preventDefault();
  const target = a.dataset.path ?? a.getAttribute('href') ?? '';
  if (!target || target.startsWith('#')) return;
  const opening = /^(?:https?:|mailto:)/i.test(target) ? pi.openExternal(target)
    : /^[a-z][a-z0-9+.-]*:/i.test(target) && !/^file:/i.test(target) ? Promise.reject(Error('Texture does not open ' + target.split(':')[0] + ': links.'))
    : pi.openPath(target);
  opening.catch(err => error(err.message ?? String(err)));
});

// Stay at the bottom while the user is there, including when content already shown grows (an HTML render fitting
// its height, a tool result opening); scrolling up stops following until they scroll back down.
let pinned = true;
scroll.addEventListener('scroll', () => { pinned = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 140; });
function follow() {
  if (scrollFrame || !pinned) return;
  scrollFrame = requestAnimationFrame(() => { scrollFrame = null; scroll.scrollTop = scroll.scrollHeight; });
}
new ResizeObserver(follow).observe(transcripts);

function item(label, kind, chat = active) {
  if (chat === active) { follow(); $('welcome').hidden = true; }
  const article = document.createElement('article');
  const title = document.createElement('div');
  const body = document.createElement('div');
  article.className = 'message ' + kind;
  title.className = 'message-label';
  title.textContent = label;
  body.className = 'message-body';
  article.append(title, body);
  chat.el.append(article);
  return body;
}

function textOf(content) {
  return typeof content === 'string' ? content : (content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n\n');
}

let serverConfigured = false, handoffText = null; // see Home server below
function controls() {
  const chat = active ?? {};
  prompt.disabled = !chat.ready || chat.opening;
  // While Pi works, the send button is the stop button.
  const stopping = !!(chat.ready && chat.busy), send = $('send');
  send.classList.toggle('stop', stopping);
  send.type = stopping ? 'button' : 'submit';
  send.title = stopping ? 'Stop' : 'Send';
  send.setAttribute('aria-label', send.title);
  send.disabled = stopping ? false : !chat.ready || chat.opening;
  $('attach').disabled = !chat.ready || chat.opening;
  $('new').disabled = !active;
  // Opening another folder stops every chat's Pi, so wait for running chats to finish.
  $('folder').disabled = chat.opening || [...chats.values()].some(c => c.busy);
  if (active) showModel(active);
  renderHistory();
  // When the chat is idle the status shows what the session has cost so far; hover it for the details.
  const state = chat.opening ? 'opening' : !chat.ready ? 'connecting' : chat.busy ? 'working' : 'ready';
  $('status').dataset.state = state;
  $('status').textContent = handoffText ?? { opening: 'Opening…', connecting: 'Connecting…', working: 'Working…' }[state] ?? money(chat.stats?.cost);
  // Handing a saved, idle chat between the laptop and the home server.
  const movable = !!(chat.ready && !chat.busy && !chat.opening && chat.sessionFile && !view && !handoffText);
  $('to-server').hidden = !serverConfigured || pi.remote;
  $('to-server').disabled = !movable;
  $('bring-back').hidden = !window.textureDesktop;
  $('bring-back').disabled = !movable;
}

// Home server (desktop app): set it up, send chats to it, and bring them back from its window.
function setHandoff(text) { handoffText = text; controls(); }
if (pi.serverSettings) {
  $('server-nav').hidden = false;
  pi.serverSettings().then(s => { serverConfigured = !!s; controls(); });
  const note = (text, bad) => { $('server-note').textContent = text; $('server-note').style.color = bad ? '#e5806b' : ''; };
  $('server-nav').onclick = async () => {
    const s = await pi.serverSettings();
    $('server-url').value = s?.url ?? '';
    $('server-key').value = '';
    $('server-key').placeholder = s ? 'Saved (enter a new one to change it)' : 'Shown in the server\'s log when it starts';
    $('server-forget').hidden = $('server-open').hidden = !s;
    note(s ? 'Connected to ' + s.url + '.' : '');
    $('server-dialog').showModal();
  };
  $('server-form').addEventListener('submit', async event => {
    event.preventDefault();
    const key = $('server-key').value.trim();
    if (!key) return note('Enter the access key.', true);
    note('Checking…');
    try {
      const saved = await pi.setServer($('server-url').value, key);
      serverConfigured = true; controls();
      $('server-key').value = '';
      $('server-forget').hidden = $('server-open').hidden = false;
      note('Saved. ' + (saved.encrypted ? 'The key is kept in your system keyring.' : 'Your system has no keyring, so the key is saved unencrypted in Texture\'s settings.'));
    } catch (err) { note(err.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''), true); }
  });
  $('server-close').onclick = () => $('server-dialog').close();
  $('server-open').onclick = () => { $('server-dialog').close(); pi.openServerWindow().catch(err => error(err.message)); };
  $('server-forget').onclick = async () => {
    if (!confirm('Forget this server? Chats already on it stay there.')) return;
    await pi.forgetServer(); serverConfigured = false; controls(); $('server-dialog').close();
  };
  $('to-server').onclick = async () => {
    const chat = active;
    if (!chat?.sessionFile) return;
    setHandoff('Sending to server…');
    try {
      const result = await pi.sendToServer(chat.sessionFile);
      if (result) {
        closeChat(chat);
        activate(createChat());
        notice('Sent to your home server (' + result.remote + ', ' + result.copied + ' files copied' + (result.removed ? ', ' + result.removed + ' removed' : '') + '). It carries on in the server window; bring it back from there.');
      }
    } catch (err) { error(err.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')); }
    setHandoff(null); refreshHistory();
  };
}
if (window.textureDesktop) {
  textureDesktop.onProgress(text => setHandoff(text));
  $('bring-back').onclick = async () => {
    const chat = active;
    if (!chat?.sessionFile) return;
    setHandoff('Bringing back…');
    try {
      const result = await textureDesktop.bringBack($('cwd').textContent, chat.sessionFile);
      if (result) {
        closeChat(chat);
        activate(createChat());
        notice('Brought back to the laptop (' + result.local + ', ' + result.copied + ' files copied' + (result.removed ? ', ' + result.removed + ' removed' : '') + '). It is open in the main window.');
      }
    } catch (err) { error(err.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')); }
    setHandoff(null); refreshHistory();
  };
}

function clear(chat = active) {
  chat.el.replaceChildren();
  if (chat === active) $('welcome').hidden = false;
  chat.partial = null;
  chat.tools.clear();
}

function showError(error) { item('Pi notice', 'notice').textContent = error.message ?? String(error); }
function error(message, chat = active) { item('Pi notice', 'notice', chat).textContent = message; }
function notice(message, chat = active) { item('Texture', 'notice', chat).textContent = message; }
// Extensions announce themselves when Pi starts, often several at once. Consecutive notices fold into one closed group;
// errors stay on their own so they are seen.
function piNotice(message, type, chat = active) {
  message = String(message ?? '').replace(/\x1b\[[0-9;]*m/g, '').trim();
  if (!message) return;
  if (type === 'error') return error(message, chat);
  // Extensions greet each session as it opens; reopening a chat used to show and then drop those, shifting the chat.
  if (chat.opening) return;
  let group = chat.el.lastElementChild;
  if (!group?.matches('details.notice-group')) {
    if (chat === active) { follow(); $('welcome').hidden = true; }
    group = document.createElement('details');
    group.className = 'message notice notice-group';
    group.append(document.createElement('summary'), Object.assign(document.createElement('div'), { className: 'notice-list' }));
    chat.el.append(group);
  }
  const line = document.createElement('div');
  line.textContent = message;
  group.lastElementChild.append(line);
  const count = group.lastElementChild.childElementCount, first = group.lastElementChild.firstElementChild.textContent.split('\n')[0];
  group.firstElementChild.textContent = count === 1 ? 'Pi notice · ' + first : 'Pi notices · ' + count + ' · ' + first;
}
// Session cost and stats, from Pi's get_session_stats. Kept per chat and refreshed when a run ends or the chat changes.
const money = cost => '$' + (cost ?? 0).toFixed(cost >= 1 || !cost ? 2 : 4);
const short = n => n == null ? '–' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n);
async function refreshStats(chat = active) {
  if (!chat?.ready || !chats.has(chat.id)) return;
  try { chat.stats = await rpc('get_session_stats', undefined, chat); } catch { return; }
  if (chat === active) { controls(); if (!$('session-card').hidden) renderSessionCard(chat); }
}
function renderSessionCard(chat) {
  const s = chat.stats ?? {}, t = s.tokens ?? {}, c = s.contextUsage;
  const rows = [
    ['Cost', money(s.cost)],
    ['Messages', fmt(s.userMessages) + ' from you · ' + fmt(s.assistantMessages) + ' replies'],
    ['Tool calls', fmt(s.toolCalls)],
    ['Tokens', short(t.input) + ' in · ' + short(t.output) + ' out'],
    ['Cache', short(t.cacheRead) + ' read · ' + short(t.cacheWrite) + ' written'],
    c && ['Context', c.tokens == null ? 'updates after the next reply' : short(c.tokens) + ' of ' + short(c.contextWindow) + ' · ' + Math.round(c.percent) + '%'],
    chat.model && ['Model', (chat.model.name ?? chat.model.id) + (chat.thinking ? ' · ' + chat.thinking : '')],
    ['Session', s.sessionFile ? s.sessionId?.slice(0, 8) ?? '' : 'not saved yet'],
  ].filter(Boolean);
  const card = $('session-card');
  card.replaceChildren(...rows.map(([label, value]) => {
    const row = document.createElement('div');
    const name = document.createElement('span'); name.textContent = label;
    const text = document.createElement('span'); text.textContent = value;
    row.append(name, text);
    if (label === 'Context' && c?.percent != null) {
      const bar = document.createElement('div'); bar.className = 'context-bar';
      bar.style.setProperty('--used', Math.min(100, c.percent) + '%');
      row.append(bar);
    }
    return row;
  }));
  if (s.sessionFile) card.lastElementChild.title = s.sessionFile;
}
function showSessionCard() {
  const chat = active;
  if (!chat || $('status').dataset.state !== 'ready') return;
  renderSessionCard(chat);
  const card = $('session-card'), rect = $('status').getBoundingClientRect();
  card.hidden = false;
  card.style.left = Math.max(8, Math.min(rect.right - card.offsetWidth, innerWidth - card.offsetWidth - 8)) + 'px';
  card.style.top = Math.max(8, rect.top - card.offsetHeight - 8) + 'px';
  refreshStats(chat);
}
// The card stays open while the pointer is on the cost or on the card itself; a short delay lets it cross the gap.
let hideCardTimer;
const hideSessionCard = () => { clearTimeout(hideCardTimer); $('session-card').hidden = true; };
const hideSessionCardSoon = () => { clearTimeout(hideCardTimer); hideCardTimer = setTimeout(hideSessionCard, 200); };
const keepSessionCard = () => clearTimeout(hideCardTimer);
$('status').addEventListener('mouseenter', () => { keepSessionCard(); if ($('session-card').hidden) showSessionCard(); });
$('status').addEventListener('focus', showSessionCard);
$('status').addEventListener('mouseleave', hideSessionCardSoon);
$('status').addEventListener('blur', hideSessionCard);
$('session-card').addEventListener('mouseenter', keepSessionCard);
$('session-card').addEventListener('mouseleave', hideSessionCardSoon);

// The footer shows the model and its thinking level, as Pi's own footer does. Click either to change it.
function showModel(chat) {
  if (chat !== active) return;
  const name = chat.model ? chat.model.name ?? chat.model.id : chat.ready ? 'No model selected' : '';
  const level = chat.model && chat.thinking;
  $('model-name').textContent = name;
  $('model-name').hidden = !name;
  $('model-name').title = chat.model ? 'Change model (' + chat.model.provider + '/' + chat.model.id + ')' : 'Choose a model';
  $('thinking-level').textContent = level || '';
  $('thinking-level').hidden = $('model-sep').hidden = !level;
  $('model-name').disabled = $('thinking-level').disabled = !chat.ready || !!chat.opening;
}
async function setModel(chat, provider, modelId) {
  const model = await rpc('set_model', { provider, modelId }, chat);
  chat.model = model;
  // A new model may not offer the current thinking level; Pi adjusts it, so read it back.
  chat.thinking = (await rpc('get_state', undefined, chat))?.thinkingLevel ?? chat.thinking;
  showModel(chat);
  if (chat === active) argCache.delete('thinking');
  return model;
}
async function setThinking(chat, level) {
  await rpc('set_thinking_level', { level }, chat);
  chat.thinking = (await rpc('get_state', undefined, chat))?.thinkingLevel ?? level;
  showModel(chat);
}

// The picker: a small menu above the footer, with a filter for long lists. Resolves with the chosen item or null.
let closePicker;
function pickFrom(anchor, items, { filter = false } = {}) {
  closePicker?.(null);
  const box = $('picker'), list = $('picker-list'), input = $('picker-filter');
  let shown = items, selected = Math.max(0, items.findIndex(item => item.current));
  return new Promise(resolve => {
    // Highlight an item; scroll it into view only for the keyboard, so hovering a half-visible row doesn't scroll the list under the mouse.
    const select = (i, scroll) => {
      list.children[selected]?.classList.remove('selected');
      selected = i;
      list.children[selected]?.classList.add('selected');
      if (scroll) list.children[selected]?.scrollIntoView({ block: 'nearest' });
    };
    const render = () => {
      list.replaceChildren(...shown.map((item, i) => {
        const li = document.createElement('li');
        li.setAttribute('role', 'option');
        li.setAttribute('aria-checked', String(!!item.current));
        li.className = i === selected ? 'selected' : '';
        const label = document.createElement('span'); label.textContent = item.label;
        li.append(label);
        if (item.note) { const note = document.createElement('span'); note.className = 'picker-note'; note.textContent = item.note; li.append(note); }
        li.onmousedown = event => { event.preventDefault(); done(item); };
        li.onmousemove = () => { if (selected !== i) select(i, false); };
        return li;
      }));
      list.children[selected]?.scrollIntoView({ block: 'nearest' });
    };
    const onKey = event => {
      if (event.key === 'Escape') { event.preventDefault(); done(null); }
      else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        select((selected + (event.key === 'ArrowDown' ? 1 : -1) + shown.length) % Math.max(shown.length, 1), true);
      } else if (event.key === 'Enter') { event.preventDefault(); if (shown[selected]) done(shown[selected]); }
    };
    const onOutside = event => { if (!box.contains(event.target) && event.target !== anchor) done(null); };
    const done = item => {
      closePicker = undefined;
      box.hidden = true;
      anchor.removeAttribute('aria-expanded');
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('mousedown', onOutside, true);
      resolve(item);
    };
    closePicker = done;
    input.hidden = !filter;
    box.classList.toggle('narrow', !filter);
    input.value = '';
    input.oninput = () => {
      const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
      shown = items.filter(item => words.every(word => (item.label + ' ' + (item.note ?? '')).toLowerCase().includes(word)));
      selected = 0; render();
    };
    box.hidden = false;
    anchor.setAttribute('aria-expanded', 'true');
    render();
    const rect = anchor.getBoundingClientRect();
    box.style.left = Math.max(8, Math.min(rect.right - box.offsetWidth, innerWidth - box.offsetWidth - 8)) + 'px';
    box.style.top = Math.max(8, rect.top - box.offsetHeight - 6) + 'px';
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('mousedown', onOutside, true);
    (filter ? input : list).focus?.();
  });
}
$('model-name').onclick = async () => {
  const chat = active;
  if (closePicker) return closePicker(null);
  try {
    const { models } = await rpc('get_available_models', undefined, chat);
    const choice = await pickFrom($('model-name'), models.map(m => ({
      label: m.name ?? m.id, note: m.provider, model: m,
      current: chat.model?.provider === m.provider && chat.model?.id === m.id,
    })), { filter: models.length > 8 });
    if (choice && !choice.current) await setModel(chat, choice.model.provider, choice.model.id);
  } catch (err) { error(err.message ?? String(err), chat); }
  if (chat === active) prompt.focus();
};
$('thinking-level').onclick = async () => {
  const chat = active;
  if (closePicker) return closePicker(null);
  try {
    const { levels } = await rpc('get_available_thinking_levels', undefined, chat);
    const choice = await pickFrom($('thinking-level'), levels.map(level => ({ label: level, current: level === chat.thinking })));
    if (choice && !choice.current) await setThinking(chat, choice.label);
  } catch (err) { error(err.message ?? String(err), chat); }
  if (chat === active) prompt.focus();
};

// Each open chat has its own Pi process (see main.cjs) with its own transcript, state and draft. Only the chat in
// front and chats still working stay open; an idle chat is closed when you leave it, since Pi has saved it.
const chats = new Map();
let active;
// The chat you are leaving hands its Pi to the new one when it is idle, so opening a chat does not wait for Pi to
// start. A new chat then starts a fresh session on it; a saved one switches to its session.
const canHandOver = chat => chat && chat.ready && !chat.busy && !chat.opening && !chat.handedOver;
function createChat({ from, fresh, attach } = {}) {
  const chat = { id: attach?.chatId ?? crypto.randomUUID(), el: document.createElement('section'), ready: false, busy: false, opening: false,
    partial: null, tools: new Map(), title: '', draft: '', attachments: [], scrollTop: 0, pinned: true };
  chat.whenReady = new Promise(resolve => { chat.resolveReady = resolve; });
  chat.el.className = 'chat';
  chat.el.hidden = true;
  transcripts.append(chat.el);
  chats.set(chat.id, chat);
  const start = () => pi.openChat(chat.id).catch(err => { chat.resolveReady(false); error(err.message ?? String(err), chat); });
  if (attach) { rejoin(chat, attach); return chat; }
  if (!canHandOver(from)) { start(); return chat; }
  from.handedOver = true;
  Object.assign(chat, { opening: true, model: from.model, thinking: from.thinking });
  pi.adoptChat(from.id, chat.id).then(async adopted => {
    if (!adopted) return start();
    if (!fresh) return;
    try {
      if (!await chat.whenReady) return;
      await rpc('new_session', undefined, chat);
      await syncState(chat);
    } catch (err) { if (chats.has(chat.id)) error(err.message ?? String(err), chat); }
    chat.opening = false;
    if (chat === active) { controls(); prompt.focus(); }
  }, start);
  return chat;
}
// On a Texture server, chats keep running while you are away: a page that (re)connects joins them again, showing
// their messages so far and whatever they are still doing.
async function rejoin(chat, info) {
  Object.assign(chat, { opening: true, busy: !!info.busy, sessionFile: info.sessionFile ?? chat.sessionFile });
  try {
    const joined = await pi.attachChat(chat.id);
    if (!joined) throw Error('This chat stopped on the server.');
    chat.busy = !!joined.busy;
    if (!await chat.whenReady) return;
    const partial = chat.partial;
    await reloadTranscript(chat);
    if (chat.busy && partial?.node) { chat.el.append(partial.node.closest('.message')); chat.partial = partial; }
    await syncState(chat);
  } catch (err) { if (chats.has(chat.id)) error(err.message ?? String(err), chat); }
  chat.opening = false;
  if (chat === active) controls();
}
async function startFolder() {
  // The server window opens on the chat just handed to the server.
  const initial = pi.takeInitialSession?.();
  if (initial) { await refreshHistory(); return openSaved(initial); }
  const running = pi.running ? await pi.running().catch(() => []) : [];
  if (!running.length) return activate(createChat());
  let show;
  for (const info of running) {
    const chat = createChat({ attach: info });
    if (!show || info.busy) show = chat;
  }
  activate(show);
}
// After the connection was down too long to catch up on what happened: rejoin the chats still running, and reopen
// (from its saved session) the one in front if the server stopped it meanwhile.
async function resync() {
  for (const request of pending.values()) request.reject(Error('Lost the connection to the server'));
  pending.clear();
  const running = await pi.running().catch(() => null);
  if (!running) return;
  const byId = new Map(running.map(r => [r.chatId, r]));
  const front = active;
  for (const chat of [...chats.values()]) {
    const info = byId.get(chat.id);
    if (info) { chat.ready = false; chat.whenReady = new Promise(resolve => { chat.resolveReady = resolve; }); rejoin(chat, info); continue; }
    if (chat !== front) { closeChat(chat); continue; }
  }
  if (front && !byId.has(front.id)) {
    chats.delete(front.id);
    if (front.sessionFile) await openSaved(front.sessionFile); else activate(createChat());
    front.el.remove();
  }
  controls(); refreshHistory();
}
function activate(chat) {
  showView(null);
  if (active === chat) return;
  if (active) {
    Object.assign(active, { draft: prompt.value, attachments, scrollTop: scroll.scrollTop, pinned });
    active.el.hidden = true;
  }
  active = chat;
  chat.el.hidden = false;
  prompt.value = chat.draft;
  attachments = chat.attachments; renderAttachments();
  $('welcome').hidden = chat.el.childElementCount > 0;
  showModel(chat);
  argCache.delete('thinking'); argCache.delete('fork'); hideMenu();
  pinned = chat.pinned;
  scroll.scrollTop = chat.pinned ? scroll.scrollHeight : chat.scrollTop;
  for (const other of [...chats.values()]) if (other !== chat && !other.busy) closeChat(other);
  controls();
  if (chat.ready) prompt.focus();
}
function closeChat(chat) {
  chats.delete(chat.id);
  chat.el.remove();
  if (!chat.handedOver) pi.closeChat(chat.id).catch(() => {});
  for (const [id, request] of pending) if (request.chat === chat) { pending.delete(id); request.reject(Error('Chat closed')); }
}

const pending = new Map();
function rpc(type, params, chat = active) {
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, chat });
    pi.rpc(chat.id, id, type, params).catch(err => { pending.delete(id); reject(err); });
  });
}
function choose(title, options) {
  return new Promise(resolve => { dialogs.push({ method: 'select', title, options, resolve }); showDialog(); });
}
// Re-render a chat from Pi's copy of its session (after opening a saved chat, a fork or a clone).
async function reloadTranscript(chat = active) {
  const { messages = [] } = await rpc('get_messages', undefined, chat);
  // Already showing these messages, read from the session file while Pi opened it: keep them as they are.
  if (chat.preview && chat.preview === transcriptKey(messages)) { chat.preview = null; return; }
  renderMessages(chat, messages);
}
// Enough to tell two transcripts apart: each shown message's role, time and length (Pi's copy also has entries
// such as system ones that are not shown).
const transcriptKey = messages => messages.filter(m => ['user', 'assistant', 'toolResult'].includes(m.role)).map(m => m.role + ':' + (m.timestamp ?? '') + ':' + textOf(m.content).length).join('|');
function renderMessages(chat, messages) {
  chat.preview = null;
  clear(chat);
  const replay = event => onEvent({ ...event, chatId: chat.id });
  for (const message of messages) {
    if (message.role === 'user' || message.role === 'assistant') {
      replay({ type: 'message_start', message });
      replay({ type: 'message_end', message });
    }
    if (message.role === 'assistant' && Array.isArray(message.content)) {
      for (const block of message.content) {
        if (block.type === 'toolCall') replay({ type: 'tool_execution_start', toolCallId: block.id, toolName: block.name, args: block.arguments });
      }
    }
    if (message.role === 'toolResult') replay({ type: 'tool_execution_end', toolCallId: message.toolCallId, result: { content: message.content }, isError: message.isError });
  }
  chat.tools.clear();
  if (chat === active) { renderForks(); pinned = true; scroll.scrollTop = scroll.scrollHeight; }
}
// Reads the session a chat's Pi now has open, so the footer and history follow it.
async function syncState(chat = active) {
  const state = await rpc('get_state', undefined, chat);
  Object.assign(chat, { sessionFile: state.sessionFile, model: state.model, thinking: state.thinkingLevel });
  showModel(chat);
  if (chat === active) { argCache.delete('thinking'); argCache.delete('fork'); }
  refreshHistory();
  refreshStats(chat);
}

// Chat history: this folder's saved Pi sessions, newest first, plus open chats not saved yet. Chats still working
// show it, and ones that finished in the background are marked until you open them.
let sessions = [];
const unread = new Set();
const ago = ms => {
  const s = (Date.now() - ms) / 1000;
  return s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + 'm ago' : s < 86400 ? Math.floor(s / 3600) + 'h ago'
    : s < 7 * 86400 ? Math.floor(s / 86400) + 'd ago' : new Date(ms).toLocaleDateString();
};
async function refreshHistory() {
  try { sessions = await pi.sessions(); } catch { sessions = []; }
  renderHistory();
}
function renderHistory() {
  const open = [...chats.values()];
  const rows = sessions.map(s => ({ ...s, label: s.name || s.title || 'Untitled chat', chat: open.find(c => c.sessionFile === s.path) }));
  for (const chat of open) if (!rows.some(row => row.chat === chat)) rows.unshift({ label: chat.title || 'New chat', chat });
  // The top bar and window title name what is in front: the chat, or Packages.
  const shown = view ? viewTitles[view] : rows.find(row => row.chat && row.chat === active)?.label ?? 'Texture';
  $('chat-title').textContent = shown;
  $('rename').disabled = !!view || !active?.ready || !!active?.opening;
  $('rename').title = $('rename').disabled ? shown : 'Rename “' + shown + '”';
  document.title = shown === 'Texture' ? 'Texture · Pi' : shown + ' · Texture';
  $('history').replaceChildren(...rows.map(row => {
    const li = document.createElement('li');
    const button = document.createElement('button');
    const current = row.chat && row.chat === active && !view;
    button.type = 'button';
    button.className = 'side-item' + (current ? ' active' : '');
    button.title = row.title ?? row.label;
    if (current) button.setAttribute('aria-current', 'true');
    const label = document.createElement('span'); label.className = 'history-title'; label.textContent = row.label;
    if (row.parent) {
      const from = sessions.find(s => s.path === row.parent);
      label.textContent = '↳ ' + (row.branch || row.label);
      button.title = 'Fork of ' + (from ? from.name || from.title || 'Untitled chat' : 'another chat');
    }
    const state = document.createElement('span');
    if (row.chat?.busy) { state.className = 'history-working'; state.textContent = 'Working'; }
    else if (unread.has(row.path)) { state.className = 'history-unread'; state.textContent = 'Done'; }
    else { state.className = 'history-when'; state.textContent = row.modified ? ago(row.modified) : ''; }
    button.append(label, state);
    button.onclick = () => row.chat ? activate(row.chat) : openSaved(row.path);
    button.disabled = current;
    li.append(button);
    return li;
  }));
  renderForks();
}
// Forks and their originals link to each other: a fork shows where it came from at the top, and the original lists
// its forks where they branched off, before the message they replaced or at the end for a copy of the whole chat.
const sessionName = s => s ? s.name || s.title || 'Untitled chat' : 'the original chat';
const forkName = s => (s.branch ? '“' + s.branch + '”' : 'Fork with nothing sent yet') + ' · ' + ago(s.modified);
function goToChat(path, focusFork) {
  const open = [...chats.values()].find(c => c.sessionFile === path);
  const shown = open ? (activate(open), Promise.resolve()) : openSaved(path);
  if (focusFork) shown.then(() => {
    const link = active.el.querySelector('.fork-links [data-path="' + CSS.escape(focusFork) + '"]');
    link?.closest('.fork-links').scrollIntoView({ block: 'center' });
    link?.classList.add('flash');
  });
}
function renderForks() {
  const chat = active, banner = $('fork-banner');
  if (!chat) return;
  const mine = sessions.find(s => s.path === chat.sessionFile);
  const parentPath = mine?.parent ?? chat.parentSession;
  banner.hidden = !parentPath;
  if (parentPath) {
    const original = sessions.find(s => s.path === parentPath);
    const back = document.createElement('button');
    back.type = 'button'; back.textContent = sessionName(original); back.disabled = !original;
    back.onclick = () => goToChat(parentPath, chat.sessionFile);
    const text = document.createElement('span'); text.textContent = '↳ Forked from';
    banner.replaceChildren(text, back);
  }
  const forks = chat.sessionFile ? sessions.filter(s => s.parent === chat.sessionFile && s.path !== chat.sessionFile && s.shared != null) : [];
  const signature = forks.map(s => s.path + s.shared + s.branch + Math.floor(s.modified / 60000)).join('|');
  if (chat.forkSignature === signature && chat.el.querySelectorAll('.fork-links').length === new Set(forks.map(s => s.shared)).size) return;
  chat.forkSignature = signature;
  chat.el.querySelectorAll('.fork-links').forEach(row => row.remove());
  const users = [...chat.el.querySelectorAll('.message.user')];
  for (const shared of [...new Set(forks.map(s => s.shared))]) {
    const row = document.createElement('div');
    row.className = 'fork-links';
    const lead = document.createElement('span'); lead.textContent = shared < users.length ? '↳ Branches here:' : '↳ Continued in:';
    row.append(lead);
    for (const fork of forks.filter(s => s.shared === shared)) {
      const link = document.createElement('button');
      link.type = 'button'; link.dataset.path = fork.path; link.textContent = forkName(fork);
      link.onclick = () => goToChat(fork.path);
      row.append(link);
    }
    if (users[shared]) users[shared].before(row); else chat.el.append(row);
  }
}
async function openSaved(path) {
  unread.delete(path);
  if (pi.remote) {
    const running = (await pi.running().catch(() => [])).find(r => r.sessionFile === path);
    if (running) return activate(chats.get(running.chatId) ?? createChat({ attach: running }));
  }
  const chat = createChat({ from: active });
  Object.assign(chat, { sessionFile: path, opening: true });
  activate(chat);
  // Show the conversation from its file straight away; Pi takes a moment to open it.
  pi.readTranscript(path).then(messages => {
    if (!messages || !chat.opening || chat.el.querySelector('.message.user, .message.assistant')) return;
    renderMessages(chat, messages);
    chat.preview = transcriptKey(messages);
  }).catch(() => {});
  try {
    if (!await chat.whenReady) throw Error('Pi did not start for this chat.');
    const result = await rpc('switch_session', { sessionPath: path }, chat);
    if (result?.cancelled) notice('An extension cancelled opening that chat.', chat);
    else { await reloadTranscript(chat); await syncState(chat); }
  } catch (err) { if (chats.has(chat.id)) error(err.message ?? String(err), chat); }
  chat.opening = false;
  if (chat === active) { controls(); prompt.focus(); }
}
// Forking: a branch from one of your earlier messages opens as a new chat with its own Pi, holding the conversation
// up to just before that message and the message itself in the box to edit and resend. The original chat keeps its
// messages and keeps working if it was. Without a saved session to open (a chat Pi has not saved yet), it forks in place.
const sameText = (a, b) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();
// Pi forks only at your messages. Forking from Pi's reply therefore branches at your next message (keeping the whole
// turn, tool steps included) with an empty box, or clones the chat when that reply is the latest.
async function forkFromMessage(source, article) {
  const users = [...source.el.querySelectorAll('.message.user')];
  const after = article.matches('.assistant');
  const mine = after ? users.find(u => article.compareDocumentPosition(u) & Node.DOCUMENT_POSITION_FOLLOWING) : article;
  try {
    if (!mine) return await forkAt(source, null, true);
    const index = users.indexOf(mine), text = mine.querySelector('.message-body').textContent;
    const { messages } = await rpc('get_fork_messages', undefined, source);
    // Pi lists your messages on the current branch in order; match by position, then by text if they differ.
    let target = messages[index];
    if (!target || !sameText(target.text, text)) target = messages.find(m => sameText(m.text, text)) ?? target;
    if (!target) return error('Pi has no message to fork from here.', source);
    await forkAt(source, target, after);
  } catch (err) { error(err.message ?? String(err), source); }
}
// target null clones the chat as it is; after keeps the box empty for a new message instead of the forked one.
async function forkAt(source, target, after = false) {
  if (source.sessionFile && !sessions.some(s => s.path === source.sessionFile)) await refreshHistory();
  const saved = source.sessionFile && sessions.some(s => s.path === source.sessionFile);
  if (!saved && source.busy) return error('This chat is still working and not saved yet. Fork it once it finishes.', source);
  const chat = saved ? createChat() : source;
  if (saved) {
    Object.assign(chat, { opening: true, title: source.title, parentSession: source.sessionFile });
    activate(chat);
  }
  try {
    if (saved) {
      if (!await chat.whenReady) throw Error('Pi did not start for the fork.');
      await rpc('switch_session', { sessionPath: source.sessionFile }, chat);
    }
    const result = target ? await rpc('fork', { entryId: target.entryId }, chat) : await rpc('clone', undefined, chat);
    if (result?.cancelled) return notice('An extension cancelled the fork.', chat);
    await reloadTranscript(chat);
    await syncState(chat);
    const text = after ? '' : result?.text ?? target.text;
    if (chat === active) { prompt.value = text; prompt.focus(); prompt.setSelectionRange(text.length, text.length); }
    else chat.draft = text;
    notice((after ? 'Forked after that reply. Send a new message to continue on this branch'
      : 'Forked. Edit your message below and send it to continue on this branch')
      + (saved ? '; the original chat is still in your history.' : '.'), chat);
  } catch (err) { if (chats.has(chat.id)) error(err.message ?? String(err), chat); }
  finally { if (chat.opening) { chat.opening = false; controls(); } }
}
const icons = {
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/></svg>',
  copied: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  fork: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="7" cy="5.5" r="2"/><circle cx="7" cy="18.5" r="2"/><circle cx="17" cy="8.5" r="2"/><path d="M7 7.5v9M17 10.5c0 4-10 2.5-10 6"/></svg>',
};
// Each message has Copy (its whole text, as written: markdown for Pi's replies) and Fork, shown on hover.
const messageText = new WeakMap();
function messageActions(article, text, forkTitle) {
  messageText.set(article, text);
  if (article.querySelector('.message-actions')) return;
  const actions = document.createElement('div');
  actions.className = 'message-actions';
  const button = (className, title, icon) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = className; b.title = title; b.setAttribute('aria-label', title);
    b.innerHTML = icon; // fixed markup from this file, never message text
    return b;
  };
  actions.append(button('copy-button', 'Copy message', icons.copy), button('fork-button', forkTitle, icons.fork));
  article.append(actions);
}
transcripts.addEventListener('click', async event => {
  const fork = event.target.closest('.fork-button');
  if (fork && active) return forkFromMessage(active, fork.closest('.message'));
  const copy = event.target.closest('.copy-button');
  if (!copy) return;
  const show = (icon, title, state) => { copy.innerHTML = icon; copy.title = title; copy.setAttribute('aria-label', title); copy.dataset.state = state; };
  try {
    await pi.copyText(messageText.get(copy.closest('.message')) ?? '');
    show(icons.copied, 'Copied', 'copied');
  } catch { show(icons.copy, 'Could not copy', 'failed'); }
  clearTimeout(copy.resetTimer);
  copy.resetTimer = setTimeout(() => show(icons.copy, 'Copy message', ''), 1500);
});

const fmt = n => (n ?? 0).toLocaleString();

async function runBuiltin(name, args, chat = active) {
  const call = (type, params) => rpc(type, params, chat);
  const say = message => notice(message, chat), fail = message => error(message, chat);
  switch (name) {
    case 'new': return $('new').click();
    case 'model': {
      let provider, modelId;
      if (args) [provider, modelId] = [args.slice(0, args.indexOf('/')), args.slice(args.indexOf('/') + 1)];
      else {
        const { models } = await call('get_available_models');
        const labels = models.map(m => m.provider + '/' + m.id + (m.name && m.name !== m.id ? ' · ' + m.name : ''));
        const picked = await choose('Select a model', labels);
        if (picked == null) return;
        ({ provider, id: modelId } = models[labels.indexOf(picked)]);
      }
      if (!provider || !modelId) return fail('Usage: /model provider/model');
      const model = await setModel(chat, provider, modelId);
      return say('Model set to ' + (model.name ?? model.id) + '.');
    }
    case 'thinking': {
      const level = args || await choose('Thinking level', (await call('get_available_thinking_levels')).levels);
      if (level == null) return;
      await setThinking(chat, level);
      return say('Thinking level set to ' + level + '.');
    }
    case 'compact': {
      chat.busy = true; controls();
      if (chat === active) $('status').textContent = 'Compacting…';
      try {
        const d = await call('compact', args ? { customInstructions: args } : {});
        return say('Compacted the conversation' + (d?.tokensBefore ? ': about ' + fmt(d.tokensBefore) + ' → ' + fmt(d.estimatedTokensAfter) + ' tokens.' : '.'));
      } finally { chat.busy = false; controls(); refreshStats(chat); }
    }
    case 'name':
      if (!args) return say('Session name: ' + ((await call('get_state')).sessionName ?? 'not set'));
      await call('set_session_name', { name: args });
      refreshHistory();
      return say('Session renamed to ' + args + '.');
    case 'session': {
      const s = await call('get_session_stats');
      const lines = [
        'Session ' + (s.sessionId ?? ''),
        s.sessionFile && 'File: ' + s.sessionFile,
        'Messages: ' + fmt(s.userMessages) + ' from you, ' + fmt(s.assistantMessages) + ' replies, ' + fmt(s.toolCalls) + ' tool calls',
        'Tokens: ' + fmt(s.tokens?.input) + ' in, ' + fmt(s.tokens?.output) + ' out, ' + fmt(s.tokens?.cacheRead) + ' cache read, ' + fmt(s.tokens?.total) + ' total',
        s.cost != null && 'Cost: $' + s.cost.toFixed(4),
        s.contextUsage?.tokens != null && 'Context: ' + fmt(s.contextUsage.tokens) + ' of ' + fmt(s.contextUsage.contextWindow) + ' tokens (' + Math.round(s.contextUsage.percent) + '%)',
      ];
      return say(lines.filter(Boolean).join('\n'));
    }
    case 'fork': {
      const { messages } = await call('get_fork_messages');
      if (!messages.length) return say('There are no earlier messages to fork from.');
      let target = messages[Number(args) - 1];
      if (args && !target) return fail('Usage: /fork [message number from 1 to ' + messages.length + ']');
      if (!target) {
        const labels = messages.map((m, i) => (i + 1) + '. ' + m.text.replace(/\s+/g, ' ').slice(0, 90));
        const picked = await choose('Fork from which message?', labels);
        if (picked == null) return;
        target = messages[labels.indexOf(picked)];
      }
      return forkAt(chat, target);
    }
    case 'clone': {
      const result = await call('clone');
      if (result?.cancelled) return say('Clone cancelled.');
      await reloadTranscript(chat);
      await syncState(chat);
      return say('Cloned into a new session.');
    }
    case 'copy': {
      const { text } = await call('get_last_assistant_text');
      if (!text) return say('There is no reply to copy yet.');
      await pi.copyText(text);
      return say('Copied the last reply.');
    }
    case 'export': {
      const { path } = await call('export_html', args ? { outputPath: args } : {});
      return say('Exported the session to ' + path);
    }
  }
}

// Images picked with + travel with the next prompt; other files go into the text as @path references.
let attachments = [];
function renderAttachments() {
  const box = $('attachments');
  box.replaceChildren(...attachments.map((file, i) => {
    const chip = document.createElement('div');
    chip.className = 'attachment';
    const img = document.createElement('img');
    img.src = 'data:' + file.mimeType + ';base64,' + file.data; img.alt = '';
    const name = document.createElement('span'); name.textContent = file.name; name.title = file.name;
    const remove = document.createElement('button');
    remove.type = 'button'; remove.textContent = '×'; remove.setAttribute('aria-label', 'Remove ' + file.name);
    remove.onclick = () => { attachments.splice(i, 1); renderAttachments(); prompt.focus(); };
    chip.append(img, name, remove);
    return chip;
  }));
  box.hidden = !attachments.length;
}
function insertAtCaret(text) {
  const start = prompt.selectionStart, end = prompt.selectionEnd, before = prompt.value.slice(0, start);
  const insert = (before && !/\s$/.test(before) ? ' ' : '') + text;
  prompt.setRangeText(insert, start, end, 'end');
}
$('attach').onclick = async () => {
  try {
    for (const file of await pi.pickFiles()) {
      if (file.kind === 'image') attachments.push(file);
      else insertAtCaret('@' + (/\s/.test(file.path) ? '"' + file.path + '"' : file.path) + ' ');
    }
  } catch (err) { error(err.message ?? String(err)); }
  renderAttachments(); prompt.focus();
};

$('composer').addEventListener('submit', async event => {
  event.preventDefault();
  const message = prompt.value;
  if ((!message.trim() && !attachments.length) || $('send').disabled || $('send').classList.contains('stop')) return;
  hideMenu();
  const command = /^\/([\w:.-]+)(?:\s+([\s\S]*))?$/.exec(message.trim());
  if (command) {
    const [, name, args = ''] = command;
    if (builtins.some(c => c.name === name)) {
      prompt.value = '';
      const chat = active;
      try { await runBuiltin(name, args.trim(), chat); } catch (err) { error(err.message ?? String(err), chat); }
      return;
    }
    if (terminalOnly.some(c => c.name === name) && !piCommands.some(c => c.name === name)) {
      return error('/' + name + ' needs Pi\'s terminal interface. Run pi in a terminal and use /' + name + ' there.');
    }
    if (piCommands.length && !piCommands.some(c => c.name === name)) {
      return error('Unknown command /' + name + '. Type / to see the commands Pi offers here.');
    }
  }
  const chat = active, sent = attachments;
  if (sent.length && chat.model?.input && !chat.model.input.includes('image')) {
    return error((chat.model.name ?? chat.model.id) + " can't read images. Switch with /model or remove the images.");
  }
  chat.busy = true;
  chat.title ||= message.replace(/\s+/g, ' ').trim().slice(0, 120);
  controls();
  prompt.value = '';
  attachments = []; renderAttachments();
  try { await pi.prompt(chat.id, message, sent.map(({ data, mimeType }) => ({ type: 'image', data, mimeType }))); } catch (err) {
    if (chat === active) {
      if (!prompt.value) prompt.value = message;
      if (!attachments.length) { attachments = sent; renderAttachments(); }
    }
    chat.busy = false;
    controls();
    error(err.message, chat);
  }
});
const menu = $('command-menu');
function hideMenu() { menu.hidden = true; menuItems = []; prompt.removeAttribute('aria-activedescendant'); }
// Loads a suggestion list once, then redraws the menu if it still applies.
function cached(key, load) {
  if (argCache.has(key)) return argCache.get(key);
  argCache.set(key, null);
  load().then(value => { argCache.set(key, value); updateMenu(); }).catch(() => argCache.delete(key));
  return null;
}
const rank = (items, query, key) => {
  const q = query.toLowerCase();
  return [...items.filter(i => key(i).toLowerCase().startsWith(q)), ...items.filter(i => !key(i).toLowerCase().startsWith(q) && key(i).toLowerCase().includes(q))];
};
// Each suggestion has a label, description, source and the full text it puts in the box.
function suggestions() {
  const text = prompt.value, caret = prompt.selectionStart;
  let match = /^\/([\w:.-]*)$/.exec(text);
  if (match) {
    const all = [...builtins, ...piCommands, ...terminalOnly].filter((c, i, list) => list.findIndex(o => o.name === c.name) === i);
    return rank(all, match[1], c => c.name).map(c => ({ label: '/' + c.name, description: (c.hint ? c.hint + '  ' : '') + (c.description ?? ''), source: c.source, value: '/' + c.name + ' ' }));
  }
  match = /^\/(model|thinking|fork)\s+(\S*)$/.exec(text);
  if (match) {
    const [, command, query] = match;
    if (command === 'model') {
      const models = cached('model', async () => (await rpc('get_available_models')).models) ?? [];
      return rank(models, query, m => m.provider + '/' + m.id + ' ' + (m.name ?? '')).map(m => {
        const current = active.model && m.provider === active.model.provider && m.id === active.model.id;
        return { label: m.provider + '/' + m.id, description: (m.name ?? '') + (current ? ' · current' : ''), source: m.reasoning ? 'reasoning' : '', value: '/model ' + m.provider + '/' + m.id };
      });
    }
    if (command === 'thinking') {
      const levels = cached('thinking', async () => (await rpc('get_available_thinking_levels')).levels) ?? [];
      return rank(levels, query, l => l).map(l => ({ label: l, description: l === active.thinking ? 'current' : '', source: '', value: '/thinking ' + l }));
    }
    const messages = cached('fork', async () => (await rpc('get_fork_messages')).messages) ?? [];
    return rank(messages.map((m, i) => ({ n: String(i + 1), text: m.text.replace(/\s+/g, ' ') })), query, m => m.n + ' ' + m.text)
      .map(m => ({ label: m.n, description: m.text, source: '', value: '/fork ' + m.n }));
  }
  // @ file references anywhere in the message, completed at the caret.
  match = /(?:^|\s)@([^\s@]*)$/.exec(text.slice(0, caret));
  if (match) {
    const files = cached('files', () => pi.files()) ?? [];
    const start = caret - match[1].length;
    return rank(files, match[1], f => f).slice(0, 200).map(f => ({ label: '@' + f, description: '', source: f.endsWith('/') ? 'folder' : 'file',
      value: text.slice(0, start) + f + (f.endsWith('/') ? '' : ' ') + text.slice(caret), caret: start + f.length + (f.endsWith('/') ? 0 : 1) }));
  }
  return [];
}
function updateMenu() {
  menuItems = suggestions();
  if (!menuItems.length) return hideMenu();
  menuIndex = Math.min(menuIndex, menuItems.length - 1);
  menu.replaceChildren(...menuItems.map((c, i) => {
    const li = document.createElement('li');
    li.id = 'command-' + i; li.role = 'option';
    li.setAttribute('aria-selected', i === menuIndex);
    const name = document.createElement('span'); name.className = 'command-name'; name.textContent = c.label;
    const desc = document.createElement('span'); desc.className = 'command-desc'; desc.textContent = c.description;
    const src = document.createElement('span'); src.className = 'command-source'; src.textContent = c.source;
    li.append(name, desc, src);
    li.onmousedown = e => { e.preventDefault(); pick(i); };
    return li;
  }));
  menu.hidden = false;
  prompt.setAttribute('aria-activedescendant', 'command-' + menuIndex);
  menu.children[menuIndex].scrollIntoView({ block: 'nearest' });
}
function pick(i) {
  const { value, caret = value.length } = menuItems[i];
  prompt.value = value;
  prompt.setSelectionRange(caret, caret);
  prompt.focus();
  menuIndex = 0;
  updateMenu(); // Show argument or subfolder suggestions straight away.
}
prompt.addEventListener('input', () => { menuIndex = 0; updateMenu(); });
prompt.addEventListener('click', () => { menuIndex = 0; updateMenu(); });
prompt.addEventListener('blur', hideMenu);
prompt.addEventListener('keydown', event => {
  if (!menu.hidden && menuItems.length) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      menuIndex = (menuIndex + (event.key === 'ArrowDown' ? 1 : -1) + menuItems.length) % menuItems.length;
      return updateMenu();
    }
    if (event.key === 'Escape') { event.preventDefault(); return hideMenu(); }
    if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey && !event.isComposing && prompt.value !== menuItems[menuIndex].value)) {
      event.preventDefault();
      return pick(menuIndex);
    }
  }
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    $('composer').requestSubmit();
  }
});
$('send').onclick = async () => {
  if (!$('send').classList.contains('stop')) return; // a submit button: the form sends
  $('send').disabled = true;
  const chat = active;
  try { await pi.abort(chat.id); } catch (err) { controls(); error(err.message, chat); }
};
$('folder').onclick = async () => {
  try { await pi.folder(); } catch (err) { error(err.message); }
};
// A new chat takes over the Pi of the one you leave when that is idle; one still working keeps its own.
$('new').onclick = () => {
  showView(null);
  if (active && !active.busy && !active.opening && !active.el.childElementCount) return prompt.focus(); // already on an empty chat
  activate(createChat({ from: active, fresh: true }));
};

// Rename the chat in place: click its name in the top bar, Enter saves, Escape cancels.
$('rename').onclick = () => {
  const input = $('title-input');
  input.value = $('chat-title').textContent;
  $('rename').hidden = true; input.hidden = false;
  input.focus(); input.select();
  const chat = active;
  let finished = false;
  const finish = async save => {
    if (finished) return;
    finished = true;
    const name = input.value.replace(/\s+/g, ' ').trim();
    input.hidden = true; $('rename').hidden = false;
    input.onkeydown = input.onblur = null;
    if (!save || !name || name === $('chat-title').textContent) return;
    try {
      await rpc('set_session_name', { name }, chat);
      chat.title = name; // names a chat that has no saved session yet
      await refreshHistory();
    } catch (err) { error(err.message ?? String(err), chat); }
  };
  input.onkeydown = event => {
    if (event.key === 'Enter') { event.preventDefault(); finish(true); }
    else if (event.key === 'Escape') { event.preventDefault(); finish(false); }
  };
  input.onblur = () => finish(true);
};

// Packages: what Pi loads for you, each extension, skill and prompt switchable, and the catalog to add more.
// The sidebar's Packages and Usage open in place of the chat; picking a chat or New chat goes back.
let view = null, installed, catalogQuery;
const viewTitles = { packages: 'Packages', usage: 'Usage' };
function showView(name) {
  if (view === name) return;
  view = name;
  for (const other of Object.keys(viewTitles)) {
    $(other).hidden = other !== name;
    $(other + '-nav').classList.toggle('active', other === name);
  }
  $('scroll').hidden = $('composer').parentElement.hidden = !!name;
  if (name === 'packages') { loadInstalled(); if ($('catalog').hidden) $('installed-filter').focus(); }
  if (name === 'usage') loadUsage();
  renderHistory();
}
$('packages-nav').onclick = () => showView('packages');
$('usage-nav').onclick = () => showView('usage');
function packageTab(name) {
  for (const tab of ['installed', 'catalog']) {
    $(tab).hidden = tab !== name;
    $('tab-' + tab).setAttribute('aria-selected', String(tab === name));
  }
  if (name === 'catalog' && catalogQuery === undefined) searchCatalog('');
  (name === 'catalog' ? $('catalog-query') : $('installed-filter')).focus();
}
$('tab-installed').onclick = () => packageTab('installed');
$('tab-catalog').onclick = () => packageTab('catalog');
function packageStatus(text, isError = false) {
  $('packages-status').textContent = text.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  $('packages-status').classList.toggle('error', isError);
}
// Runs one package change at a time, with the buttons that start one disabled meanwhile.
let packageBusy = false;
async function packageTask(label, task) {
  if (packageBusy) return;
  packageBusy = true;
  document.querySelectorAll('#packages button, #packages input[type="checkbox"]').forEach(el => { if (!el.closest('[role="tablist"]')) el.disabled = true; });
  packageStatus(label);
  try { await task(); }
  catch (err) { packageStatus(err.message ?? String(err), true); }
  finally {
    packageBusy = false;
    document.querySelectorAll('#packages button, #packages input[type="checkbox"]').forEach(el => { el.disabled = false; });
  }
}
async function loadInstalled() {
  try { installed = await pi.packages(); renderInstalled(); renderCatalog(); }
  catch (err) { packageStatus(err.message ?? String(err), true); }
}
const kinds = { extensions: 'Extensions', skills: 'Skills', prompts: 'Prompts' };
// A skill is named by its folder, a prompt by its /command, an extension by its file in the package.
function resourceName(type, resource) {
  const parts = resource.path.split(/[\\/]/);
  if (type === 'skills') return parts.at(-1) === 'SKILL.md' ? parts.at(-2) : parts.at(-1).replace(/\.md$/, '');
  if (type === 'prompts') return '/' + parts.at(-1).replace(/\.md$/, '');
  return resource.baseDir && resource.path.startsWith(resource.baseDir) ? resource.path.slice(resource.baseDir.length + 1) : parts.at(-1);
}
const packageLabel = source => source.replace(/^npm:/, '');
function renderInstalled() {
  if (!installed) return;
  const filter = $('installed-filter').value.trim().toLowerCase();
  const groups = installed.packages.map(pkg => ({ pkg, title: packageLabel(pkg.source), resources: [] }));
  const own = { title: 'Your own files', note: installed.agentDir, resources: [] };
  for (const type of Object.keys(kinds)) {
    for (const resource of installed.resources[type] ?? []) {
      const group = resource.origin === 'package' ? groups.find(g => g.pkg.source === resource.source) : own;
      group?.resources.push({ type, resource, name: resourceName(type, resource) });
    }
  }
  if (own.resources.length) groups.push(own);
  const cards = groups.map(group => {
    const matches = !filter || group.title.toLowerCase().includes(filter);
    const shown = matches ? group.resources : group.resources.filter(r => r.name.toLowerCase().includes(filter));
    if (!matches && !shown.length) return null;
    const card = document.createElement('article');
    card.className = 'package-card';
    const head = document.createElement('div'); head.className = 'package-card-head';
    const h2 = document.createElement('h2'); h2.textContent = group.title; h2.title = group.pkg?.source ?? group.note;
    head.append(h2);
    const folder = group.pkg?.installedPath ?? group.note;
    if (folder) {
      const show = document.createElement('button'); show.type = 'button'; show.textContent = 'Show folder';
      show.onclick = () => pi.showPackagePath(folder).catch(err => packageStatus(err.message, true));
      head.append(show);
    }
    if (group.pkg) {
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'remove'; remove.textContent = 'Remove';
      remove.onclick = () => {
        if (!confirm('Remove ' + group.title + '? Pi uninstalls it and stops loading its extensions, skills and prompts.')) return;
        packageTask('Removing ' + group.title + '…', async () => {
          // Pi saves a local package's path relative to its settings file, and removes it by its full path.
          const local = /^[./~]/.test(group.pkg.source) && group.pkg.installedPath;
          await pi.removePackage(local || group.pkg.source);
          await loadInstalled();
          packageStatus('Removed ' + group.title + '. Chats you start next go without it.');
        });
      };
      head.append(remove);
    }
    card.append(head);
    const failure = installed.failures.find(f => f.source === group.pkg?.source);
    if (failure) { const p = document.createElement('p'); p.className = 'packages-status error'; p.textContent = failure.message; card.append(p); }
    if (!group.resources.length && !failure) {
      const p = document.createElement('p'); p.className = 'package-empty'; p.textContent = 'No extensions, skills or prompts.'; card.append(p);
    }
    for (const type of Object.keys(kinds)) {
      const items = shown.filter(r => r.type === type);
      if (!items.length) continue;
      const kind = document.createElement('div'); kind.className = 'resource-kind'; kind.textContent = kinds[type];
      card.append(kind);
      for (const { resource, name } of items) {
        const label = document.createElement('label');
        label.className = 'resource' + (resource.enabled ? '' : ' off');
        label.title = resource.path;
        const box = document.createElement('input'); box.type = 'checkbox'; box.checked = resource.enabled; box.disabled = packageBusy;
        box.onchange = () => packageTask((box.checked ? 'Turning on ' : 'Turning off ') + name + '…', async () => {
          await pi.togglePackageResource(type, resource.path, box.checked);
          await loadInstalled();
          packageStatus((box.checked ? 'Turned on ' : 'Turned off ') + name + ' for chats you start next.');
        }).then(() => { if (box.isConnected) box.checked = resource.enabled; });
        const text = document.createElement('span'); text.className = 'resource-name'; text.textContent = name;
        label.append(box, text);
        card.append(label);
      }
    }
    return card;
  }).filter(Boolean);
  if (!cards.length) {
    const p = document.createElement('p'); p.className = 'package-empty';
    p.textContent = filter ? 'Nothing installed matches “' + filter + '”.' : 'Nothing installed yet. Find packages in the Catalog.';
    cards.push(p);
  }
  $('installed-list').replaceChildren(...cards);
}
$('installed-filter').oninput = renderInstalled;
// The catalog: npm packages marked pi-package, the same list pi.dev/packages shows. Popular ones until you search.
let catalog = [];
async function searchCatalog(query) {
  catalogQuery = query;
  packageStatus(query ? 'Searching for “' + query + '”…' : 'Loading popular packages…');
  try {
    const found = await pi.searchPackages(query);
    if (catalogQuery !== query) return;
    catalog = found;
    renderCatalog();
    packageStatus(found.length ? '' : 'No packages match “' + query + '”.');
  } catch (err) { if (catalogQuery === query) packageStatus(err.message ?? String(err), true); }
}
const isInstalled = name => installed?.packages.some(pkg => pkg.source === 'npm:' + name || pkg.source.startsWith('npm:' + name + '@'));
async function installSource(source, label = source) {
  await packageTask('Installing ' + label + '… (npm can take a minute)', async () => {
    await pi.installPackage(source);
    await loadInstalled();
    packageStatus('Installed ' + label + '. Chats you start next load it.');
  });
}
function renderCatalog() {
  $('catalog-list').replaceChildren(...catalog.map(pkg => {
    const li = document.createElement('li'); li.className = 'catalog-item';
    const h2 = document.createElement('h2');
    const link = document.createElement('button'); link.type = 'button'; link.textContent = pkg.name; link.title = 'Open ' + pkg.url;
    link.onclick = () => pi.openExternal(pkg.url).catch(err => packageStatus(err.message, true));
    h2.append(link);
    const description = document.createElement('p'); description.textContent = pkg.description;
    const meta = document.createElement('p'); meta.className = 'catalog-meta';
    meta.textContent = 'v' + pkg.version + ' · ' + pkg.downloads.toLocaleString() + ' downloads a week';
    let action;
    if (isInstalled(pkg.name)) { action = document.createElement('span'); action.className = 'installed'; action.textContent = 'Installed'; }
    else {
      action = document.createElement('button'); action.type = 'button'; action.className = 'install'; action.textContent = 'Install'; action.disabled = packageBusy;
      action.onclick = () => {
        if (confirm('Install ' + pkg.name + '? Packages run code on your computer, so install ones you trust.')) installSource('npm:' + pkg.name, pkg.name);
      };
    }
    li.append(h2, action, description, meta);
    return li;
  }));
}
$('catalog-search').onsubmit = event => { event.preventDefault(); searchCatalog($('catalog-query').value.trim()); };
$('source-install').onsubmit = event => {
  event.preventDefault();
  const source = $('source').value.trim();
  if (!source) return $('source').focus();
  installSource(source).then(() => { if (!$('packages-status').classList.contains('error')) $('source').value = ''; });
};

// Usage: what your Pi sessions cost, added up from the cost Pi saved with each reply (see main.cjs).
let usage, usageRange = '30d';
const dayMs = 86_400_000;
const startOfDay = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
async function loadUsage() {
  $('usage-status').textContent = usage ? '' : 'Adding up your sessions…';
  try { usage = await pi.usage(); renderUsage(); }
  catch (err) { $('usage-status').textContent = (err.message ?? String(err)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''); }
}
for (const button of document.querySelectorAll('#usage-ranges button')) {
  button.onclick = () => { usageRange = button.dataset.range; renderUsage(); };
}
$('usage-refresh').onclick = loadUsage;
const tokens = n => n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : short(n);
function usageTable(title, head, rows) {
  const section = document.createElement('section');
  const h2 = document.createElement('h2'); h2.textContent = title;
  const table = document.createElement('table'); table.className = 'usage-table';
  const tr = document.createElement('tr');
  const numeric = i => rows.length && typeof rows[0][i] === 'string' && /^[$\d–]/.test(rows[0][i]);
  head.forEach((text, i) => { const th = document.createElement('th'); th.textContent = text; if (numeric(i)) th.className = 'num'; tr.append(th); });
  table.append(tr);
  for (const row of rows) {
    const tr = document.createElement('tr');
    for (const cell of row) {
      const td = document.createElement('td');
      if (cell instanceof Node) td.append(cell); else { td.textContent = cell; if (/^[$\d–]/.test(cell)) td.className = 'num'; }
      tr.append(td);
    }
    table.append(tr);
  }
  if (!rows.length) { const p = document.createElement('p'); p.className = 'package-empty'; p.textContent = 'Nothing in this period.'; section.append(h2, p); }
  else section.append(h2, table);
  return section;
}
function renderUsage() {
  if (!usage) return;
  for (const button of document.querySelectorAll('#usage-ranges button')) button.setAttribute('aria-selected', String(button.dataset.range === usageRange));
  const now = Date.now(), today = startOfDay(now);
  const first = usage.replies.reduce((min, r) => Math.min(min, r[0] || min), now);
  const from = { today, '7d': today - 6 * dayMs, '30d': today - 29 * dayMs, all: startOfDay(first) }[usageRange];
  const replies = usage.replies.filter(r => r[0] >= from);
  const sum = i => replies.reduce((total, r) => total + (r[i] ?? 0), 0);
  const cost = sum(1), unknown = replies.filter(r => r[1] == null).length;
  $('usage-status').textContent = unknown ? fmt(unknown) + (unknown === 1 ? ' reply has' : ' replies have') + ' no known cost (the provider did not report one) and count as $0.' : '';
  // Headline numbers.
  const tiles = [
    ['Cost', money(cost)],
    ['Replies', fmt(replies.length)],
    ['Tokens in', tokens(sum(2))],
    ['Tokens out', tokens(sum(3))],
    ['Cache read', tokens(sum(4))],
  ];
  $('usage-tiles').replaceChildren(...tiles.map(([label, value]) => {
    const tile = document.createElement('div'); tile.className = 'usage-tile';
    const v = document.createElement('strong'); v.textContent = value;
    const l = document.createElement('span'); l.textContent = label;
    tile.append(v, l);
    return tile;
  }));
  // Cost over time: hours for today, days otherwise (weeks past 120 days), one bar each.
  const step = usageRange === 'today' ? 3_600_000 : (now - from) / dayMs > 120 ? 7 * dayMs : dayMs;
  const count = Math.max(1, Math.ceil((usageRange === 'today' ? today + dayMs - from : now - from + 1) / step));
  const buckets = Array.from({ length: count }, (_, i) => ({ start: from + i * step, cost: 0, replies: 0 }));
  for (const r of replies) { const b = buckets[Math.min(count - 1, Math.floor((r[0] - from) / step))]; b.cost += r[1] ?? 0; b.replies++; }
  const max = Math.max(...buckets.map(b => b.cost), 0);
  const when = b => step === 3_600_000 ? new Date(b.start).toLocaleTimeString([], { hour: 'numeric' })
    : (step > dayMs ? 'Week of ' : '') + new Date(b.start).toLocaleDateString([], { month: 'short', day: 'numeric' });
  const chart = $('usage-chart');
  chart.replaceChildren(...buckets.map(b => {
    const bar = document.createElement('div'); bar.className = 'usage-bar';
    bar.style.setProperty('--h', (max ? b.cost / max * 100 : 0) + '%');
    bar.dataset.label = when(b) + ' · ' + money(b.cost) + ' · ' + fmt(b.replies) + (b.replies === 1 ? ' reply' : ' replies');
    bar.setAttribute('aria-label', bar.dataset.label);
    bar.onmouseenter = () => { $('usage-readout').textContent = bar.dataset.label; };
    return bar;
  }));
  chart.onmouseleave = () => { $('usage-readout').textContent = max ? 'Highest: ' + money(max) + ' · hover a bar for its day' : 'No cost in this period'; };
  chart.onmouseleave();
  $('usage-axis').replaceChildren(...[buckets[0], buckets[count - 1]].map(b => { const s = document.createElement('span'); s.textContent = when(b); return s; }));
  // By model, by folder, and the chats that cost most (a chat's subagent runs count toward it).
  const group = key => {
    const totals = new Map();
    for (const r of replies) { const k = key(r); const t = totals.get(k) ?? { cost: 0, replies: 0, tokens: 0 }; t.cost += r[1] ?? 0; t.replies++; t.tokens += r[2] + r[3]; totals.set(k, t); }
    return [...totals].sort((a, b) => b[1].cost - a[1].cost);
  };
  const owner = i => { const s = usage.sessions[i]; return s.parent ? usage.sessions.findIndex(p => p.path === s.parent) : i; };
  const share = c => cost ? Math.round(c / cost * 100) + '%' : '–';
  const home = /^\/(?:home|Users)\/[^/]+/;
  // Pi records some models as provider/provider/model; show each once as provider/model.
  const models = group(r => usage.models[r[6]].replace(/^([^/]+)\/\1\//, '$1/')).map(([m, t]) => [m, money(t.cost), share(t.cost), fmt(t.replies), tokens(t.tokens)]);
  const folders = group(r => usage.sessions[r[7]].cwd ?? 'Unknown').slice(0, 12).map(([cwd, t]) => [cwd.replace(home, '~'), money(t.cost), share(t.cost), fmt(t.replies)]);
  const top = group(r => owner(r[7])).slice(0, 10).map(([i, t]) => {
    const s = usage.sessions[i] ?? {};
    const open = document.createElement('button'); open.type = 'button'; open.className = 'usage-open'; open.textContent = s.label ?? 'Unknown';
    open.title = 'Open this chat · ' + (s.cwd ?? '');
    open.disabled = !s.path || i < 0;
    open.onclick = () => openUsageChat(s.path);
    return [open, (s.cwd ?? '').replace(home, '~'), money(t.cost), fmt(t.replies)];
  });
  $('usage-tables').replaceChildren(
    usageTable('By model', ['Model', 'Cost', 'Share', 'Replies', 'Tokens'], models),
    usageTable('By folder', ['Folder', 'Cost', 'Share', 'Replies'], folders),
    usageTable('Chats that cost most', ['Chat', 'Folder', 'Cost', 'Replies'], top));
}
// Opens a chat from the Usage tab, switching folders first if it belongs to another one.
async function openUsageChat(path) {
  if ([...chats.values()].some(c => c.busy)) return $('usage-status').textContent = 'Wait for running chats to finish before opening a chat from another folder.';
  try {
    const { cwd, switched } = await pi.openSessionFile(path);
    if (switched) for (let i = 0; i < 100 && $('cwd').textContent !== cwd; i++) await new Promise(resolve => setTimeout(resolve, 20));
    const open = [...chats.values()].find(c => c.sessionFile === path);
    if (open) activate(open); else await openSaved(path);
  } catch (err) { $('usage-status').textContent = (err.message ?? String(err)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''); }
}

// The sidebar: hidden or shown (Ctrl+B or the panel buttons) and its width, both kept for next time.
const sideMin = 200, sideMax = 520, sideDefault = 280;
function setSideWidth(width, save = true) {
  width = Math.round(Math.min(sideMax, Math.max(sideMin, width)));
  document.body.style.setProperty('--side-width', width + 'px');
  $('side-resize').setAttribute('aria-valuenow', String(width));
  if (save) localStorage.setItem('sideWidth', String(width));
}
const narrow = matchMedia('(max-width: 700px)');
function setSideCollapsed(collapsed) {
  document.body.classList.toggle('side-collapsed', collapsed);
  $('expand').hidden = !collapsed && !narrow.matches;
  localStorage.setItem('sideCollapsed', collapsed ? '1' : '');
}
setSideWidth(Number(localStorage.getItem('sideWidth')) || sideDefault, false);
setSideCollapsed(!!localStorage.getItem('sideCollapsed'));
$('side-resize').setAttribute('aria-valuemin', String(sideMin));
$('side-resize').setAttribute('aria-valuemax', String(sideMax));
// On a phone the sidebar is a drawer over the chat instead: the same buttons open and close it.
const setDrawer = open => document.body.classList.toggle('side-open', open);
function fitSidebar() {
  if (narrow.matches) $('expand').hidden = false; else { setDrawer(false); $('expand').hidden = !document.body.classList.contains('side-collapsed'); }
}
narrow.addEventListener('change', fitSidebar);
fitSidebar();
$('collapse').onclick = () => { if (narrow.matches) return setDrawer(false); setSideCollapsed(true); $('expand').focus(); };
$('expand').onclick = () => { if (narrow.matches) return setDrawer(true); setSideCollapsed(false); $('collapse').focus(); };
$('side-backdrop').onclick = () => setDrawer(false);
// Picking a chat or a page from the drawer closes it.
$('sidebar').addEventListener('click', event => { if (narrow.matches && event.target.closest('.side-item, .nav-item')) setDrawer(false); });
if (pi.remote) {
  $('where').textContent = '· Server';
  $('disconnect').hidden = false;
  $('disconnect').onclick = () => { if (confirm('Disconnect from this server? You will need the access key to connect again.')) pi.disconnect(); };
}
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'b') {
    event.preventDefault();
    setSideCollapsed(!document.body.classList.contains('side-collapsed'));
  }
});
$('side-resize').addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  event.preventDefault();
  const handle = $('side-resize'), left = $('sidebar').getBoundingClientRect().left;
  handle.setPointerCapture(event.pointerId);
  document.body.classList.add('side-resizing');
  const move = e => setSideWidth(e.clientX - left, false);
  const up = e => {
    handle.removeEventListener('pointermove', move);
    handle.removeEventListener('pointerup', up);
    handle.removeEventListener('pointercancel', up);
    document.body.classList.remove('side-resizing');
    setSideWidth(e.clientX - left);
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', up);
  handle.addEventListener('pointercancel', up);
});
$('side-resize').addEventListener('dblclick', () => setSideWidth(sideDefault));
$('side-resize').addEventListener('keydown', event => {
  const step = { ArrowLeft: -16, ArrowRight: 16 }[event.key];
  if (!step) return;
  event.preventDefault();
  setSideWidth($('sidebar').getBoundingClientRect().width + step);
});

// Typing anywhere in a chat goes to the message box: a printable key (or a paste) outside any other field moves the
// focus there first, and the browser then delivers the key to it.
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.isComposing || view || dialog.open || !$('picker').hidden || prompt.disabled) return;
  const target = event.target;
  if (target === prompt || target.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
  const paste = (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'v';
  if (!paste && (event.ctrlKey || event.metaKey || event.altKey || [...event.key].length !== 1)) return;
  prompt.focus();
  prompt.setSelectionRange(prompt.value.length, prompt.value.length);
});

const dialog = $('extension-dialog');
const dialogs = [];
let activeDialog, dialogTimer;
function showDialog() {
  if (activeDialog) return;
  while (dialogs[0]?.deadline <= Date.now()) dialogs.shift();
  const request = dialogs.shift();
  if (!request) return;
  const { method, title, message, options, placeholder, prefill, deadline } = request;
  const field = method === 'select' ? document.createElement('select')
    : method === 'editor' ? document.createElement('textarea')
    : method === 'input' ? document.createElement('input') : null;
  if (method === 'select') for (const option of options ?? []) field.add(new Option(option, option));
  if (field) {
    field.value = prefill ?? (method === 'select' ? field.options[0]?.value ?? '' : '');
    if (placeholder) field.placeholder = placeholder;
    field.setAttribute('aria-labelledby', 'dialog-title');
  }
  $('dialog-title').textContent = title || 'Pi needs your input';
  $('dialog-description').textContent = message ?? '';
  $('dialog-field').replaceChildren(...(field ? [field] : []));
  activeDialog = { request, field };
  dialog.returnValue = 'cancel';
  dialog.showModal();
  if (deadline) dialogTimer = setTimeout(() => dialog.close('expired'), Math.max(0, deadline - Date.now()));
}
dialog.addEventListener('close', () => {
  clearTimeout(dialogTimer);
  if (!activeDialog) return;
  const { request, field } = activeDialog;
  activeDialog = null;
  const value = dialog.returnValue === 'ok' ? field ? field.value : true : null;
  if (request.resolve) request.resolve(value);
  else if (dialog.returnValue !== 'expired') pi.reply(request.chatId, request.id, value).catch(err => error(err.message));
  showDialog();
});
function closeDialogs() { for (const d of dialogs.splice(0)) d.resolve?.(null); if (dialog.open) dialog.close('expired'); }

pi.onEvent(onEvent);
function onEvent(event) {
  if (event.type === 'texture_workspace') {
    // Main has stopped every chat's Pi; start over with one chat in the new folder.
    closeDialogs();
    for (const chat of chats.values()) chat.el.remove();
    chats.clear(); active = undefined;
    for (const request of pending.values()) request.reject(Error('Folder changed'));
    pending.clear();
    $('cwd').textContent = $('cwd').title = event.cwd;
    piCommands = []; argCache.clear(); hideMenu();
    sessions = []; unread.clear();
    prompt.value = ''; attachments = []; renderAttachments();
    startFolder();
    refreshHistory();
    return;
  }
  if (event.type === 'texture_resync') return void resync();
  if (event.type === 'texture_handoff') return setHandoff(event.text);
  if (event.type === 'texture_open_session') return void refreshHistory().then(() => openSaved(event.path));
  // Events carry the chat they belong to; the smoke test's synthetic events go to the chat in front.
  const chat = event.chatId ? chats.get(event.chatId) : active;
  if (!chat) return;
  switch (event.type) {
    case 'texture_offline':
      chat.ready = chat.busy = chat.opening = false;
      chat.resolveReady(false);
      controls();
      if (chat === active) $('status').textContent = 'Disconnected';
      error(event.message, chat);
      break;
    case 'response':
      if (pending.has(event.id)) {
        const { resolve, reject } = pending.get(event.id);
        pending.delete(event.id);
        if (event.success) resolve(event.data); else reject(Error(event.error));
        break;
      }
      if (!event.success) error(event.error, chat);
      if (event.command === 'get_state' && event.success) {
        // The chat's Pi has started.
        Object.assign(chat, { model: event.data.model, thinking: event.data.thinkingLevel, ready: true });
        if (!chat.opening) chat.sessionFile = event.data.sessionFile;
        chat.resolveReady(true);
        showModel(chat);
        if (chat === active) prompt.focus();
        controls();
        refreshStats(chat);
        if (!piCommands.length) rpc('get_commands', undefined, chat).then(data => { piCommands = data?.commands ?? []; }).catch(() => {});
      }
      if ((event.command === 'prompt' && (!event.success || event.data?.disposition === 'handled')) || event.command === 'abort') {
        chat.busy = false; controls();
      }
      break;
    case 'agent_start': chat.busy = true; controls(); refreshHistory(); break;
    case 'agent_settled':
      chat.busy = false;
      argCache.delete('files'); argCache.delete('fork');
      if (chat !== active) {
        if (chat.sessionFile) unread.add(chat.sessionFile);
        closeChat(chat);
      } else refreshStats(chat);
      controls(); refreshHistory();
      break;
    case 'message_start':
      if (event.message.role === 'user') {
        const body = item('You', 'user', chat);
        body.textContent = textOf(event.message.content);
        linkify(body);
        messageActions(body.parentElement, body.textContent, 'Start a new chat from here, with this message to edit');
        chat.title ||= body.textContent.replace(/\s+/g, ' ').trim().slice(0, 120);
        const images = Array.isArray(event.message.content) ? event.message.content.filter(b => b.type === 'image' && /^image\/(?:png|jpeg|gif|webp)$/.test(b.mimeType)) : [];
        if (images.length) {
          const row = document.createElement('div');
          row.className = 'message-images';
          for (const image of images) {
            const img = document.createElement('img');
            img.src = 'data:' + image.mimeType + ';base64,' + image.data; img.alt = 'Attached image';
            row.append(img);
          }
          body.append(row);
        }
      }
      if (event.message.role === 'assistant') chat.partial = { blocks: [], node: null };
      break;
    case 'message_update': {
      const delta = event.assistantMessageEvent;
      if (delta.type !== 'text_delta' && delta.type !== 'text_end') break;
      const partial = chat.partial ??= { blocks: [], node: null };
      partial.node ??= item('Pi', 'assistant', chat);
      if (chat === active) follow();
      partial.blocks[delta.contentIndex] = delta.type === 'text_end' ? delta.content : (partial.blocks[delta.contentIndex] ?? '') + delta.delta;
      partial.node.textContent = partial.blocks.filter(Boolean).join('\n\n');
      break;
    }
    case 'message_end': {
      if (event.message.role !== 'assistant') break;
      const text = textOf(event.message.content);
      if (chat === active) follow();
      const node = chat.partial?.node ?? (text ? item('Pi', 'assistant', chat) : null);
      if (text) rich(node, text);
      for (const embed of node?.querySelectorAll('html-render:not([data-loaded])') ?? []) {
        embed.dataset.loaded = 'true';
        artifactCard(embed);
      }
      if (node) {
        linkify(node);
        messageActions(node.parentElement, text, 'Start a new chat that continues after this reply');
      }
      chat.partial = null;
      if (event.message.errorMessage && event.message.stopReason !== 'aborted') error(event.message.errorMessage, chat);
      break;
    }
    case 'tool_execution_start': {
      const body = item('Tool · ' + event.toolName, 'tool', chat);
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      const pre = document.createElement('pre');
      summary.textContent = 'Running…';
      pre.textContent = JSON.stringify(event.args, null, 2) ?? '';
      details.append(summary, pre); body.append(details);
      chat.tools.set(event.toolCallId, { summary, pre });
      break;
    }
    case 'tool_execution_end': {
      const tool = chat.tools.get(event.toolCallId);
      if (!tool) break;
      tool.summary.textContent = event.isError ? 'Failed · view details' : 'Finished · view details';
      const result = textOf(event.result?.content);
      if (result) tool.pre.textContent += '\n\n' + result;
      if (tool.pre.textContent.length < 200_000) linkify(tool.pre);
      chat.tools.delete(event.toolCallId);
      break;
    }
    case 'extension_error': error(event.error, chat); break;
    case 'extension_ui_request':
      if (['select', 'confirm', 'input', 'editor'].includes(event.method)) {
        dialogs.push({ ...event, deadline: event.timeout ? Date.now() + event.timeout : undefined });
        showDialog();
      } else if (event.method === 'notify') piNotice(event.message, event.notifyType, chat);
      else if (event.method === 'set_editor_text') { if (chat === active) prompt.value = event.text ?? ''; else chat.draft = event.text ?? ''; }
      break;
  }
}
