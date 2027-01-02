const $ = id => document.getElementById(id);
// Theme switcher: instant on-the-fly switching with live preview and localStorage persistence.
const THEMES = [
  { id: 'texture', label: 'Texture', note: 'Dark', side: '#1f1e1d', swatch: ['#262624', '#d97757', '#ecebe6'] },
  { id: 'dracula', label: 'Dracula', note: 'Dark', side: '#21222c', swatch: ['#282a36', '#bd93f9', '#f8f8f2'] },
  { id: 'gruvbox-dark', label: 'Gruvbox Dark', note: 'Dark', side: '#1d2021', swatch: ['#282828', '#fe8019', '#ebdbb2'] },
  { id: 'gruvbox-light', label: 'Gruvbox Light', note: 'Light', side: '#f2e5bc', swatch: ['#fbf1c7', '#af3a03', '#3c3836'] },
  { id: 'github-dark', label: 'GitHub Dark', note: 'Dark', side: '#010409', swatch: ['#0d1117', '#58a6ff', '#e6edf3'] },
  { id: 'modus-vivendi', label: 'Modus Vivendi', note: 'Dark', side: '#1e1e1e', swatch: ['#000000', '#b6a0ff', '#ffffff'] },
  { id: 'modus-operandi', label: 'Modus Operandi', note: 'Light', side: '#f2f2f2', swatch: ['#ffffff', '#531ab6', '#000000'] },
  { id: 'nord', label: 'Nord', note: 'Dark', side: '#252a34', swatch: ['#2e3440', '#88c0d0', '#eceff4'] },
  { id: 'solarized-dark', label: 'Solarized Dark', note: 'Dark', side: '#00212b', swatch: ['#002b36', '#2aa198', '#cbd6d6'] },
  { id: 'solarized-light', label: 'Solarized Light', note: 'Light', side: '#f3ebd3', swatch: ['#fdf6e3', '#1b6fa8', '#3d4e54'] },
  { id: 'tokyo-night', label: 'Tokyo Night', note: 'Dark', side: '#16161e', swatch: ['#1a1b26', '#7aa2f7', '#c0caf5'] },
  { id: 'one-dark', label: 'One Dark', note: 'Dark', side: '#21252b', swatch: ['#282c34', '#61afef', '#d7dae0'] },
  { id: 'catppuccin-mocha', label: 'Catppuccin Mocha', note: 'Dark', side: '#181825', swatch: ['#1e1e2e', '#cba6f7', '#cdd6f4'] },
  { id: 'monokai', label: 'Monokai', note: 'Dark', side: '#1e1f1c', swatch: ['#272822', '#a6e22e', '#f8f8f2'] },
];
const themeById = id => THEMES.find(theme => theme.id === id) ?? THEMES[0];
let activeTheme = THEMES[0].id;
function applyTheme(id, { save = false } = {}) {
  const theme = themeById(id);
  document.documentElement.dataset.theme = theme.id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.side);
  window.pi?.setTheme?.(theme.side, theme.id);
  retintWidgets();
  if (save) {
    activeTheme = theme.id;
    try { localStorage.setItem('theme', theme.id); } catch {}
  }
}
activeTheme = themeById((() => { try { return localStorage.getItem('theme'); } catch { return null; } })()).id;
applyTheme(activeTheme);
// Settings lists every theme as a card with its colours, dark ones first; a click switches to it at once.
function renderThemes() {
  const list = document.getElementById('theme-list');
  if (!list) return;
  const card = theme => {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'theme-card'; button.dataset.theme = theme.id;
    button.setAttribute('aria-pressed', String(theme.id === activeTheme));
    const swatch = document.createElement('span'); swatch.className = 'theme-swatch'; swatch.setAttribute('aria-hidden', 'true');
    for (const color of theme.swatch) { const dot = document.createElement('i'); dot.style.background = color; swatch.append(dot); }
    const label = document.createElement('span'); label.className = 'theme-name'; label.textContent = theme.label;
    button.append(swatch, label);
    button.onclick = () => { applyTheme(theme.id, { save: true }); renderThemes(); };
    return button;
  };
  const group = (title, themes) => {
    const head = document.createElement('h3'); head.className = 'theme-group'; head.textContent = title;
    const grid = document.createElement('div'); grid.className = 'theme-grid'; grid.append(...themes.map(card));
    return [head, grid];
  };
  list.replaceChildren(...group('Dark', THEMES.filter(t => t.note !== 'Light')), ...group('Light', THEMES.filter(t => t.note === 'Light')));
}
// Keyboard shortcuts: each action's keys, which Settings lets you change (kept on this device). A shortcut is written
// as its modifiers and then the key, as in 'Mod+Shift+Q', where Mod is Ctrl (⌘ on a Mac). Keys are read by where they
// are on the keyboard (event.code), so a shortcut works the same in any keyboard layout.
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const SHORTCUTS = [
  { id: 'new', label: 'New chat', group: 'Chats', keys: 'Mod+N' },
  { id: 'folder', label: 'Open folder', group: 'Chats', keys: 'Mod+O' },
  { id: 'search', label: 'Search chats', group: 'Chats', keys: 'Mod+K' },
  { id: 'find', label: 'Search this chat', group: 'Chats', keys: 'Mod+F' },
  { id: 'reply', label: 'Reply to selected text', group: 'Chats', keys: 'Mod+Shift+Q' },
  { id: 'packages', label: 'Packages', group: 'Go to', keys: 'Mod+P' },
  { id: 'usage', label: 'Usage', group: 'Go to', keys: 'Mod+U' },
  { id: 'settings', label: 'Settings', group: 'Go to', keys: 'Mod+,' },
  { id: 'sidebar', label: 'Show or hide the sidebar', group: 'Window', keys: 'Mod+B' },
];
const shortcutDefaults = Object.fromEntries(SHORTCUTS.map(item => [item.id, item.keys]));
let shortcutKeys = { ...shortcutDefaults };
try {
  for (const [id, keys] of Object.entries(JSON.parse(localStorage.getItem('shortcuts') || '{}')))
    if (id in shortcutDefaults && typeof keys === 'string') shortcutKeys[id] = keys;
} catch {}
let recordingShortcut = null; // the action whose new keys Settings is waiting for
const namedCodes = { Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\',
  Minus: '-', Equal: '=', Backquote: '`', Space: 'Space', Enter: 'Enter', Backspace: 'Backspace', Delete: 'Delete', Tab: 'Tab',
  Escape: 'Escape', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Home: 'Home', End: 'End',
  PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert' };
const keyOf = event => {
  const code = event.code || '';
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^F\d{1,2}$/.test(code) || namedCodes[code]) return namedCodes[code] ?? code;
  return /^[a-z0-9]$/i.test(event.key ?? '') ? event.key.toUpperCase() : null; // no code (some on-screen keyboards)
};
// The pressed keys, written the way shortcuts are; null for a modifier alone or a key Texture can't name.
function comboOf(event) {
  const key = keyOf(event);
  return key && [(event.ctrlKey || event.metaKey) && 'Mod', event.altKey && 'Alt', event.shiftKey && 'Shift', key].filter(Boolean).join('+');
}
const shortcutIs = (event, id) => !recordingShortcut && !!shortcutKeys[id] && comboOf(event) === shortcutKeys[id];
const keyNames = { Mod: isMac ? '⌘' : 'Ctrl', Alt: isMac ? '⌥' : 'Alt', Shift: isMac ? '⇧' : 'Shift', Up: '↑', Down: '↓', Left: '←', Right: '→' };
const keyParts = keys => keys ? keys.split('+').map(part => keyNames[part] ?? part) : [];
const keysText = keys => keyParts(keys).join(isMac ? '' : '+');
const shortcutText = id => keysText(shortcutKeys[id]);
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
  { name: 'tree', description: 'Show this chat’s branches' },
  { name: 'clone', description: 'Duplicate the session at its current position' },
  { name: 'copy', description: 'Copy the last reply to the clipboard' },
  { name: 'export', description: 'Export the session as HTML', hint: '[path]' },
  { name: 'login', description: 'Sign in to a model provider', hint: '[provider]' },
  { name: 'logout', description: 'Sign out of a model provider' },
  { name: 'mcp', description: 'Connectors: the MCP servers Pi can use' },
].map(c => ({ ...c, source: 'texture' }));
// These need Pi's terminal interface, so Texture lists them and explains where to run them.
const terminalOnly = ['settings', 'scoped-models', 'resume', 'reload', 'import', 'share', 'bug', 'trust', 'llama', 'hotkeys', 'changelog', 'quit']
  .map(name => ({ name, description: 'Run this in the pi terminal app', source: 'terminal' }));
let piCommands = [];
window.lucide?.createIcons();

// On a touch screen the keyboard comes up only when you ask for it: the app focuses the message box for you (a chat
// opening, a server connecting) only where there is no on-screen keyboard to pop up, or it is up already.
const touchScreen = matchMedia('(pointer: coarse)');
// Whether a finger is down: a tap focuses what it lands on, and some handlers tell that apart from keyboard focus.
let touching = false;
addEventListener('pointerdown', event => { if (event.pointerType === 'touch') touching = true; }, true);
addEventListener('pointerup', () => { setTimeout(() => { touching = false; }); }, true);
addEventListener('pointercancel', () => { touching = false; }, true);
// A tap off the usage chart puts its picked day away (renderUsage sets how).
let usageUnpick = null;
addEventListener('pointerdown', event => {
  if (event.pointerType === 'touch' && !event.target.closest?.('.usage-chart-wrap')) usageUnpick?.();
}, true);
function focusPrompt() { if (!touchScreen.matches || document.activeElement === prompt) prompt.focus(); }
// A tap that only dismisses a popup (a picker, the chat's cost card) leaves the keyboard up: it does not take focus.
// The Android app's notifications (NotifyPlugin.java; see finishedPing). Null outside the app.
const androidNotify = (method, options) => window.Capacitor?.isNativePlatform?.() ? window.Capacitor.nativePromise?.('TextureNotify', method, options) : null;
const keepKeyboard = event => { if (touchScreen.matches && document.activeElement === prompt) event.preventDefault(); };
// Taps on root (or, with a selector, on what matches it inside root) leave a phone's keyboard up. Android can still
// take focus from the message box on the tap, which puts the keyboard away, so if it did, the box gets it straight back.
function keepsKeyboard(root, selector) {
  let typing = false;
  const hit = event => !selector || !!event.target.closest(selector);
  root.addEventListener('pointerdown', event => { typing = hit(event) && touchScreen.matches && document.activeElement === prompt; });
  root.addEventListener('mousedown', event => { if (hit(event)) keepKeyboard(event); });
  root.addEventListener('click', event => {
    if (typing && hit(event) && document.activeElement !== prompt) prompt.focus({ preventScroll: true });
    typing = false;
  });
}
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
  // Chart.js, D3 and topojson from a CDN come from Texture's own copies instead, put in by the backend (bundleWidget).
  for (const script of page.querySelectorAll('script[src]')) {
    const lib = bundledLibrary(script.getAttribute('src'));
    if (!lib) continue;
    const local = page.createElement('script');
    local.dataset.textureLib = lib;
    script.replaceWith(local);
  }
  // So do the map files a page fetches; a small stand-in for fetch answers with them.
  const maps = [...new Set([...source.matchAll(new RegExp(atlasPattern, 'g'))].map(m => m[1] + '/' + m[2]))].filter(key => bundledMaps.has(key));
  if (maps.length) {
    const shim = page.createElement('script');
    shim.textContent = atlasFetch;
    const data = maps.map(key => { const script = page.createElement('script'); script.dataset.textureData = key; return script; });
    page.head.prepend(...data, shim);
  }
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
  // Passes touches up to the chat, so the phone's sidebar swipe works over a preview; see the swiping code.
  const swipe = document.createElement('script');
  swipe.textContent = swipeScript;
  // Texture's thin scrollbars, in a grey that suits light and dark pages; first in <head>, so the page's own styles win.
  const scrollbars = document.createElement('style');
  scrollbars.textContent = '::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent}::-webkit-scrollbar-button{display:none;width:0;height:0}::-webkit-scrollbar-thumb{background:rgba(128,128,128,.45);background-clip:padding-box;border:3px solid transparent;border-radius:10px;min-height:36px}::-webkit-scrollbar-thumb:hover{background-color:rgba(128,128,128,.7)}';
  page.head.prepend(policy, scrollbars);
  page.head.append(sizer, swipe);
  return '<!doctype html>' + page.documentElement.outerHTML;
}
// Inside an HTML preview: tells the chat about each one-finger touch. Once a swipe right has clearly started, and
// nothing under the finger can still scroll left, it keeps the page from scrolling, since the chat's drawer follows it.
const swipeScript = `{let s = null;
const scrolled = t => { for (let e = t; e; e = e.parentElement) if (e.scrollLeft > 0) return true; return false; };
const send = (kind, p) => parent.postMessage({ textureTouch: kind, x: p?.clientX, y: p?.clientY, scrolled: s?.scrolled }, '*');
addEventListener('touchstart', e => {
  s = e.touches.length === 1 && !e.target.closest?.('input, textarea, select, [contenteditable]') ? { x: e.touches[0].clientX, y: e.touches[0].clientY, scrolled: scrolled(e.target), sideways: false } : null;
  if (s) send('start', e.touches[0]);
}, { passive: true });
addEventListener('touchmove', e => {
  if (!s) return;
  const p = e.touches[0], dx = p.clientX - s.x, dy = p.clientY - s.y;
  if (!s.sideways && dx >= 6 && dx >= Math.abs(dy) * 0.9 && !s.scrolled) s.sideways = true;
  if (s.sideways && e.cancelable) e.preventDefault();
  send('move', p);
}, { passive: false });
addEventListener('touchend', () => { if (s) send('end'); s = null; });
addEventListener('touchcancel', () => { if (s) send('cancel'); s = null; });}`;
// The libraries Texture carries for pages and widgets (see bundleWidget in backend.cjs), by the CDN address a page
// would load them from: jsDelivr, cdnjs or unpkg, any version.
const cdnHosts = /^https:\/\/(?:cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|unpkg\.com)\//i;
function bundledLibrary(src) {
  if (!cdnHosts.test(src ?? '')) return null;
  const path = src.replace(cdnHosts, '');
  if (/(?:^|\/)topojson(?:-client)?[@/]/i.test(path)) return 'topojson-client';
  if (/(?:^|\/)chart\.?js[@/]/i.test(path)) return 'chart.js';
  if (/(?:^|\/)d3[@/](?:[\d.]+\/)?(?:dist\/)?d3(?:\.min)?\.js$|(?:^|\/)d3@[\d.^~]*$|(?:^|\/)d3$/i.test(path)) return 'd3';
  return null;
}
const atlasPattern = String.raw`(us-atlas|world-atlas)@[\w.^~-]*\/([\w-]+\.json)`;
const bundledMaps = new Set(['us-atlas/states-10m.json', 'us-atlas/counties-10m.json', 'us-atlas/nation-10m.json', 'us-atlas/states-albers-10m.json',
  'us-atlas/counties-albers-10m.json', 'us-atlas/nation-albers-10m.json', 'world-atlas/countries-110m.json', 'world-atlas/countries-50m.json',
  'world-atlas/land-110m.json', 'world-atlas/land-50m.json']);
const atlasFetch = `{const real = self.fetch?.bind(self); self.fetch = (input, init) => {
const m = new RegExp(${JSON.stringify(atlasPattern)}).exec(String(input?.url ?? input)), data = m && self.textureData?.[m[1] + '/' + m[2]];
return data ? Promise.resolve(new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })) : real(input, init); };}`;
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
    frame.replaceWith(copyableCode(code));
    card.querySelector('.artifact-code').hidden = true;
    card.querySelector('.artifact-preview').hidden = false;
  };
  card.querySelector('.artifact-preview').onclick = () => {
    card.querySelector('.artifact-source').closest('.code-block').replaceWith(frame);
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

// Widgets: what Pi draws with show_widget (Texture's visualizer extension, pi/visualize.mjs). The fragment from the
// call goes into a page with Texture's theme as CSS variables, ready-made styles and a small bridge back to the chat,
// then through sanitizePage like any HTML render.
const widgetTallest = 4000; // px a widget's frame grows to; past it, the widget scrolls
const rampHues = { purple: '#8b6fd6', teal: '#2fa89a', coral: '#e07a5f', pink: '#d46a9e', gray: '#8a8a85', blue: '#3b82c4', green: '#4caf6a', amber: '#d4a03a', red: '#d9534f' };
// The theme as the widget sees it, from the colors Texture is showing now.
function widgetTheme() {
  const css = getComputedStyle(document.documentElement), v = name => css.getPropertyValue(name).trim();
  const mode = /light/.test(css.colorScheme) ? 'light' : 'dark';
  const mix = (color, percent, base = 'transparent') => 'color-mix(in srgb, ' + color + ' ' + percent + '%, ' + base + ')';
  const status = (name, color) => '--text-' + name + ':' + color + ';--bg-' + name + ':' + mix(color, 16) + ';--border-' + name + ':' + mix(color, 55) + ';';
  return { mode, css: ':root{color-scheme:' + mode + ';--surface-0:' + v('--bg') + ';--surface-1:' + mix(v('--panel'), 50, v('--bg')) + ';--surface-2:' + v('--panel') +
    ';--bg-neutral:' + v('--line') + ';--text-primary:' + v('--text') + ';--text-secondary:' + v('--muted') + ';--text-muted:' + mix(v('--muted'), 70, v('--bg')) +
    ';--border:' + v('--line') + ';--border-strong:' + v('--focus-line') + ';--border-stronger:' + v('--muted') + ';' +
    status('accent', v('--accent')) + status('danger', v('--danger')) + status('success', v('--success')) + status('warning', v('--warn')) + '}' };
}
const widgetBase = (() => {
  const ramps = Object.keys(rampHues).map(name => '.c-' + name).join(',');
  const shapes = 'rect,circle,ellipse,polygon,polyline';
  return `:root{--font-sans:system-ui,-apple-system,'Segoe UI',sans-serif;--font-voice:Georgia,'Iowan Old Style',serif;--font-mono:ui-monospace,monospace;
--radius:8px;--pad-sm:8px;--pad-md:12px;--pad-lg:16px;--pad-xl:24px;--gap-xs:4px;--gap-sm:8px;--gap-md:12px;--gap-lg:16px;--gap-xl:24px}
*,*::before,*::after{box-sizing:border-box}
html,body{background:transparent}
html{overflow:hidden}
body{margin:0;font:14px/1.5 var(--font-sans);color:var(--text-primary);overflow-wrap:break-word}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
button,input,select,textarea{font:inherit;font-size:13px;color:var(--text-primary)}
button{padding:6px 12px;background:var(--surface-2);border:0.5px solid var(--border-strong);border-radius:var(--radius);cursor:pointer}
button:hover{background:var(--bg-neutral)}button:active{transform:scale(.98)}
button:disabled{opacity:.5;cursor:default}
input:not([type=range]):not([type=checkbox]):not([type=radio]),select,textarea{padding:6px 10px;background:var(--surface-1);border:0.5px solid var(--border-strong);border-radius:var(--radius)}
input:focus-visible,select:focus-visible,textarea:focus-visible,button:focus-visible{outline:2px solid var(--border-accent);outline-offset:1px}
input[type=range],input[type=checkbox],input[type=radio]{accent-color:var(--text-accent)}
a{color:var(--text-accent)}
.svg-widget>svg{display:block;width:100%;height:auto}
svg{font-family:var(--font-sans)}
.t,.ts,.th{fill:var(--text-primary);font-size:14px}.ts{fill:var(--text-secondary);font-size:12px}.th{font-weight:500}
.box{fill:var(--surface-2);stroke:var(--border-strong);stroke-width:.5}
.arr{stroke:var(--text-secondary);stroke-width:1;fill:none}
.leader{stroke:var(--text-muted);stroke-width:.75;stroke-dasharray:3 3;fill:none}
.node{cursor:pointer}.node:hover>:is(${shapes}){filter:brightness(1.12)}.node:focus{outline:none}.node:focus-visible>:is(${shapes}){stroke:var(--text-accent);stroke-width:1.5}
${Object.entries(rampHues).map(([name, hue]) => '.c-' + name + '{--ramp:' + hue + '}').join('')}
:is(${ramps})>:is(${shapes}),:is(${shapes}):is(${ramps}){fill:color-mix(in srgb,var(--ramp) 20%,var(--surface-0));stroke:color-mix(in srgb,var(--ramp) 75%,var(--text-primary))}
:is(${ramps})>text,text:is(${ramps}){fill:color-mix(in srgb,var(--ramp) 35%,var(--text-primary))}
:is(${ramps})>text.ts,text.ts:is(${ramps}){fill:color-mix(in srgb,var(--ramp) 45%,var(--text-secondary))}
@media (prefers-reduced-motion:reduce){*{animation-duration:.01ms!important;transition-duration:.01ms!important}}`;
})();
// sendPrompt, openLink and the theme following Texture's; also makes clickable SVG nodes reachable from the keyboard.
const widgetBridge = `{const post = m => parent.postMessage({ textureWidget: m }, '*');
self.sendPrompt = text => post({ prompt: String(text ?? '') });
self.openLink = url => post({ link: String(url ?? '') });
addEventListener('click', e => { const a = e.target.closest?.('a[data-texture-href]'); if (a) { e.preventDefault(); openLink(a.dataset.textureHref); } });
addEventListener('message', e => { const t = e.source === parent && e.data?.textureTheme; if (!t) return;
  document.getElementById('texture-theme').textContent = t.css; document.documentElement.dataset.mode = t.mode; dispatchEvent(new Event('texturetheme')); });
// The frame grows to fit, so a scrollbar only shows past the tallest it gets (a scrollbar shown while it catches up
// would narrow the page and leave one behind).
new ResizeObserver(() => { const root = document.documentElement; root.style.overflowY = root.scrollHeight > ${widgetTallest} ? 'auto' : ''; }).observe(document.documentElement);
addEventListener('DOMContentLoaded', () => { for (const g of document.querySelectorAll('.node[onclick]')) { if (g.hasAttribute('tabindex')) continue;
  g.setAttribute('tabindex', '0'); g.setAttribute('role', 'button');
  g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); g.dispatchEvent(new MouseEvent('click', { bubbles: true })); } }); } });}`;
const widgetArrow = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1 9 5 1 9" fill="none" stroke="var(--text-secondary)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker></defs></svg>';
function widgetPage(code) {
  const theme = widgetTheme();
  const svg = /^\s*<svg[\s>]/i.test(code);
  const page = new DOMParser().parseFromString('<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>', 'text/html');
  page.documentElement.dataset.mode = theme.mode;
  page.head.insertAdjacentHTML('beforeend', '<style id="texture-theme"></style><style></style><script></script>');
  const [themeStyle, base, bridge] = page.head.querySelectorAll('style, script');
  themeStyle.textContent = theme.css; base.textContent = widgetBase; bridge.textContent = widgetBridge;
  page.body.innerHTML = (svg ? '<div class="svg-widget">' + code + '</div>' : code) + widgetArrow;
  // innerHTML leaves scripts inert; copies of them run when the page loads.
  for (const old of page.body.querySelectorAll('script')) {
    const script = page.createElement('script');
    for (const attribute of old.attributes) script.setAttribute(attribute.name, attribute.value);
    script.textContent = old.textContent;
    old.replaceWith(script);
  }
  // Web links open through Texture (sanitizePage drops their href).
  for (const a of page.querySelectorAll('a[href]')) {
    if (/^https?:\/\//i.test(a.getAttribute('href').trim())) a.dataset.textureHref = a.getAttribute('href').trim();
  }
  return sanitizePage('<!doctype html>' + page.documentElement.outerHTML);
}
// q4_revenue_by_product_line -> "Q4 revenue by product line"
const widgetName = title => { const words = String(title || 'widget').replace(/[_-]+/g, ' ').trim(); return words.charAt(0).toUpperCase() + words.slice(1); };
const widgetIcons = { code: textureIconHTML('code-xml'), open: textureIconHTML('external-link') };
// The card a widget sits in: while Pi writes it, a line saying so; then the widget, with its name and actions below.
function widgetShell(chat, id) {
  chat.widgets ??= new Map();
  const known = chat.widgets.get(id);
  if (known) return known;
  if (chat === active) { follow(); $('welcome').hidden = true; }
  const article = document.createElement('article');
  article.className = 'message widget pending';
  article.innerHTML = '<div class="widget-frame"><iframe sandbox="allow-scripts"></iframe></div><div class="widget-bar"><span class="widget-name"></span><span class="widget-status"></span>' +
    '<button type="button" class="widget-code widget-action" title="Show the code" aria-label="Show the code" aria-pressed="false">' + widgetIcons.code + '</button>' +
    '<button type="button" class="widget-open widget-action" title="Open in a window" aria-label="Open in a window">' + widgetIcons.open + '</button></div>';
  chat.el.append(article);
  const card = { el: article, frame: article.querySelector('.widget-frame'), iframe: article.querySelector('iframe'), name: article.querySelector('.widget-name'), status: article.querySelector('.widget-status'), id };
  chat.widgets.set(id, card);
  return card;
}
// Pi is still writing the call: show its name and how much it has written.
function widgetProgress(chat, block) {
  if (!block?.id) return;
  const card = widgetShell(chat, block.id);
  const code = typeof block.arguments?.widget_code === 'string' ? block.arguments.widget_code : '';
  card.name.textContent = widgetName(block.arguments?.title || 'widget');
  card.status.textContent = 'Drawing' + (code.length ? ' · ' + (code.length < 1024 ? code.length + ' B' : (code.length / 1024).toFixed(1) + ' KB') : '…');
  if (chat === active) follow();
}
function widgetCard(chat, call) {
  const card = widgetShell(chat, call.id);
  const code = typeof call.arguments?.widget_code === 'string' ? call.arguments.widget_code : '';
  const title = widgetName(call.arguments?.title);
  card.el.classList.remove('pending');
  card.name.textContent = title;
  card.status.textContent = '';
  card.iframe.title = title;
  if (!code.trim()) { card.el.classList.add('failed'); card.status.textContent = 'Empty'; return; }
  const source = widgetPage(code), name = crypto.randomUUID() + '.html';
  const key = pageKey(code);
  card.iframe.dataset.key = key;
  if (pageHeights[key]) card.frame.style.height = pageHeights[key] + 'px';
  const codeButton = card.el.querySelector('.widget-code');
  codeButton.onclick = () => {
    const showing = codeButton.getAttribute('aria-pressed') === 'true';
    if (showing) card.el.querySelector('.widget-source').closest('.code-block').replaceWith(card.frame);
    else card.frame.replaceWith(copyableCode(Object.assign(document.createElement('pre'), { className: 'widget-source', textContent: code })));
    codeButton.setAttribute('aria-pressed', String(!showing));
  };
  card.el.querySelector('.widget-open').onclick = () => window.pi.openArtifact(name, title).catch(showError);
  window.pi.artifact(source, name).then(() => { card.iframe.src = pageURL(name); }).catch(showError);
}
// The tool reported a problem with the widget (an empty one, say).
function widgetFailed(chat, id, result) {
  const card = chat.widgets?.get(id);
  if (!card) return;
  card.el.classList.remove('pending');
  card.el.classList.add('failed');
  card.status.textContent = oneLine(textOf(result?.content), 120) || 'Failed';
}
// Widgets follow the theme as it changes.
function retintWidgets() {
  const theme = widgetTheme();
  for (const iframe of document.querySelectorAll('.widget iframe')) iframe.contentWindow?.postMessage({ textureTheme: theme }, '*');
}
// A widget's sendPrompt puts its text in the message box (you send it), and openLink opens web links; both only
// right after a click or key press in the widget, so a widget can't act on its own.
addEventListener('message', event => {
  const ask = event.data?.textureWidget;
  if (!ask || typeof ask !== 'object') return;
  if (![...document.querySelectorAll('.widget iframe')].some(f => f.contentWindow === event.source)) return;
  if (navigator.userActivation && !navigator.userActivation.isActive) return;
  if (typeof ask.prompt === 'string' && ask.prompt.trim()) {
    prompt.value = ask.prompt.slice(0, 20_000);
    prompt.dispatchEvent(new Event('input', { bubbles: true }));
    prompt.focus();
    prompt.setSelectionRange(prompt.value.length, prompt.value.length);
  } else if (typeof ask.link === 'string' && /^https?:\/\//i.test(ask.link.trim())) {
    pi.openExternal(ask.link.trim()).catch(err => error(err.message ?? String(err)));
  }
});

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
  const iframe = [...document.querySelectorAll('.artifact iframe, .widget iframe')].find(f => f.contentWindow === event.source);
  if (!iframe) return;
  // A widget grows to its full height (it never scrolls inside); a webpage render stops at 720px.
  const widget = !!iframe.closest('.widget');
  const frame = iframe.parentElement, fitted = Math.min(Math.max(height, widget ? 24 : 60), widget ? widgetTallest : 720);
  if (!iframe.dataset.sized) frame.classList.add('instant');
  frame.style.height = fitted + 'px';
  if (!iframe.dataset.sized) { iframe.dataset.sized = 'true'; requestAnimationFrame(() => requestAnimationFrame(() => frame.classList.remove('instant'))); }
  rememberHeight(iframe.dataset.key, fitted);
});

marked.use({
  extensions: [...markupExtensions, {
    name: 'latex', level: 'inline',
    start: source => source.search(/\$|\\[([]/),
    // Inline $…$ follows Pandoc's rule, so prices are not math: the opening $ has no space after it, and the closing
    // one has no space before it and no digit after ("$3.5B now, $3.5B later" stays text). It is passed on as \(…\),
    // the only inline form the math renderer looks for, so a lone $ is never picked up later.
    tokenizer(source) {
      const inline = /^\$(?=[^\s$])((?:\\[\s\S]|[^\n$\\])*?)(?<=[^\s\\])\$(?!\d)/.exec(source);
      if (inline) return { type: 'latex', raw: inline[0], tex: '\\(' + inline[1] + '\\)' };
      const match = /^(?:\$\$[\s\S]+?\$\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/.exec(source);
      if (match) return { type: 'latex', raw: match[0] };
    },
    renderer: token => escapeHTML(token.tex ?? token.raw),
  }],
  renderer: {
    code: token => {
      if (plainCode) return false; // a page being written (or in your own message) shows as code
      const match = /^(?:html|webpage)(?::(.+))?$/.exec(token.lang?.trim() ?? '');
      if (!match) return false;
      return '<html-render data-source="' + encodeURIComponent(token.text) + '" data-title="' + escapeHTML(match[1] ?? '') + '"></html-render>\n';
    },
  },
});

// Every code block gets a Copy button in its top right corner (shown on hover, always on a touch screen). The block
// goes in a box of its own so the button stays put while the code scrolls sideways.
const copyIcon = textureIconHTML('copy');
const copiedIcon = textureIconHTML('check');
function copyableCode(pre) {
  if (pre.parentElement?.classList.contains('code-block')) return pre.parentElement;
  const box = document.createElement('div');
  box.className = 'code-block' + (pre.className ? ' ' + pre.className.split(' ').map(c => c + '-box').join(' ') : '');
  const copy = document.createElement('button');
  copy.type = 'button'; copy.className = 'code-copy'; copy.title = 'Copy code'; copy.setAttribute('aria-label', 'Copy code');
  copy.innerHTML = copyIcon;
  pre.replaceWith(box);
  box.append(pre, copy);
  return box;
}
document.addEventListener('click', async event => {
  const copy = event.target.closest('.code-copy');
  if (!copy) return;
  const show = (icon, title, state) => { copy.innerHTML = icon; copy.title = title; copy.setAttribute('aria-label', title); copy.dataset.state = state; };
  try {
    await pi.copyText(copy.parentElement.querySelector('pre').textContent.replace(/\n$/, ''));
    show(copiedIcon, 'Copied', 'copied');
  } catch { show(copyIcon, 'Could not copy', 'failed'); }
  clearTimeout(copy.resetTimer);
  copy.resetTimer = setTimeout(() => show(copyIcon, 'Copy code', ''), 1500);
});

let plainCode = false;
// Markdown where a page's code shows as code rather than a live preview: replies still streaming in, your own messages.
function richCode(node, text, options) {
  plainCode = true;
  try { rich(node, text, options); } finally { plainCode = false; }
}
// A reply as it streams in: rendered as Markdown about ten times a second rather than on every token.
function renderPartial(partial) { richCode(partial.node, partial.text); }
function rich(node, text, options) {
  node.replaceChildren(DOMPurify.sanitize(marked.parse(text, options), {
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
      { left: '$$', right: '$$', display: true }, // inline $…$ arrives as \(…\): see the latex extension
      { left: '\\[', right: '\\]', display: true }, { left: '\\(', right: '\\)', display: false },
    ],
    trust: false, throwOnError: false,
  });
  for (const pre of node.querySelectorAll('pre')) copyableCode(pre);
  // Wide tables scroll sideways in a box of their own, keeping their columns' width, rather than squeezing to fit.
  for (const table of node.querySelectorAll('table')) {
    const box = document.createElement('div');
    box.className = 'table-scroll';
    table.replaceWith(box);
    box.append(table);
    for (const cell of table.querySelectorAll('td, th')) if (cell.textContent.trim().length > 40) cell.classList.add('prose');
  }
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
    if (looksLikePath(token) && (!/\s/.test(token) || isShowable(token))) found.push({ element: code, token });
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
  const resolved = await resolveLinks(root, [...new Set(found.map(f => f.token))].slice(0, 400));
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
// Reply: selecting text in the chat in front shows a Reply button in a browser (or press Ctrl/Cmd+Shift+Q). In the
// desktop app it is in the right-click menu instead, and in the Android app in the system's own selection menu. The text shows above the message box, and goes out as a
// Markdown quote before what you write.
const quoteButton = $('quote');
function chatSelection() {
  const selection = getSelection();
  if (!active || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!active.el.contains(range.commonAncestorContainer)) return null;
  const text = selection.toString().replace(/ /g, ' ').trim();
  return text ? { text, range } : null;
}
// On a touch screen, tapping the button can clear the selection before the tap lands, so the selected text is kept
// and the button stays a moment after the selection goes.
let quoted = null, quoteTimer = null;
function placeQuoteButton() {
  if (nativeSelectionMenu) return; // Reply is in the system's selection menu there
  const found = chatSelection();
  clearTimeout(quoteTimer);
  if (!found) {
    const hide = () => { quoteButton.hidden = true; quoted = null; };
    if (touchScreen.matches && !quoteButton.hidden) quoteTimer = setTimeout(hide, 500); else hide();
    return;
  }
  quoted = found.text;
  const rects = [...found.range.getClientRects()].filter(r => r.width || r.height);
  const last = rects.at(-1) ?? found.range.getBoundingClientRect();
  quoteButton.hidden = false;
  const { width, height } = quoteButton.getBoundingClientRect();
  // Android shows its own Copy and Share bar above a selection, so on touch the button goes below it, past the
  // selection handles, unless that runs off the screen.
  const above = last.top - height - 8, below = last.bottom + (touchScreen.matches ? 30 : 8);
  const top = touchScreen.matches ? (below + height < innerHeight - 8 ? below : above) : above < 60 ? below : above;
  quoteButton.style.left = Math.max(8, Math.min(last.right - width / 2, innerWidth - width - 8)) + 'px';
  quoteButton.style.top = top + 'px';
}
let replies = []; // what the message being written replies to, in the chat in front (each chat keeps its own)
function quoteSelection() {
  const text = chatSelection()?.text ?? quoted;
  if (!text || prompt.disabled) return false;
  quoted = null; clearTimeout(quoteTimer);
  replies.push(text);
  renderReplies(); saveDraftSoon();
  getSelection().removeAllRanges();
  quoteButton.hidden = true;
  prompt.focus();
  return true;
}
function renderReplies() {
  $('reply-preview').hidden = !replies.length;
  $('reply-text').replaceChildren(...replies.map(text => Object.assign(document.createElement('div'), { textContent: text })));
}
$('reply-drop').onclick = () => { replies = []; renderReplies(); saveDraftSoon(); prompt.focus(); };
keepsKeyboard($('reply-drop'));
// The replies as Markdown quotes, then what you wrote.
const withReplies = text => replies.map(reply => reply.split('\n').map(line => line.trim() ? '> ' + line : '>').join('\n') + '\n\n').join('') + text;
// The Android app's selection menu calls this; it says whether there was chat text to reply to.
window.textureReply = () => quoteSelection();
// The desktop app's right-click menu asks this before it offers Reply.
window.textureCanReply = () => !!chatSelection()?.text && !prompt.disabled;
// And this, once it has put Reply in that menu: from then on the page's own button stays away. The desktop app has
// Reply in its right-click menu and the Android app in the system one, so neither shows the button; a browser keeps it.
// The Android app is known from the start (its bridge is there before this page runs), so its first selection doesn't
// flash the page's button before the system menu takes over.
const androidApp = !!window.Capacitor?.isNativePlatform?.() && window.Capacitor.getPlatform?.() === 'android';
let nativeSelectionMenu = !pi.remote || androidApp;
window.textureNativeReply = () => { nativeSelectionMenu = true; quoteButton.hidden = true; };
document.addEventListener('selectionchange', () => requestAnimationFrame(placeQuoteButton));
scroll.addEventListener('scroll', () => { if (!quoteButton.hidden) placeQuoteButton(); });
quoteButton.addEventListener('mousedown', event => event.preventDefault()); // keep the selection
quoteButton.addEventListener('click', quoteSelection);
document.addEventListener('keydown', event => {
  if (shortcutIs(event, 'reply') && quoteSelection()) event.preventDefault();
});

// Every link in the chat opens outside Texture: web links in the browser, paths in their app.
transcripts.addEventListener('click', event => {
  const a = event.target.closest('a');
  if (!a || !transcripts.contains(a)) return;
  event.preventDefault();
  const target = a.dataset.path ?? a.getAttribute('href') ?? '';
  if (!target || target.startsWith('#')) return;
  const opening = isShowable(target) ? openFileLink(a, target) : /^(?:https?:|mailto:)/i.test(target) ? pi.openExternal(target)
    : /^[a-z][a-z0-9+.-]*:/i.test(target) && !/^file:/i.test(target) ? Promise.reject(Error('Texture does not open ' + target.split(':')[0] + ': links.'))
    : pi.openPath(target);
  opening.catch(err => error(err.message ?? String(err)));
});

// Stay at the bottom while the user is there, including when content already shown grows (an HTML render fitting
// its height, a tool result opening); scrolling up stops following until they scroll back down.
let pinned = true;
scroll.addEventListener('scroll', () => { pinned = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 140; showToBottom(); });
// Scrolled well up from the latest message, a round button over the message box jumps back down to it.
function showToBottom() { $('to-bottom').hidden = scroll.hidden || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 400; }
keepsKeyboard($('to-bottom'));
$('to-bottom').onclick = () => {
  pinned = true;
  scroll.scrollTo({ top: scroll.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
};
addEventListener('resize', showToBottom);
function follow() {
  if (scrollFrame || !pinned || active?.other) return; // looking at another branch: that one doesn't grow
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = null;
    // While Pi replies, following stops once your latest message reaches the top, so a long reply stays at its start
    // to be read from there; it never scrolls you back up.
    const mine = active?.busy ? [...active.el.querySelectorAll('.message.user')].pop() : null;
    const stop = mine ? mine.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop - 12 : Infinity;
    scroll.scrollTop = Math.max(scroll.scrollTop, Math.min(scroll.scrollHeight, stop));
  });
}
new ResizeObserver(() => { follow(); showToBottom(); }).observe(transcripts);
// And when the chat gets shorter (the keyboard opening on a phone, a smaller window): the bottom stays in view
// rather than the top.
new ResizeObserver(follow).observe(scroll);

function item(label, kind, chat = active) {
  if (chat === active) { follow(); if (!kind.startsWith('notice')) $('welcome').hidden = true; } // a notice leaves the welcome up
  const article = document.createElement('article');
  const title = document.createElement('div');
  const body = document.createElement('div');
  article.className = 'message ' + kind;
  title.className = 'message-label';
  title.textContent = label;
  body.className = 'message-body';
  article.append(title, body);
  // While you look at another branch, what Texture has to say shows there (see endVersion in branches.js).
  if (chat.other && kind.startsWith('notice')) { article.dataset.live = ''; chat.other.el.append(article); } else chat.el.append(article);
  return body;
}

// Pi adds a note to the text when it shrinks an attached image (for the model, about coordinates); not shown.
const imageNote = /\n*\[Image: original \d+x\d+, displayed at \d+x\d+\. Multiply coordinates by [\d.]+ to map to original image\.\]/g;
// An attached image, full size over the chat. It zooms with the wheel, a pinch, or a click / double tap on it (again
// to zoom out), and moves with a drag while zoomed. A click beside it, × or Escape closes it.
const viewer = { el: $('image-viewer'), img: $('image-viewer').querySelector('img'), scale: 1, x: 0, y: 0, pointers: new Map(), gesture: null };
function showImage(src) {
  viewer.img.src = src;
  viewer.scale = 1; viewer.x = 0; viewer.y = 0; placeImage();
  viewer.el.showModal();
}
// The image's untransformed box (centred by the dialog), and keeping it on screen: centred while it fits, else with
// no empty space at its edges.
function placeImage(animate) {
  const { img, el } = viewer, w = img.offsetWidth, h = img.offsetHeight, vw = el.clientWidth, vh = el.clientHeight;
  const left = (vw - w) / 2, top = (vh - h) / 2, s = viewer.scale;
  const fit = (pos, size, view, start) => size * s <= view ? (view - size * s) / 2 - start : Math.min(-start, Math.max(view - start - size * s, pos));
  viewer.x = fit(viewer.x, w, vw, left); viewer.y = fit(viewer.y, h, vh, top);
  el.classList.toggle('animate', !!animate);
  el.classList.toggle('zoomed', s > 1.01);
  img.style.transform = 'translate(' + viewer.x + 'px, ' + viewer.y + 'px) scale(' + s + ')';
}
// Zooms to scale, keeping the point under (px, py) on the screen where it is.
function zoomImage(scale, px, py, animate) {
  const { img, el } = viewer;
  const left = (el.clientWidth - img.offsetWidth) / 2, top = (el.clientHeight - img.offsetHeight) / 2;
  scale = Math.min(8, Math.max(1, scale));
  const ratio = scale / viewer.scale;
  viewer.x = px - left - (px - left - viewer.x) * ratio;
  viewer.y = py - top - (py - top - viewer.y) * ratio;
  viewer.scale = scale;
  placeImage(animate);
}
viewer.el.addEventListener('wheel', event => {
  event.preventDefault();
  zoomImage(viewer.scale * Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.002)), event.clientX, event.clientY);
}, { passive: false });
viewer.el.addEventListener('pointerdown', event => {
  if (event.target.closest('.image-close')) return;
  viewer.el.setPointerCapture(event.pointerId);
  viewer.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  const [a, b] = [...viewer.pointers.values()];
  viewer.gesture = b ? { pinch: true, distance: Math.hypot(a.x - b.x, a.y - b.y), scale: viewer.scale, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, moved: true }
    : { x: event.clientX, y: event.clientY, startX: viewer.x, startY: viewer.y, onImage: event.target === viewer.img, moved: false };
});
viewer.el.addEventListener('pointermove', event => {
  if (!viewer.pointers.has(event.pointerId) || !viewer.gesture) return;
  viewer.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  const g = viewer.gesture;
  if (g.pinch) {
    const [a, b] = [...viewer.pointers.values()];
    if (!b) return;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    viewer.x += mid.x - g.mid.x; viewer.y += mid.y - g.mid.y; g.mid = mid; // the fingers' middle drags the image along
    zoomImage(g.scale * Math.hypot(a.x - b.x, a.y - b.y) / g.distance, mid.x, mid.y);
    return;
  }
  if (Math.hypot(event.clientX - g.x, event.clientY - g.y) > 6) g.moved = true;
  if (g.moved && viewer.scale > 1.01) {
    viewer.el.classList.add('dragging');
    viewer.x = g.startX + event.clientX - g.x; viewer.y = g.startY + event.clientY - g.y;
    placeImage();
  }
});
const endPointer = event => {
  if (!viewer.pointers.delete(event.pointerId)) return;
  viewer.el.classList.remove('dragging');
  const g = viewer.gesture;
  if (viewer.pointers.size) { // one finger of a pinch lifted: the other drags from here
    const [p] = viewer.pointers.values();
    viewer.gesture = { x: p.x, y: p.y, startX: viewer.x, startY: viewer.y, moved: true };
    return;
  }
  viewer.gesture = null;
  if (!g || g.moved || event.type === 'pointercancel') return;
  // A tap: on the image it zooms in there (or back out); beside it, it closes, zoomed or not. Closing waits for the
  // tap's click: closed any sooner, the viewer would be gone and the click would land on whatever is beneath it.
  if (g.onImage) viewer.scale > 1.01 ? zoomImage(1, event.clientX, event.clientY, true) : zoomImage(2.5, event.clientX, event.clientY, true);
  else viewer.closeOnClick = true;
};
viewer.el.addEventListener('click', () => { if (viewer.closeOnClick) viewer.el.close(); viewer.closeOnClick = false; });
viewer.el.addEventListener('pointerup', endPointer);
viewer.el.addEventListener('pointercancel', endPointer);
viewer.el.querySelector('.image-close').onclick = () => viewer.el.close();
addEventListener('resize', () => { if (viewer.el.open) placeImage(); });
viewer.el.onclose = () => { viewer.img.removeAttribute('src'); viewer.pointers.clear(); viewer.gesture = null; viewer.closeOnClick = false; };
function textOf(content) {
  return (typeof content === 'string' ? content : (content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n\n')).replace(imageNote, '').trimEnd();
}

let handoffText = null; // a chat moving between devices: see Devices below
// In the Android app: while any chat works, the app is kept running out of sight (WorkService.java), so it stays
// connected and can say when Pi finishes; it is let go as soon as nothing is working.
// So is a sign-in, when Pi runs on the phone itself: you finish it in the browser, with the app out of sight, and
// Android cuts a background app off the internet (all but 127.0.0.1), so Pi could take the browser's answer but
// not fetch the key with it ("fetch failed").
// Its notification counts how long Pi has been at it: since the first of the chats still working started.
let workingText = null, workingSince = 0, signingIn = null;
function keepRunning() {
  for (const c of chats.values()) c.busySince = c.busy ? c.busySince ?? c.runStarted ?? Date.now() : null;
  const busy = [...chats.values()].filter(c => c.busy), since = busy.length ? Math.min(...busy.map(c => c.busySince)) : 0;
  const text = !busy.length ? signingIn : busy.length === 1 ? busy[0].title || 'New chat' : busy.length + ' chats';
  if (text === workingText && since === workingSince) return;
  workingText = text; workingSince = since;
  androidNotify(text === null ? 'idle' : 'working', { text: text ?? '', since })?.catch(() => {});
}
function controls() {
  keepRunning();
  const chat = active ?? {};
  const held = active && heldElsewhere(active);
  // You can write while the app starts and the chat connects or opens; the send button (and Enter) waits until it is ready.
  prompt.disabled = !!held; // even before the first chat exists, as the app starts up
  prompt.placeholder = held ? 'Read only' : chat.ready && chat.busy ? 'Queue a message…' : 'Ask Pi… or type / for commands';
  renderOwnerBar(held);
  // While Pi works there is a stop button, and what you send is queued (see message-queue.js).
  const working = !!(chat.ready && (chat.busy || chat.queue?.summing)), send = $('send');
  $('stop').hidden = !working;
  $('stop').disabled = false;
  send.title = working ? 'Queue' : 'Send';
  send.setAttribute('aria-label', send.title);
  send.disabled = !chat.ready || chat.opening || !!held || !!chat.sending;
  renderQueue(held);
  renderBranches(held);
  prompt.readOnly = !!chat.sending?.keep; // your message, while a summary for it is written
  renderTodos();
  renderMonitors();
  $('attach').disabled = !chat.ready || chat.opening || !!held;
  $('new').disabled = !active;
  // Opening another folder stops every chat's Pi, so wait for running chats to finish.
  $('folder').disabled = chat.opening || [...chats.values()].some(keepsPi);
  if (active) showModel(active);
  renderHistory();
  // When the chat is idle the status shows what the session has cost so far; hover it for the details.
  const state = chat.opening ? 'opening' : !chat.ready ? 'connecting' : working ? 'working' : 'ready';
  $('status').dataset.state = state;
  $('status').textContent = handoffText ?? { opening: 'Opening…', connecting: 'Connecting…', working: chat.queue?.summing ? 'Summarizing…' : 'Working…' }[state] ?? money(chat.stats?.cost);
  renderDevice();
}

// Devices (desktop app): the top bar shows where the chat in front runs, this computer or one of your Texture servers.
// Picking another device moves the chat there, with this folder's files (see moveChat in hub.cjs); its gear changes
// a device's name, address or key, and Add device adds a server. Each server is one more device: add as many as you like.
let deviceList = [];
// Whose packages the Packages tab shows: this computer's or a server's (picked with the same button, see renderDevice).
let pkgDevice = 'local';
// pi.hub: a phone running its own server, which keeps your devices as the desktop does (hub.cjs).
const pkgServers = () => pi.devices && (!pi.remote || pi.hub) ? deviceList.filter(d => d.kind === 'server') : [];
const deviceIcons = {
  local: textureIconHTML('monitor'), server: textureIconHTML('server'), gear: textureIconHTML('settings'),
  plus: textureIconHTML('plus'), all: textureIconHTML('copy'),
};
const cleanError = err => (err?.message ?? String(err)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
const deviceOf = id => deviceList.find(d => d.id === id) ?? { id, kind: 'server', name: 'a removed device', status: 'offline' };
// A project is worked on in one place at a time: on the desktop, this computer or one of your servers (owner); on the
// web and phone, the server, unless the project moved to a computer (holder, that computer's name).
let project = { owner: 'local', name: '', holder: null };
let linkedOwners = {}; // your other folders linked to a server: who has each
async function loadOwner() {
  if (pi.projectOwner) Object.assign(project, await pi.projectOwner().catch(() => ({ owner: 'local', name: '' })));
  else if (pi.projectHolder) project.holder = await pi.projectHolder().catch(() => null);
}
// Why a chat can only be read here: the device that has its project, or null.
const heldElsewhere = chat => !chat ? null : pi.remote && !pi.hub ? project.holder : chat.device !== project.owner ? project.name : null;
// Where new chats of this folder run: the device that has it, if it can be reached.
const reachable = id => id === 'local' || !['offline', 'denied'].includes(deviceOf(id).status);
const workDevice = () => !pi.projectOwner || reachable(project.owner) ? project.owner : 'local';
const statusText = { online: 'Online', connecting: 'Connecting…', offline: 'Offline', denied: 'Key refused' };
function setHandoff(text) { handoffText = text; controls(); }
// Under a chat of a project another device has: move the project here (to the device this chat is on), or, when
// the device that has it can't be reached, take it over. On the web and phone it can only be moved from that computer.
function renderOwnerBar(held) {
  $('owner-bar').hidden = !held;
  if (!held) return;
  if (pi.remote && !pi.hub) {
    $('owner-text').textContent = 'This project is on ' + held + '. Move it back from there to continue here.';
    $('owner-move').hidden = $('owner-take').hidden = true;
    return;
  }
  const there = reachable(project.owner);
  $('owner-text').textContent = 'This project is on ' + held + (there ? '.' : ', which can’t be reached.');
  $('owner-move').hidden = !there;
  $('owner-move').disabled = !!handoffText || [...chats.values()].some(keepsPi) || deviceOf(project.owner).status === 'connecting';
  $('owner-move').title = 'Move this project, its files and all its chats to ' + deviceOf(active.device).name;
  $('owner-take').hidden = there;
}
$('owner-move').onclick = () => moveChat(active.device);
$('owner-take').onclick = async () => {
  if (!confirm('Work on this project here while ' + project.name + ' can’t be reached?\n\nChanges made on ' + project.name + ' since the project last moved won’t be here. When you next move it, changed files come up as conflicts to settle, and its chats replace these (the ones replaced are kept in a backup).')) return;
  try { await pi.takeOverProject(); await loadOwner(); controls(); refreshHistory(); notice('This project is on ' + deviceOf('local').name + ' now.'); }
  catch (err) { error(cleanError(err)); }
};
let serversOnline = [];
async function loadDevices() {
  if (!pi.devices) return;
  deviceList = await pi.devices().catch(() => deviceList);
  // Chats on a server you removed can no longer be reached.
  for (const chat of [...chats.values()]) if (chat.device !== 'local' && !deviceList.some(d => d.id === chat.device)) {
    closeChat(chat);
    if (chat === active) { active = undefined; activate(createChat()); }
  }
  controls();
  // A server that was just added, or can be reached again, has chats to list.
  const online = deviceList.filter(d => d.kind === 'server' && d.status === 'online').map(d => d.id);
  const joined = online.some(id => !serversOnline.includes(id));
  serversOnline = online;
  if (joined) refreshHistory();
  if (!$('device-menu').hidden) renderDeviceMenu();
  if (pkgDevice !== 'local' && !deviceList.some(d => d.id === pkgDevice)) switchPkgDevice('local'); // a removed server
  renderDevice();
}
function renderDevice() {
  const button = $('device');
  // On the Packages tab (with a server to switch to) it picks whose packages the tab shows instead.
  const packages = view === 'packages' && pkgServers().length > 0;
  document.body.classList.toggle('pkg-devices', packages);
  if (!pi.devices || !deviceList.length || (view && !packages)) { button.hidden = true; return; }
  const device = deviceOf(packages ? pkgDevice : active?.device ?? 'local');
  button.hidden = false;
  button.disabled = !!handoffText;
  $('device-icon').innerHTML = deviceIcons[device.kind];
  $('device-name').textContent = device.name;
  $('device-dot').dataset.status = device.status;
  if (packages) { button.disabled = false; button.title = 'Packages on ' + device.name + '. Click to see another device’s.'; return; }
  button.title = (device.kind === 'local' ? 'This chat runs on this computer' : 'This chat runs on ' + device.name + ' · ' + statusText[device.status]) + '. Click to move this project or manage devices.';
}
// The menu opens from the top bar (the open folder, and the chat in front), or from a folder's heading in the sidebar
// (menuFolder: that folder, open or not).
let menuFolder = null;
function closeDeviceMenu() {
  const menu = $('device-menu');
  menu.hidden = true; $('device').setAttribute('aria-expanded', 'false');
  if (!menuFolder) return;
  menuFolder.button.setAttribute('aria-expanded', 'false');
  menuFolder = null;
  menu.removeAttribute('style');
  $('device').parentElement.append(menu); // back under the top bar's button
}
async function openFolderMenu(cwd, button) {
  const again = menuFolder?.cwd === cwd;
  closeDeviceMenu();
  if (again) return;
  menuFolder = { cwd, button };
  await loadDevices(); // which redraws the sidebar: menuFolder.button is then the heading's new icon
  if (menuFolder?.cwd !== cwd) return;
  renderDeviceMenu();
  const menu = $('device-menu');
  document.body.append(menu);
  const at = menuFolder.button.getBoundingClientRect();
  Object.assign(menu.style, { position: 'fixed', right: 'auto', left: at.left + 'px', top: at.bottom + 6 + 'px' });
  menu.hidden = false;
  menuFolder.button.setAttribute('aria-expanded', 'true');
  // Kept on screen: moved left of the edge, or above the icon near the bottom.
  const box = menu.getBoundingClientRect();
  if (box.right > innerWidth - 8) menu.style.left = Math.max(8, innerWidth - 8 - box.width) + 'px';
  if (box.bottom > innerHeight - 8) menu.style.top = Math.max(8, at.top - 6 - box.height) + 'px';
}
function renderDeviceMenu() {
  const packages = view === 'packages' && !menuFolder;
  $('device-menu').setAttribute('aria-label', packages ? 'Packages on' : 'Where this chat runs');
  const open = !menuFolder || menuFolder.cwd === $('cwd').title;
  const chat = active, here = packages ? pkgDevice : open ? project.owner : linkedOwners[menuFolder.cwd] ?? 'local';
  const movable = open ? !!(chat && chat.ready && !chat.opening && !handoffText) && ![...chats.values()].some(keepsPi) : !handoffText;
  const rows = deviceList.map(device => {
    const row = document.createElement('div');
    row.className = 'device-row' + (device.id === here ? ' current' : '');
    const pick = document.createElement('button');
    pick.type = 'button'; pick.className = 'device-option'; pick.setAttribute('role', 'menuitemradio');
    pick.setAttribute('aria-checked', String(device.id === here));
    pick.innerHTML = deviceIcons[device.kind];
    const name = document.createElement('span'); name.className = 'device-option-name'; name.textContent = device.name;
    const dot = document.createElement('span'); dot.className = 'device-dot'; dot.dataset.status = device.status;
    pick.append(name, dot);
    if (device.id === here) { pick.title = packages ? 'Showing these packages' : 'This project is here'; pick.onclick = closeDeviceMenu; }
    else if (packages) {
      pick.disabled = device.status !== 'online';
      pick.title = device.status !== 'online' ? device.problem || device.name + ' is ' + statusText[device.status].toLowerCase() : 'Show the packages on ' + device.name;
      pick.onclick = () => { closeDeviceMenu(); switchPkgDevice(device.id); };
    } else {
      pick.disabled = !movable || device.status !== 'online';
      pick.title = device.status !== 'online' ? device.problem || device.name + ' is ' + statusText[device.status].toLowerCase()
        : !movable ? 'Wait until Pi finishes, then move the project.' : 'Move this project, its files and all its chats to ' + device.name;
      const folder = menuFolder?.cwd;
      pick.onclick = () => { closeDeviceMenu(); open ? moveChat(device.id) : moveFolder(folder, device.id); };
    }
    const gear = document.createElement('button');
    gear.type = 'button'; gear.className = 'device-gear'; gear.innerHTML = deviceIcons.gear;
    gear.title = 'Settings for ' + device.name; gear.setAttribute('aria-label', gear.title);
    gear.onclick = () => editDevice(device); // the menu stays open behind the settings, and is there again after
    row.append(pick, gear);
    return row;
  });
  const add = document.createElement('button');
  add.type = 'button'; add.className = 'device-add'; add.innerHTML = deviceIcons.plus;
  add.append('Add device');
  add.onclick = () => editDevice(null);
  $('device-menu').replaceChildren(...rows, Object.assign(document.createElement('hr'), { className: 'device-sep' }), add);
}
$('device').onclick = async () => {
  if (!$('device-menu').hidden && !menuFolder) return closeDeviceMenu();
  closeDeviceMenu();
  await loadDevices();
  renderDeviceMenu();
  $('device-menu').hidden = false;
  $('device').setAttribute('aria-expanded', 'true');
};
// A click outside the menu closes it, except in a device's settings opened from it (those close first).
document.addEventListener('pointerdown', event => {
  if (!$('device-menu').hidden && !document.querySelector('dialog[open]') && !event.target.closest('#device-menu, #device, .folder-device')) closeDeviceMenu();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('device-menu').hidden && !document.querySelector('dialog[open]')) { event.preventDefault(); const from = menuFolder?.button ?? $('device'); closeDeviceMenu(); from.focus(); }
});

// What went along with a project that moved, for the notice after.
const movedChats = n => n ? ' Its files and ' + (n === 1 ? '1 chat' : n + ' chats') + ' went along.' : ' Its files went along; its chats were already there.';
// Moves this project (its files, all its chats, and the right to work on it) to another device, and opens the chat in
// front there. Its other open chats on the device it left close, since they can only be read there now.
async function moveChat(target) {
  const chat = active;
  if (!chat || project.owner === target) return;
  if (chat.queue?.items.length) return error('Send or remove the queued messages before moving this chat.', chat);
  const sent = !!chat.el.querySelector('.message.user');
  const draft = prompt.value;
  setHandoff('Moving to ' + deviceOf(target).name + '…');
  try {
    if (sent && !chat.sessionFile) throw Error('Pi has not saved this chat yet. Try again in a moment.');
    const result = await pi.moveChat({ sessionFile: sent ? chat.sessionFile : null, to: target });
    if (!result) return;
    handoffText = null;
    await refreshHistory();
    for (const other of [...chats.values()]) if (other !== chat && other.device !== target && !keepsPi(other)) closeChat(other);
    if (result.session) await openSaved(result.session, target);
    else activate(createChat({ device: target }));
    if (chats.has(chat.id) && chat !== active) closeChat(chat);
    if (draft && !prompt.value) prompt.value = draft;
    notice('Moved this project to ' + deviceOf(target).name + '.' + movedChats(result.chats));
  } catch (err) { error(cleanError(err), chat); }
  finally { setHandoff(null); refreshHistory(); }
}

// Moves another of your folders (from its heading's menu): its files and chats; nothing of it is open here.
async function moveFolder(cwd, target) {
  const name = cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd;
  setHandoff('Moving ' + name + ' to ' + deviceOf(target).name + '…');
  try {
    const result = await pi.moveChat({ sessionFile: null, to: target, folder: cwd });
    if (result) notice('Moved ' + name + ' to ' + deviceOf(target).name + '.' + movedChats(result.chats));
  } catch (err) { error(cleanError(err)); }
  finally { setHandoff(null); refreshHistory(); }
}
// A device's settings, or a new server (device null). This computer only has a name.
function editDevice(device) {
  const server = device?.kind !== 'local';
  const note = (text, bad) => { $('device-note').textContent = text; $('device-note').classList.toggle('error', !!bad); };
  $('device-dialog-title').textContent = device ? device.name : 'Add device';
  $('device-intro').textContent = !device ? 'Add a Texture server. Chats you move there keep running while this computer sleeps.'
    : server ? statusText[device.status] + (device.problem ? ' · ' + device.problem : '') : 'This computer.';
  $('device-name-input').value = device?.name ?? '';
  $('device-name-input').placeholder = server ? 'Home server' : '';
  $('device-url').value = device?.url ?? '';
  $('device-key').value = '';
  $('device-key').placeholder = device ? 'Saved (enter a new one to change it)' : 'Shown in the server’s log when it starts';
  for (const field of document.querySelectorAll('#device-form .server-only')) field.hidden = !server;
  $('device-url').required = server;
  $('device-remove').hidden = !device || !server;
  note('');
  // Copying the Pi setup between this computer and a server already added, either way: Send copies this computer's
  // there, Get copies the server's here.
  const box = $('pi-setup');
  const setupState = (state, note = '', detail = '', busy = null) => {
    box.dataset.state = state; // idle, working, done, failed
    $('pi-setup-result').hidden = state === 'idle';
    $('pi-setup-note').textContent = note;
    $('pi-setup-detail').textContent = detail;
    $('pi-setup-detail').hidden = !detail;
    for (const id of ['pi-setup-copy', 'pi-setup-pull']) {
      $(id).classList.toggle('busy', busy === id);
      $(id).disabled = state === 'working' || device?.status !== 'online';
    }
  };
  box.hidden = !device || !server;
  $('pi-setup-auth').checked = false;
  if (device) {
    $('pi-setup-copy').title = 'Copy this computer’s Pi setup to ' + device.name + '. What it replaces there is kept in a backup.';
    $('pi-setup-pull').title = 'Copy ' + device.name + '’s Pi setup to this computer. What it replaces here is kept in a backup.';
  }
  setupState('idle');
  if (device && server && device.status !== 'online') setupState('failed', device.name + ' is offline.');
  const copySetup = async pull => {
    const auth = $('pi-setup-auth').checked;
    if (auth && !confirm(pull
      ? 'Copy ' + device.name + '’s sign-ins and API keys to this computer? They replace the ones here (kept in a backup).'
      : 'Copy your sign-ins and API keys to ' + device.name + '? Anyone who can use that server can then use your accounts.')) return;
    if (pull && !confirm('Replace this computer’s Pi setup with ' + device.name + '’s? Your session folder and packages from folders on this computer stay; everything it replaces is kept in a backup.')) return;
    setupState('working', 'Copying, then installing packages', 'This can take a few minutes.', pull ? 'pi-setup-pull' : 'pi-setup-copy');
    try {
      const result = await (pull ? pi.pullPiSetup : pi.copyPiSetup)(device.id, { includeAuth: auth });
      const left = result.left.map(source => source.split(/[\\/]/).filter(Boolean).pop()).join(', ');
      if (!result.output.ok) setupState('failed', 'Copied, but some packages did not install', result.output.text.split('\n').slice(-3).join(' '));
      else setupState('done', pull ? 'Copied from ' + device.name : 'Copied to ' + device.name, [
        result.copied + ' files' + (result.removed ? ' · ' + result.removed + ' removed' : '') + (auth ? ' · with sign-ins' : ''),
        left ? (pull ? 'Left out packages from folders on ' + device.name + ': ' : 'Left out packages from folders here: ') + left : '',
      ].filter(Boolean).join('\n'));
      if (pull && view === 'packages') loadInstalled(); // the packages listed here just changed
    } catch (err) { setupState('failed', 'Couldn’t copy', cleanError(err)); }
  };
  $('pi-setup-copy').onclick = () => copySetup(false);
  $('pi-setup-pull').onclick = () => copySetup(true);
  $('device-form').onsubmit = async event => {
    event.preventDefault();
    note(server ? 'Checking the connection…' : 'Saving…');
    $('device-save').disabled = true;
    try {
      await pi.putDevice(device?.id ?? null, { name: $('device-name-input').value, url: $('device-url').value, key: $('device-key').value });
      $('device-dialog').close();
      await loadDevices();
    } catch (err) { note(cleanError(err), true); }
    $('device-save').disabled = false;
  };
  $('device-remove').onclick = async () => {
    if (!confirm('Remove ' + device.name + '? Its chats and files stay on it; add it again to reach them.')) return;
    try { await pi.removeDevice(device.id); $('device-dialog').close(); await loadDevices(); refreshHistory(); }
    catch (err) { note(cleanError(err), true); }
  };
  $('device-dialog').showModal();
  // On a touch screen the keyboard comes up only when you tap a field (it would cover the form).
  if (touchScreen.matches) document.activeElement?.blur(); else $('device-name-input').focus();
}
$('device-cancel').onclick = () => $('device-dialog').close();
// Dialogs close on a click outside them (on the dimmed backdrop), as on Escape: a press and release both outside, so
// selecting text in a field and letting go past its edge does not count.
for (const box of document.querySelectorAll('dialog')) {
  const outside = event => {
    if (event.target !== box) return false;
    const r = box.getBoundingClientRect();
    return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom;
  };
  let pressedOutside = false;
  box.addEventListener('pointerdown', event => { pressedOutside = outside(event); });
  box.addEventListener('click', event => {
    if (pressedOutside && outside(event)) { if (box.requestClose) box.requestClose(); else box.close(); }
    pressedOutside = false;
  });
}
// A pasted pairing link (https://server/#key=…) fills in the address and the key.
for (const input of [$('device-url'), $('device-key')]) input.addEventListener('input', () => {
  const match = /^(https?:\/\/[^#\s]+?)\/?#key=([\w-]{24,})$/.exec(input.value.trim());
  if (match) { $('device-url').value = match[1]; $('device-key').value = match[2]; }
});
loadDevices();

// Work: the steps Pi takes between your message and its answer (tool calls, and what it says between them) fold into
// one block per stretch of work. While Pi works its top line is live (the step running, the count, the time) with the
// running command's last lines under it; after, it reads "Worked · 14 steps · 2m 10s" and opens into one line a step.
const stepIcons = {
  read: textureIconHTML('file-text'), bash: textureIconHTML('terminal'), edit: textureIconHTML('pencil'),
  search: textureIconHTML('search'), list: textureIconHTML('folder'), tool: textureIconHTML('wrench'),
  note: textureIconHTML('message-square'),
};
const minutes = ms => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? s + 's' : Math.floor(s / 60) + 'm ' + String(s % 60).padStart(2, '0') + 's'; };
const clock = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
// A path as you'd say it: relative to the open folder when it's inside.
function shortPath(path) {
  if (typeof path !== 'string') return '';
  const folder = $('cwd').title;
  if (folder && (path === folder || path === folder + '/' || path === '.')) return '';
  return folder && path.startsWith(folder + '/') ? path.slice(folder.length + 1) : path;
}
const oneLine = (text, max = 90) => { const line = String(text ?? '').trim().split('\n')[0]; return line.length > max ? line.slice(0, max - 1) + '…' : line; };
// What a step did, in a few words: { icon, verb, what (shown as code), extra }.
function describeStep(name, args = {}) {
  args ??= {};
  switch (name) {
    case 'read': {
      const range = args.offset || args.limit ? ' · lines ' + (args.offset ?? 1) + (args.limit ? '–' + ((args.offset ?? 1) + args.limit - 1) : '+') : '';
      return { icon: 'read', verb: 'Read', what: shortPath(args.path), extra: range };
    }
    case 'bash': return { icon: 'bash', verb: 'Ran', what: oneLine(args.command) };
    case 'edit': return { icon: 'edit', verb: 'Edited', what: shortPath(args.path) };
    case 'write': return { icon: 'edit', verb: 'Wrote', what: shortPath(args.path), extra: typeof args.content === 'string' ? ' · ' + args.content.split('\n').length + ' lines' : '' };
    case 'grep': return { icon: 'search', verb: 'Searched for', what: oneLine(args.pattern, 60), extra: shortPath(args.path) ? ' in ' + shortPath(args.path) : '' };
    case 'find': return { icon: 'search', verb: 'Looked for', what: oneLine(args.pattern, 60), extra: shortPath(args.path) ? ' in ' + shortPath(args.path) : '' };
    case 'ls': return { icon: 'list', verb: 'Listed', what: shortPath(args.path) || '.' };
    case 'schedule_task': return { icon: 'read', verb: { list: 'Checked the schedule', update: 'Changed a scheduled task', delete: 'Deleted a scheduled task' }[args.action] ?? 'Scheduled', what: args.action === 'create' ? args.name ?? '' : '' };
    case 'browser': return { icon: 'search', verb: { open: 'Opened', read: 'Read the web page', click: 'Clicked', type: 'Typed', press: 'Pressed', back: 'Went back', reload: 'Reloaded', console: 'Checked the console', screenshot: 'Looked at the page' }[args.action] ?? 'Used the browser',
      what: oneLine({ open: args.url, type: args.text, press: args.key }[args.action], 60) };
    case 'monitor': return { icon: 'bash', verb: { list: 'Checked what is running', stop: 'Stopped watching' }[args.action] ?? 'Watching', what: args.action === 'start' ? oneLine(args.name || args.command, 60) : '' };
    case 'visualize_read_me': return { icon: 'read', verb: 'Read the widget guide', what: '', extra: Array.isArray(args.modules) && args.modules.length ? ' · ' + args.modules.join(', ') : '' };
    default: {
      const first = Object.values(args).find(v => typeof v === 'string');
      return { icon: 'tool', verb: name, what: first ? oneLine(first, 60) : '' };
    }
  }
}
// What's running now, for the live line: "Running npm test", "Reading renderer.js".
const doing = { monitor: 'Watching', browser: 'Browsing', schedule_task: 'Scheduling', visualize_read_me: 'Reading the widget guide', read: 'Reading', bash: 'Running', edit: 'Editing', write: 'Writing', grep: 'Searching for', find: 'Looking for', ls: 'Listing' };

function workBlock(chat) {
  if (chat.work) return chat.work;
  dropWaiting(chat);
  if (chat === active) { follow(); $('welcome').hidden = true; }
  const article = document.createElement('article');
  article.className = 'message work';
  article.innerHTML = '<details class="work-block"><summary><span class="work-spin"></span><span class="work-title"></span><span class="work-meta"></span></summary><p class="work-tally" hidden></p><ol class="work-steps"></ol></details><pre class="work-tail" hidden></pre>';
  chat.el.append(article);
  const work = { el: article, title: article.querySelector('.work-title'), meta: article.querySelector('.work-meta'), list: article.querySelector('.work-steps'),
    tail: article.querySelector('.work-tail'), steps: 0, failed: 0, running: new Map(), started: null, ended: null, live: false, timer: null,
    read: new Set(), edited: new Set(), ran: 0, searched: 0, cost: 0 };
  chat.work = work;
  placeTodos(chat);
  return work;
}
// What the steps did, counted: "4 files read · 2 edited · 1 command · 3 searches".
function workTally(work) {
  const n = (count, one, many) => count && count + ' ' + (count === 1 ? one : many);
  return [n(work.read.size, 'file read', 'files read'), n(work.edited.size, 'edited', 'edited'), n(work.ran, 'command', 'commands'), n(work.searched, 'search', 'searches')].filter(Boolean);
}
function countStep(work, name, args) {
  const path = typeof args?.path === 'string' ? args.path : '';
  if (name === 'read') work.read.add(path);
  else if (name === 'edit' || name === 'write') work.edited.add(path);
  else if (name === 'bash') work.ran++;
  else if (['grep', 'find', 'ls'].includes(name)) work.searched++;
}
// What this stretch cost: the replies in it, as Pi reported them.
function addCost(work, message) {
  const cost = message?.usage?.cost?.total;
  if (work && Number.isFinite(cost) && cost > 0) work.cost += cost;
}
// Shows the block's top line: live while the chat works, a summary after.
function workHeader(chat, work) {
  const now = work.live ? Date.now() : work.ended;
  const time = work.started && now ? now - work.started : 0;
  const failed = work.failed ? Object.assign(document.createElement('span'), { className: 'work-failed', textContent: work.failed + ' failed' }) : null;
  const meta = (...parts) => work.meta.replaceChildren(...parts.flat().filter(Boolean).flatMap((part, i) => i ? [' · ', part] : [part]));
  const tally = workTally(work), cost = work.cost >= 0.005 ? '$' + work.cost.toFixed(2) : null;
  work.el.classList.toggle('live', work.live);
  const tallyLine = work.el.querySelector('.work-tally');
  tallyLine.textContent = tally.join(' · ');
  tallyLine.hidden = work.live || !tally.length; // a live block shows it on its top line
  if (work.live) {
    const current = [...work.running.values()].pop();
    work.title.textContent = current ? (doing[current.name] ?? 'Using ' + current.name) + (current.step.what ? ' ' + current.step.what : '') : 'Thinking';
    meta(clock(time), cost, failed, tally.length ? tally : work.steps && 'step ' + work.steps); // the tally trims first on a phone
  } else {
    work.title.textContent = 'Worked';
    meta(work.steps + (work.steps === 1 ? ' step' : ' steps'), time >= 1000 && minutes(time), cost, failed);
  }
  work.el.classList.toggle('has-failed', !!work.failed);
}
// at: when a replayed step happened; live events have none, and make the block live while the chat works.
function startWork(chat, work, at) {
  work.started ??= at || Date.now();
  if (at == null && chat.busy) liveWork(chat, work);
}
function liveWork(chat, work) {
  if (work.live) return;
  work.live = true;
  work.timer = setInterval(() => { if (!work.el.isConnected || !work.live) { clearInterval(work.timer); return; } workHeader(chat, work); }, 1000);
  workHeader(chat, work);
}
// The stretch of work is over (an answer, your next message, or Pi stopping): its line becomes the summary.
function endWork(chat, at) {
  const work = chat.work;
  if (!work) return;
  work.live = false; clearInterval(work.timer);
  work.ended = at || work.ended || Date.now();
  work.tail.hidden = true; work.tail.textContent = '';
  workHeader(chat, work);
  chat.work = null;
  showFileCards(chat, work, at);
}
function workStep(chat, { name, args, id, at }) {
  const work = workBlock(chat);
  startWork(chat, work, at);
  const step = describeStep(name, args);
  const li = document.createElement('li');
  li.className = 'work-step running';
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.innerHTML = '<span class="step-icon">' + stepIcons[step.icon] + '</span>';
  const label = document.createElement('span'); label.className = 'step-text';
  label.append(step.verb + (step.what ? ' ' : ''));
  if (step.what) label.append(Object.assign(document.createElement('code'), { textContent: step.what }));
  if (step.extra) label.append(step.extra);
  const stat = document.createElement('span'); stat.className = 'step-stat';
  summary.append(label, stat);
  const pre = document.createElement('pre'); pre.className = 'step-detail';
  pre.textContent = name === 'bash' ? '$ ' + (args?.command ?? '') : name === 'edit' ? '' : JSON.stringify(args, null, 2) ?? '';
  details.append(summary, copyableCode(pre)); // a Copy button, as code in the chat has
  li.append(details);
  work.list.append(li);
  work.steps++;
  countStep(work, name, args);
  const entry = { li, pre, stat, name, args, step, work };
  work.running.set(id, entry);
  chat.tools.set(id, entry);
  if (chat === active) follow();
  workHeader(chat, work);
}
function workUpdate(chat, id, partial) {
  const entry = chat.tools.get(id);
  if (!entry || !entry.work.live) return;
  const text = textOf(partial?.content);
  const lines = text.replace(/\s+$/, '').split('\n').filter(l => l.trim()).slice(-3);
  entry.work.tail.hidden = !lines.length;
  entry.work.tail.textContent = lines.map(l => l.length > 200 ? l.slice(0, 200) + '…' : l).join('\n');
  if (chat === active) follow();
}
// An edit's diff from Pi ("+12 new", "-12 old", " 12 same"), as coloured lines.
function diffView(diff) {
  const box = document.createElement('div'); box.className = 'step-diff';
  let added = 0, removed = 0;
  for (const line of diff.split('\n')) {
    const row = document.createElement('div');
    const sign = line[0];
    row.className = sign === '+' ? 'add' : sign === '-' ? 'del' : 'same';
    if (sign === '+') added++; else if (sign === '-') removed++;
    row.textContent = line;
    box.append(row);
  }
  return { box, added, removed };
}
function workStepEnd(chat, id, result, isError, at) {
  const entry = chat.tools.get(id);
  if (!entry) return;
  chat.tools.delete(id);
  const { li, pre, stat, name, work } = entry;
  if (!isError) noteFiles(work, name, entry.args, textOf(result?.content)); // for the file cards (file-cards.js)
  work.running.delete(id);
  li.classList.remove('running');
  if (isError) { li.classList.add('failed'); work.failed++; stat.textContent = 'failed'; }
  const output = textOf(result?.content);
  if (name === 'edit' && typeof result?.details?.diff === 'string' && !isError) {
    const { box, added, removed } = diffView(result.details.diff);
    pre.parentElement.replaceWith(box); // the diff takes the place of the command's box, Copy and all
    stat.textContent = '+' + added + ' −' + removed;
  } else {
    if (output) pre.textContent += (pre.textContent ? '\n\n' : '') + output;
    if (pre.textContent.length < 200_000) linkify(pre);
  }
  if (!work.running.size) { work.tail.hidden = true; work.tail.textContent = ''; }
  if (at) work.ended = at;
  workHeader(chat, work);
}
// Something Pi said on its way (a reply that goes on to call tools) joins the steps as a note.
function workNote(chat, node, text, at) {
  const work = workBlock(chat);
  startWork(chat, work, at);
  const li = document.createElement('li');
  li.className = 'work-note';
  li.innerHTML = '<span class="step-icon">' + stepIcons.note + '</span>';
  const body = document.createElement('div'); body.className = 'note-body message-body';
  if (node) { body.append(...node.childNodes); node.parentElement.remove(); } else rich(body, text);
  linkify(body);
  li.append(body);
  work.list.append(li);
  workHeader(chat, work);
}
// Before anything shows, a quiet "Thinking · 0:04" line at the end of the chat.
function showWaiting(chat) {
  if (chat.waiting || chat.work) return;
  const line = document.createElement('div');
  line.className = 'work-waiting';
  line.innerHTML = '<span class="work-spin"></span><span>Thinking</span><span class="work-meta"></span>';
  const meta = line.querySelector('.work-meta'), from = Date.now();
  chat.el.append(line);
  chat.waiting = { line, timer: setInterval(() => { if (!line.isConnected) return dropWaiting(chat); meta.textContent = clock(Date.now() - from); }, 1000) };
  placeTodos(chat);
  if (chat === active) follow();
}
function dropWaiting(chat) {
  if (!chat.waiting) return;
  clearInterval(chat.waiting.timer); chat.waiting.line.remove(); chat.waiting = null;
}

function clear(chat = active) {
  dropWaiting(chat);
  if (chat.work) { clearInterval(chat.work.timer); chat.work = null; }
  chat.el.replaceChildren();
  chat.other = chat.viewing = null; // drawn again once the branches are read
  if (chat === active) $('welcome').hidden = false;
  chat.partial = null;
  chat.tools.clear();
  chat.widgets?.clear();
  chat.todos = chat.todoBox = null;
}

function showError(error) { item('Pi notice', 'notice failed').textContent = error.message ?? String(error); }
function error(message, chat = active) { item('Pi notice', 'notice failed', chat).textContent = message; }
function notice(message, chat = active) { item('Texture', 'notice', chat).textContent = message; }
// Extensions announce themselves when Pi starts, often several at once. Consecutive notices fold into one closed line,
// like a work block: "3 notices" and where they came from; opened, one row each, its extension's name set apart.
// Errors stay on their own so they are seen. Notices leave a new chat's welcome up.
function piNotice(message, type, chat = active) {
  message = String(message ?? '').replace(/\x1b\[[0-9;]*m/g, '').trim();
  if (!message) return;
  if (type === 'error') return error(message, chat);
  // Extensions greet each session as it opens; reopening a chat used to show and then drop those, shifting the chat.
  if (chat.opening) return;
  let group = chat.el.lastElementChild;
  if (!group?.matches('details.notice-group')) {
    if (chat === active) follow();
    group = document.createElement('details');
    group.className = 'message notice notice-group';
    group.innerHTML = '<summary>' + textureIconHTML('info')
      + '<span class="notice-title"></span><span class="notice-meta"></span></summary><ol class="notice-list"></ol>';
    group.sources = [];
    chat.el.append(group);
  }
  // "[name] text", as extensions usually write it: the name becomes a label.
  const [, source, text] = /^\[([^\]\n]{1,60})\]\s*([\s\S]*)$/.exec(message) ?? [, '', message];
  const row = document.createElement('li');
  if (source) row.append(Object.assign(document.createElement('span'), { className: 'notice-source', textContent: source }));
  row.append(text || message);
  group.lastElementChild.append(row);
  if (source && !group.sources.includes(source)) group.sources.push(source);
  const count = group.lastElementChild.childElementCount;
  group.querySelector('.notice-title').textContent = count === 1 ? 'Pi notice' : count + ' Pi notices';
  group.querySelector('.notice-meta').textContent = group.sources.length ? group.sources.join(', ') : group.lastElementChild.firstElementChild.textContent.split('\n')[0];
}
// Session cost and stats, from Pi's get_session_stats. Kept per chat and refreshed when a run ends or the chat changes.
const money = cost => '$' + (cost ?? 0).toFixed(cost >= 1 || !cost ? 2 : 4);
const short = n => n == null ? '–' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n);
async function refreshStats(chat = active) {
  if (!chat?.ready || !chats.has(chat.id)) return;
  loadBranches(chat);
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
  $('session-card').hidden = false;
  placeSessionCard();
  refreshStats(chat);
}
function placeSessionCard() {
  const card = $('session-card'), rect = $('status').getBoundingClientRect();
  if (card.hidden) return;
  card.style.left = Math.max(8, Math.min(rect.right - card.offsetWidth, innerWidth - card.offsetWidth - 8)) + 'px';
  card.style.top = Math.max(8, rect.top - card.offsetHeight - 8) + 'px';
}
// A phone's keyboard coming or going moves the cost: the card (and the Quote button) move along with it.
for (const target of [window, window.visualViewport].filter(Boolean)) target.addEventListener('resize', () => {
  placeSessionCard();
  if (!quoteButton.hidden) placeQuoteButton();
});
// The card stays open while the pointer is on the cost or on the card itself; a short delay lets it cross the gap.
let hideCardTimer;
const hideSessionCard = () => { clearTimeout(hideCardTimer); $('session-card').hidden = true; };
const hideSessionCardSoon = () => { clearTimeout(hideCardTimer); hideCardTimer = setTimeout(hideSessionCard, 200); };
const keepSessionCard = () => clearTimeout(hideCardTimer);
// On a touch screen there is no hovering: a tap on the cost opens or closes the card, without taking focus from the
// message box (so an open keyboard stays), and a tap anywhere else closes it.
$('status').addEventListener('mouseenter', () => { if (touchScreen.matches) return; keepSessionCard(); if ($('session-card').hidden) showSessionCard(); });
$('status').addEventListener('focus', () => { if (!touchScreen.matches) showSessionCard(); });
$('status').addEventListener('mouseleave', () => { if (!touchScreen.matches) hideSessionCardSoon(); });
$('status').addEventListener('blur', () => { if (!touchScreen.matches) hideSessionCard(); });
$('session-card').addEventListener('mouseenter', keepSessionCard);
$('session-card').addEventListener('mouseleave', () => { if (!touchScreen.matches) hideSessionCardSoon(); });
keepsKeyboard($('status'));
keepsKeyboard($('session-card'));
$('status').addEventListener('click', () => { if (touchScreen.matches) { if ($('session-card').hidden) showSessionCard(); else hideSessionCard(); } });
document.addEventListener('mousedown', event => {
  if (!touchScreen.matches || $('session-card').hidden || event.target.closest('#status, #session-card')) return;
  hideSessionCard(); keepKeyboard(event);
}, true);

// The footer shows the model and its thinking level, as Pi's own footer does. Click either to change it.
const noModel = model => !model || model.provider === 'unknown'; // which is what Pi calls having none
function showModel(chat) {
  if (chat !== active) return;
  const model = noModel(chat.model) ? null : chat.model;
  const name = model ? model.name ?? model.id : chat.ready ? 'No model selected' : '';
  const level = model && chat.thinking;
  $('model-name').textContent = name;
  $('model-name').hidden = !name;
  $('model-name').title = model ? 'Change model (' + model.provider + '/' + model.id + ')' : 'Choose a model';
  $('thinking-level').textContent = level || '';
  $('thinking-level').hidden = $('model-sep').hidden = !level;
  $('model-name').disabled = $('thinking-level').disabled = !chat.ready || !!chat.opening;
}
// What you pick also becomes the default for new chats on the chat's device, as Pi's own pickers do. A model switch
// brings back the thinking level you last used with that model, which then becomes the default level too.
function saveDefaults(chat, defaults) {
  api(chat.device).saveDefaults?.(defaults).catch(err => error('Couldn’t save this as the default for new chats: ' + cleanError(err), chat));
}
// Each model's thinking level, as you last picked it (kept on this device): switching to a model brings its level back,
// rather than whatever the last model had.
const thinkingKey = model => model && (model.provider ? model.provider + '/' : '') + model.id;
const thinkingByModel = (() => { try { return JSON.parse(localStorage.getItem('thinkingByModel') || '{}') ?? {}; } catch { return {}; } })();
function rememberThinking(model, level) {
  if (!thinkingKey(model) || !level) return;
  thinkingByModel[thinkingKey(model)] = level;
  try { localStorage.setItem('thinkingByModel', JSON.stringify(thinkingByModel)); } catch {}
}
async function setModel(chat, provider, modelId) {
  const model = await rpc('set_model', { provider, modelId }, chat);
  chat.model = model;
  // A new model may not offer the current thinking level; Pi adjusts it, so read it back. Then the level you last
  // used with this model, if it had one and offers it still.
  chat.thinking = (await rpc('get_state', undefined, chat))?.thinkingLevel ?? chat.thinking;
  const remembered = thinkingByModel[thinkingKey(model)];
  if (remembered && remembered !== chat.thinking) {
    const { levels = [] } = await rpc('get_available_thinking_levels', undefined, chat).catch(() => ({}));
    if (levels.includes(remembered)) {
      await rpc('set_thinking_level', { level: remembered }, chat);
      chat.thinking = (await rpc('get_state', undefined, chat))?.thinkingLevel ?? remembered;
    }
  }
  saveDefaults(chat, { provider: model.provider ?? provider, modelId: model.id ?? modelId, ...(remembered ? { thinkingLevel: chat.thinking } : {}) });
  showModel(chat);
  if (chat === active) promptPicker.deleteCache('thinking');
  return model;
}
async function setThinking(chat, level) {
  await rpc('set_thinking_level', { level }, chat);
  chat.thinking = (await rpc('get_state', undefined, chat))?.thinkingLevel ?? level;
  rememberThinking(chat.model, chat.thinking);
  saveDefaults(chat, { thinkingLevel: chat.thinking });
  showModel(chat);
}

// The picker: a small menu above the footer, with a filter for long lists. Resolves with the chosen item or null.
let closePicker;
// star: when given, each row has a star (item.starred) that toggles without choosing; star(item) saves it. Starred
// rows come first, in their own order.
function pickFrom(anchor, items, { filter = false, star, onPreview } = {}) {
  closePicker?.(null);
  const box = $('picker'), list = $('picker-list'), input = $('picker-filter');
  const original = items; // starred ones keep the list's own order, however they were starred
  const sort = () => { if (star) items = [...original.filter(item => item.starred), ...original.filter(item => !item.starred)]; };
  sort();
  let shown = items, selected = Math.max(0, items.findIndex(item => item.current));
  return new Promise(resolve => {
    // Highlight an item; scroll it into view only for the keyboard, so hovering a half-visible row doesn't scroll the list under the mouse.
    const select = (i, scroll) => {
      list.children[selected]?.classList.remove('selected');
      selected = i;
      list.children[selected]?.classList.add('selected');
      if (scroll) list.children[selected]?.scrollIntoView({ block: 'nearest' });
      if (shown[selected]) onPreview?.(shown[selected]);
    };
    const render = () => {
      list.replaceChildren(...shown.map((item, i) => {
        const li = document.createElement('li');
        li.setAttribute('role', 'option');
        li.setAttribute('aria-checked', String(!!item.current));
        li.className = i === selected ? 'selected' : '';
        if (item.swatch) {
          const swatch = document.createElement('span');
          swatch.className = 'theme-swatch';
          swatch.setAttribute('aria-hidden', 'true');
          for (const color of item.swatch) { const dot = document.createElement('i'); dot.style.background = color; swatch.append(dot); }
          li.append(swatch);
        }
        const label = document.createElement('span'); label.textContent = item.label;
        li.append(label);
        // A model's provider shows as its logo where there is one (provider-icons.js), named for screen readers and on hover.
        const mark = item.provider && typeof providerMarkFor === 'function' && providerMarkFor(item.provider);
        if (mark) {
          const note = document.createElement('span'); note.className = 'picker-note picker-mark'; note.title = item.note;
          note.innerHTML = '<svg viewBox="0 0 24 24" fill-rule="evenodd" aria-hidden="true">' + mark + '</svg>'; // fixed paths
          note.append(Object.assign(document.createElement('span'), { className: 'sr-only', textContent: item.note }));
          li.append(note);
        } else if (item.note) { const note = document.createElement('span'); note.className = 'picker-note'; note.textContent = item.note; li.append(note); }
        if (item.action) li.classList.add('picker-action');
        if (star && !item.action) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'picker-star' + (item.starred ? ' on' : '');
          if (item.revealed) li.classList.add('reveal');
          button.title = item.starred ? 'Unstar' : 'Star: keep it at the top';
          button.setAttribute('aria-label', button.title);
          button.setAttribute('aria-pressed', String(!!item.starred));
          button.innerHTML = textureIconHTML('star') + '<span class="picker-check" aria-hidden="true">✓</span>';
          // Toggles in place: the row stays highlighted where the list moves it, and the picker stays open.
          button.onmousedown = event => {
            event.preventDefault(); event.stopPropagation();
            item.starred = !item.starred;
            item.revealed = true; // its star stays in view (over the current model's ✓) until the picker closes
            star(item);
            sort();
            const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
            shown = items.filter(it => it.action || words.every(word => (it.label + ' ' + (it.note ?? '')).toLowerCase().includes(word)));
            selected = Math.max(0, shown.indexOf(item));
            render();
          };
          button.onclick = event => event.stopPropagation();
          li.append(button);
        }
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
    const onOutside = event => { if (!box.contains(event.target) && event.target !== anchor) { keepKeyboard(event); done(null); } };
    const done = item => {
      closePicker = undefined;
      box.hidden = true;
      anchor.removeAttribute('aria-expanded');
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('mousedown', onOutside, true);
      visualViewport?.removeEventListener('resize', place);
      removeEventListener('resize', place);
      resolve(item);
    };
    closePicker = done;
    input.hidden = !filter;
    box.classList.toggle('narrow', !filter);
    input.value = '';
    input.oninput = () => {
      const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
      shown = items.filter(item => item.action || words.every(word => (item.label + ' ' + (item.note ?? '')).toLowerCase().includes(word)));
      selected = 0; render();
      if (shown[0]) onPreview?.(shown[0]);
    };
    box.hidden = false;
    anchor.setAttribute('aria-expanded', 'true');
    render();
    // Above its button, and no taller than the room there. Placed again when the window changes size: on a phone the
    // keyboard opening for the filter shrinks the page, and the picker then has to sit higher and be shorter.
    const place = () => {
      const rect = anchor.getBoundingClientRect();
      const above = rect.top - 14;
      const below = innerHeight - rect.bottom - 14;
      const openBelow = below > above && above < 240;
      // At most the room on the chosen side, and on a phone at most half of what the keyboard leaves visible, so it
      // stays clear of the status bar.
      const room = Math.min(420, openBelow ? below : above, touchScreen.matches ? (visualViewport?.height ?? innerHeight) * 0.5 : Infinity);
      box.style.maxHeight = Math.max(140, room) + 'px';
      const preferredLeft = rect.right < box.offsetWidth + 8 ? rect.left : rect.right - box.offsetWidth;
      box.style.left = Math.max(8, Math.min(preferredLeft, innerWidth - box.offsetWidth - 8)) + 'px';
      box.style.top = (openBelow ? Math.min(innerHeight - box.offsetHeight - 8, rect.bottom + 6) : Math.max(8, rect.top - box.offsetHeight - 6)) + 'px';
      list.children[selected]?.scrollIntoView({ block: 'nearest' });
    };
    place();
    visualViewport?.addEventListener('resize', place);
    addEventListener('resize', place);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('mousedown', onOutside, true);
    // On a touch screen the filter waits for a tap, rather than bringing up the keyboard over a short list, and a
    // keyboard that is up stays up: moving focus off the message box would put it away.
    const touch = matchMedia('(pointer: coarse)').matches;
    if (!touch || document.activeElement !== prompt) (filter && !touch ? input : list).focus?.({ preventScroll: true });
  });
}
// The footer pickers leave the keyboard as they found it on a touch screen: pressing them does not take focus from the
// message box, and afterwards the message box gets focus back only if it had it (elsewhere it always does).
const keepFocus = () => !matchMedia('(pointer: coarse)').matches || document.activeElement === prompt;
for (const id of ['model-name', 'thinking-level']) $(id).addEventListener('mousedown', event => event.preventDefault());
// Starred models, kept on this device as "provider/id": they come first in the model picker.
function starredModels() {
  try { return new Set(JSON.parse(localStorage.getItem('starredModels')) ?? []); } catch { return new Set(); }
}
function starModel(model, on) {
  const all = starredModels(), key = model.provider + '/' + model.id;
  if (on) all.add(key); else all.delete(key);
  localStorage.setItem('starredModels', JSON.stringify([...all]));
}
$('model-name').onclick = async () => {
  const chat = active, refocus = keepFocus();
  if (closePicker) return closePicker(null);
  try {
    const { models } = await rpc('get_available_models', undefined, chat);
    const starred = starredModels();
    const choice = await pickFrom($('model-name'), models.map(m => ({
      label: m.name ?? m.id, note: m.provider, provider: m.provider, model: m, starred: starred.has(m.provider + '/' + m.id),
      current: chat.model?.provider === m.provider && chat.model?.id === m.id,
    })).concat({ label: 'Sign in to a provider…', action: 'login' }), { filter: models.length > 8, star: item => starModel(item.model, item.starred) });
    if (choice?.action === 'login') return void openLogin('login');
    if (choice && !choice.current) await setModel(chat, choice.model.provider, choice.model.id);
  } catch (err) { error(err.message ?? String(err), chat); }
  if (chat === active && refocus) prompt.focus();
};
$('thinking-level').onclick = async () => {
  const chat = active, refocus = keepFocus();
  if (closePicker) return closePicker(null);
  try {
    const { levels } = await rpc('get_available_thinking_levels', undefined, chat);
    const choice = await pickFrom($('thinking-level'), levels.map(level => ({ label: level, current: level === chat.thinking })));
    if (choice && !choice.current) await setThinking(chat, choice.label);
  } catch (err) { error(err.message ?? String(err), chat); }
  if (chat === active && refocus) prompt.focus();
};

// Each open chat has its own Pi process (see main.cjs) with its own transcript, state and draft. Only the chat in
// front and chats still working stay open; an idle chat is closed when you leave it, since Pi has saved it.
const chats = new Map();
let active;
// The chat you are leaving hands its Pi to the new one when it is idle, so opening a chat does not wait for Pi to
// start. A new chat then starts a fresh session on it; a saved one switches to its session.
// A Pi on another device cannot be handed over: only chats on the same device share one.
const canHandOver = (chat, device) => chat && chat.device === device && chat.ready && !keepsPi(chat) && !chat.opening && !chat.handedOver;
// Chats run on a device: this computer ('local') or one of your Texture servers, reached through main (devices.cjs).
// api(device) has the chat calls for one; on the web and phone, pi itself is the server and every chat is 'local'.
const deviceApis = new Map();
function api(device) {
  if (!device || device === 'local') return pi;
  if (!deviceApis.has(device)) {
    const call = method => (...args) => pi.deviceCall(device, method, args);
    deviceApis.set(device, Object.fromEntries(['openChat', 'adoptChat', 'closeChat', 'running', 'attachChat', 'prompt', 'queue', 'stopMonitor', 'branches', 'branchMessages', 'nameBranch', 'goToBranch', 'abort', 'rpc', 'reply', 'readTranscript', 'saveDefaults', 'searchSessions'].map(m => [m, call(m)])));
  }
  return deviceApis.get(device);
}
function createChat({ from, fresh, attach, device = attach?.device ?? workDevice() } = {}) {
  const chat = { id: attach?.chatId ?? crypto.randomUUID(), device, el: document.createElement('section'), ready: false, busy: false, opening: false,
    partial: null, tools: new Map(), title: '', draft: '', attachments: [], scrollTop: 0, pinned: true };
  chat.whenReady = new Promise(resolve => { chat.resolveReady = resolve; });
  chat.el.className = 'chat';
  chat.el.hidden = true;
  transcripts.append(chat.el);
  chats.set(chat.id, chat);
  const start = () => api(device).openChat(chat.id).catch(err => { chat.resolveReady(false); error(err.message ?? String(err), chat); });
  if (attach) { rejoin(chat, attach); return chat; }
  if (!canHandOver(from, device)) { start(); return chat; }
  from.handedOver = true;
  Object.assign(chat, { opening: true, model: from.model, thinking: from.thinking });
  api(device).adoptChat(from.id, chat.id).then(async adopted => {
    if (!adopted) return start();
    if (!fresh) return;
    try {
      if (!await chat.whenReady) return;
      await rpc('new_session', undefined, chat);
      await syncState(chat);
    } catch (err) { if (chats.has(chat.id)) error(err.message ?? String(err), chat); }
    chat.opening = false;
    if (chat === active) { controls(); focusPrompt(); }
  }, start);
  return chat;
}
// On a Texture server, chats keep running while you are away: a page that (re)connects joins them again, showing
// their messages so far and whatever they are still doing.
// The connection can go again while it does: then it starts over (joining: only the latest one goes on).
const connectionLost = err => /^(?:Lost the connection to|Can’t reach) /.test(cleanError(err));
async function rejoin(chat, info) {
  const joining = chat.joining = {};
  Object.assign(chat, { opening: true, busy: !!info.busy, runStarted: info.ran ? Date.now() - info.ran : null, sessionFile: info.sessionFile ?? chat.sessionFile });
  try {
    const joined = await api(chat.device).attachChat(chat.id);
    if (!joined) throw Error('This chat stopped on the server.');
    chat.busy = !!joined.busy;
    chat.queue = joined.queue;
    setMonitors(chat, joined.watch);
    if (!await chat.whenReady) return;
    const partial = chat.partial;
    await reloadTranscript(chat);
    if (chat.busy && partial?.node) { chat.el.append(partial.node.closest('.message')); chat.partial = partial; }
    await syncState(chat);
  } catch (err) {
    if (chat.joining !== joining || chats.get(chat.id) !== chat) return;
    if (connectionLost(err)) return void setTimeout(() => { if (chat.joining === joining && chats.get(chat.id) === chat) rejoin(chat, info); }, 500);
    error(err.message ?? String(err), chat);
  }
  if (chat.joining !== joining) return;
  chat.opening = false;
  if (chat === active) controls();
}
// show: false when a chat of this folder is about to open (from the sidebar), so nothing else flashes up first.
async function startFolder(show = true) {
  const running = (pi.running ? await pi.running().catch(() => []) : []).filter(info => !info.unattended); // a scheduled task's run waits in the sidebar
  if (!running.length) return show && activate(createChat());
  let front;
  for (const info of running) {
    const chat = createChat({ attach: info });
    if (!front || info.busy) front = chat;
  }
  if (show) activate(front);
}
// After the connection was down too long to catch up on what happened: rejoin the chats still running, and reopen
// (from its saved session) the one in front if the server stopped it meanwhile.
async function resync(device = 'local') {
  for (const [id, request] of pending) if (request.chat.device === device) { pending.delete(id); request.reject(Error('Lost the connection to the server')); }
  const running = await api(device).running().catch(err => connectionLost(err) ? 'lost' : null);
  // Lost again before it answered: what was missed is still missed.
  if (running === 'lost') return void setTimeout(() => { if ([...chats.values()].some(c => c.device === device)) resync(device); }, 500);
  if (!running) return;
  const byId = new Map(running.map(r => [r.chatId, { ...r, device }]));
  const front = active?.device === device ? active : null;
  for (const chat of [...chats.values()].filter(c => c.device === device)) {
    const info = byId.get(chat.id);
    if (info) { chat.ready = false; chat.whenReady = new Promise(resolve => { chat.resolveReady = resolve; }); rejoin(chat, info); continue; }
    if (chat !== front) { closeChat(chat); continue; }
  }
  if (front && !byId.has(front.id)) {
    chats.delete(front.id);
    if (front.sessionFile) await openSaved(front.sessionFile, device); else activate(createChat({ device }));
    front.el.remove();
  }
  controls(); refreshHistory();
}
let leaving = null; // the chat left on screen while a folder switch opens another one (see onEvent)
// Unsent text (and what it replies to) is kept on this device as you type, per chat: by its saved session, or as "the
// new chat" on its device before you have sent anything in it. It comes back after a quit, a crash or Android closing the app, and
// goes once sent. A week-old draft is dropped. (Not in the smoke test, which must not touch your own drafts.)
const draftStore = window.$$smokeDataDir ? new Map() : null;
// Pi names a new chat's file at once, but writes it only with the first message; until then it is "new".
const unsent = chat => !chat.sessionFile || !chat.opening && !chat.el.querySelector('.message.user') && !sessions.some(s => s.path === chat.sessionFile);
const draftKey = chat => (chat.device ?? 'local') + '|' + (unsent(chat) ? 'new' : chat.sessionFile);
function readDrafts() {
  if (draftStore) return Object.fromEntries(draftStore);
  try { return JSON.parse(localStorage.getItem('drafts')) ?? {}; } catch { return {}; }
}
function storeDraft(chat, text, quoted = []) {
  if (!chat) return;
  const all = readDrafts(), key = draftKey(chat), week = Date.now() - 7 * 864e5;
  for (const [k, d] of Object.entries(all)) if (!(d.at > week)) delete all[k];
  // While you edit a sent message, the box has that, and your draft waits (see startEdit in branches.js).
  const edit = chat.edit ? { id: chat.edit, text } : chat.editDraft;
  if (chat.edit) { text = chat.kept.text; quoted = chat.kept.replies; }
  if (text.trim() || quoted.length || edit) all[key] = { text, replies: quoted, edit, at: Date.now() }; else delete all[key];
  if (draftStore) { draftStore.clear(); for (const [k, d] of Object.entries(all)) draftStore.set(k, d); }
  else try { localStorage.setItem('drafts', JSON.stringify(all)); } catch {}
}
// Puts a kept draft back into the chat in front, if nothing has been written there since. The new chat's draft comes
// back only into the chat the app starts with, not into every new chat after it.
function restoreDraft(chat, startup = false) {
  if (chat !== active || chat.edit || prompt.value.trim() || replies.length || unsent(chat) && !startup) return;
  const kept = readDrafts()[draftKey(chat)];
  if (!kept) return;
  chat.editDraft = kept.edit; // goes on once the branches are read
  prompt.value = kept.text ?? '';
  replies = kept.replies ?? []; renderReplies();
  prompt.dispatchEvent(new Event('input'));
}
let draftTimer;
const saveDraftSoon = () => { clearTimeout(draftTimer); const chat = active; draftTimer = setTimeout(() => storeDraft(chat, prompt.value, replies), 300); };
const saveDraftNow = () => { clearTimeout(draftTimer); storeDraft(active, prompt.value, replies); };
prompt.addEventListener('input', saveDraftSoon);
// Going to the background is often the last chance on a phone.
addEventListener('pagehide', saveDraftNow);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveDraftNow(); });

function activate(chat) {
  showView(null);
  if (active !== chat) closeFind(false); // a search belongs to the chat it was made in
  if (leaving) { leaving.el.remove(); leaving = null; }
  if (active === chat) return;
  const first = !active;
  if (active) {
    saveDraftNow();
    Object.assign(active, { draft: prompt.value, attachments, replies, scrollTop: scroll.scrollTop, pinned });
    active.el.hidden = true;
  }
  active = chat;
  chat.el.hidden = false;
  androidNotify('clear', { tag: chat.sessionFile || chat.id })?.catch(() => {}); // you're here now
  prompt.value = first ? chat.draft || prompt.value : chat.draft; // what you typed while the app started up stays
  attachments = chat.attachments; renderAttachments();
  replies = chat.replies ?? []; renderReplies();
  restoreDraft(chat, first);
  saveDraftSoon(); // keeps what was typed while the app started up
  $('welcome').hidden = [...chat.el.children].some(el => !el.matches('.notice'));
  showModel(chat);
  promptPicker.deleteCache('thinking'); promptPicker.deleteCache('fork'); hideMenu();
  pinned = chat.pinned;
  scroll.scrollTop = chat.pinned ? scroll.scrollHeight : chat.scrollTop;
  showToBottom();
  for (const other of [...chats.values()]) if (other !== chat && !keepsPi(other)) closeChat(other);
  controls();
  if (chat.ready) focusPrompt();
}
function closeChat(chat) {
  chats.delete(chat.id);
  chat.el.remove();
  if (!chat.handedOver) api(chat.device).closeChat(chat.id).catch(() => {});
  for (const [id, request] of pending) if (request.chat === chat) { pending.delete(id); request.reject(Error('Chat closed')); }
}

const pending = new Map();
function rpc(type, params, chat = active) {
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, chat });
    api(chat.device).rpc(chat.id, id, type, params).catch(err => { pending.delete(id); reject(err); });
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
  replayMessages(chat, messages);
  if (chat === active) { renderForks(); pinned = true; scroll.scrollTop = scroll.scrollHeight; }
}
// Draws saved messages at the end of a chat (or of the branch being looked at: see viewBranch).
function replayMessages(chat, messages) {
  const replay = event => onEvent({ ...event, chat });
  // at: when it happened, so a replayed block's time is the real one.
  for (const message of messages) {
    const at = message.timestamp ?? 0;
    if (message.role === 'user' || message.role === 'assistant' || message.role === 'custom') {
      replay({ type: 'message_start', message, at });
      replay({ type: 'message_end', message, at });
    }
    if (message.role === 'assistant' && Array.isArray(message.content)) {
      for (const block of message.content) {
        if (block.type === 'toolCall') replay({ type: 'tool_execution_start', toolCallId: block.id, toolName: block.name, args: block.arguments, at });
      }
    }
    if (message.role === 'toolResult') replay({ type: 'tool_execution_end', toolCallId: message.toolCallId, toolName: message.toolName, result: { content: message.content, details: message.details }, isError: message.isError, at });
  }
  // A chat still working keeps its last block live (its steps so far are in); otherwise it's done.
  if (chat.busy && chat.work) liveWork(chat, chat.work); else { endWork(chat); chat.tools.clear(); }
}
// Reads the session a chat's Pi now has open, so the footer and history follow it.
async function syncState(chat = active) {
  const state = await rpc('get_state', undefined, chat);
  const unsaved = !chat.sessionFile;
  Object.assign(chat, { sessionFile: state.sessionFile, model: state.model, thinking: state.thinkingLevel });
  if (unsaved && chat.sessionFile) restoreDraft(chat);
  showModel(chat);
  if (chat === active) { promptPicker.deleteCache('thinking'); promptPicker.deleteCache('fork'); }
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
// With servers, the folder's chats on them are listed too (each where it is now: a moved chat has a copy on both).
// Refreshes overlap; one that started earlier but finished later must not put back an older list.
let historyRound = 0, historyShown = 0;
async function refreshHistory() {
  const round = ++historyRound;
  await loadOwner();
  let all;
  try { all = await pi.sessions(); } catch { all = []; }
  for (const s of all) s.device = 'local';
  if (round < historyShown) return;
  // Your chats show straight away; a linked server's join when it answers, which can take a while when it is
  // slow or out of reach. Until then the server chats already listed stay.
  const servers = deviceList.some(d => d.kind === 'server');
  if (servers) {
    historyShown = round;
    sessions = [...all, ...sessions.filter(s => s.device !== 'local' && !all.some(o => o.path.split(/[\\/]/).pop() === s.path.split(/[\\/]/).pop()))]
      .sort((a, b) => b.modified - a.modified);
    renderHistory();
  }
  const remote = servers ? await pi.deviceSessions().catch(() => null) : null;
  if (remote) linkedOwners = remote.owners ?? {};
  if (remote?.lists.length) {
    for (const { device, cwd, folder, offered, sessions: list, running } of remote.lists) {
      const where = cwd ? { here: false, cwd, folder, offered } : {}; // another folder's chats, kept on a server
      for (const s of list) all.push({ ...s, ...where, device, working: s.working || running.some(r => r.sessionFile === s.path && r.busy) });
    }
    const fileName = path => path.split(/[\\/]/).pop();
    // Both sides have a copy of each chat that moved: the list shows the one where its project is.
    const ownerOf = s => s.here === false ? linkedOwners[s.cwd] ?? 'local' : project.owner;
    // A server's own project (offered) isn't linked to a folder here: where one here has the same chat, that one shows.
    all = all.filter(s => (s.device === ownerOf(s) && !s.offered) || !all.some(o => o !== s && fileName(o.path) === fileName(s.path)));
    all.sort((a, b) => b.modified - a.modified);
  }
  if (round < historyShown) return;
  historyShown = round;
  sessions = all;
  renderHistory();
}
// Folders folded away in the sidebar, by path, kept for next time.
// The smoke test shares your profile, so there it neither uses nor changes yours.
const smokeTest = !!window.$$smokeDataDir;
const foldedFolders = new Set(smokeTest ? [] : JSON.parse(localStorage.getItem('foldedFolders') || '[]'));
function foldFolder(cwd) {
  if (!cwd) return;
  if (foldedFolders.has(cwd)) foldedFolders.delete(cwd); else foldedFolders.add(cwd);
  if (!smokeTest) localStorage.setItem('foldedFolders', JSON.stringify([...foldedFolders]));
  renderHistory();
}
// A new chat in a folder of the sidebar: this one, or another (switching to it, as opening one of its chats does).
async function newChatIn(cwd) {
  if (foldedFolders.has(cwd)) foldFolder(cwd);
  if (cwd === $('cwd').title) return $('new').click();
  if (!pi.remote && [...chats.values()].some(keepsPi)) return notice('Wait for the running chat to finish before starting a chat in another folder.');
  openingElsewhere = cwd;
  try {
    await (pi.openLinkedFolder && cwd in linkedOwners ? pi.openLinkedFolder(cwd) : pi.openListedFolder(cwd));
    for (let i = 0; i < 100 && $('cwd').title !== cwd; i++) await new Promise(resolve => setTimeout(resolve, 20));
    await loadOwner();
    activate(createChat());
    focusPrompt();
  } catch (err) {
    if (!active) activate(createChat());
    error(cleanError(err));
  } finally { openingElsewhere = null; }
}
// Output artifacts only (excludes edited HTML source files like index.html).
const GENERATED_FILE_EXT = /\.(?:pdf|docx?|dotx|pptx?|ppsx|potx|xlsx?|csv|tsv|odt|ods|odp|rtf|epub|pages|numbers|mp4|webm|mov|mp3|wav|m4a|ogg|png|jpe?g|gif|webp|svg|bmp|avif)$/i;
function getActiveChatArtifacts() {
  if (!active?.el) return [];
  const items = [];
  for (const card of active.el.querySelectorAll('.file-card')) {
    const path = card.dataset.path ?? '';
    if (!path || !GENERATED_FILE_EXT.test(path)) continue;
    const title = card.querySelector('.file-name')?.textContent?.trim() || path.split(/[\\/]/).pop() || 'File';
    items.push({ kind: 'file', title, path, el: card });
  }
  for (const card of active.el.querySelectorAll('.artifact')) {
    const title = card.querySelector('.artifact-name')?.textContent?.trim() || 'Webpage';
    items.push({ kind: 'webpage', title, path: null, el: card });
  }
  for (const card of active.el.querySelectorAll('.widget')) {
    const title = card.querySelector('.widget-name')?.textContent?.trim() || 'Widget';
    items.push({ kind: 'widget', title, path: null, el: card });
  }
  return items;
}
let lastChatActiveSig = '';
function currentChatPayload() {
  if (!active?.sessionFile) return { chat: null, artifacts: [] };
  const s = sessions.find(x => x.path === active.sessionFile);
  const info = normalizeSidebarRow({
    ...(s ?? {}),
    path: active.sessionFile,
    label: s?.name || s?.title || active.title || 'Untitled chat',
    chat: active,
  });
  return {
    chat: {
      key: info.key,
      path: info.path,
      device: info.device,
      label: info.label,
      folder: info.folder,
      modified: info.modified,
      active: true,
    },
    artifacts: getActiveChatArtifacts().map(({ kind, title, path }, index) => ({ index, kind, title, path })),
  };
}
function savedChatSummaries() {
  const open = [...chats.values()];
  return sessions.map(s => {
    const row = normalizeSidebarRow({ ...s, label: s.name || s.title || 'Untitled chat', chat: open.find(c => c.sessionFile === s.path) });
    return {
      key: row.key,
      path: row.path,
      device: row.device,
      label: row.label,
      folder: row.folder,
      modified: row.modified,
      active: row.active,
    };
  }).filter(r => !!r.key);
}
function emitChatActiveIfChanged() {
  if (typeof plugins === 'undefined') return;
  const payload = currentChatPayload();
  const sig = JSON.stringify(payload);
  if (sig === lastChatActiveSig) return;
  lastChatActiveSig = sig;
  plugins.emit('chat:active', payload);
}
// Generic sidebar hooks so plugins (bookmarks, scoped workspaces, archive/delete) can render pinned sections,
// add per-chat row actions, and apply a beframe-style scope filter without touching history internals.
const sidebarRowActions = [];
let sidebarScopeFilter = null;
const sidebarRowKey = row => row?.path ? ((row.device ?? 'local') + '\n' + row.path) : null;
const normalizeSidebarRow = row => {
  const current = !!(row.chat && row.chat === active && !view);
  const busy = !!(row.chat?.busy || (!row.chat && row.working));
  const watching = !!row.chat?.monitors?.length;
  const unreadKind = unread.has(row.path) ? 'done' : (row.unread || null);
  return {
    key: sidebarRowKey(row),
    path: row.path ?? null,
    device: row.device ?? 'local',
    label: row.label,
    title: row.title ?? row.label,
    cwd: row.here === false ? row.cwd : $('cwd').title,
    folder: row.here === false ? row.folder : $('cwd').textContent,
    modified: row.modified ?? 0,
    parent: row.parent ?? null,
    branch: row.branch ?? null,
    active: current,
    busy,
    watching,
    unread: unreadKind,
    _raw: row,
  };
};
window.textureSidebar = {
  get slot() { return $('sidebar-plugins'); },
  get smokeTest() { return smokeTest; },
  ago: ts => ts ? ago(ts) : '',
  keyOf: (device, path) => path ? ((device ?? 'local') + '\n' + path) : null,
  registerRowAction(fn) {
    if (typeof fn !== 'function') return () => {};
    sidebarRowActions.push(fn);
    renderHistory();
    return () => {
      const i = sidebarRowActions.indexOf(fn);
      if (i !== -1) sidebarRowActions.splice(i, 1);
      renderHistory();
    };
  },
  setFilter(fn) {
    sidebarScopeFilter = typeof fn === 'function' ? fn : null;
    renderHistory();
  },
  openChat(info) {
    if (!info) return;
    if (info._raw?.chat) return activate(info._raw.chat);
    const open = info.path && [...chats.values()].find(c => c.sessionFile === info.path);
    if (open) return activate(open);
    if (info.path) return openSaved(info.path);
  },
  getActiveChat() {
    if (!active?.sessionFile) return null;
    const s = sessions.find(x => x.path === active.sessionFile);
    return normalizeSidebarRow({
      ...(s ?? {}),
      path: active.sessionFile,
      label: s?.name || s?.title || active.title || 'Untitled chat',
      chat: active,
    });
  },
  refresh: () => renderHistory(),
  notice: msg => notice(msg),
};
function renderHistory() {
  const open = [...chats.values()];
  const rows = sessions.map(s => ({ ...s, label: s.name || s.title || 'Untitled chat', chat: open.find(c => c.sessionFile === s.path) }));
  for (const chat of open) if (!rows.some(row => row.chat === chat)) rows.unshift({ label: chat.title || 'New chat', chat });
  // The top bar and window title name what is in front: the chat, or Packages.
  const shown = view ? viewTitles[view] : rows.find(row => row.chat && row.chat === active)?.label ?? leaving?.title ?? 'Texture';
  $('chat-title').textContent = shown;
  $('fork-banner').classList.toggle('in-view', !!view); // Packages and Usage take the bar
  // A view takes the bar: its name is the title, the chat's device and search mean nothing there, and Usage puts
  // its period and Refresh there.
  document.body.classList.toggle('in-view', !!view);
  document.body.dataset.view = view ?? '';
  $('rename').disabled = !!view || !active?.ready || !!active?.opening;
  $('rename').title = $('rename').disabled ? shown : 'Rename “' + shown + '”';
  document.title = shown === 'Texture' ? 'Texture · Pi' : shown + ' · Texture';
  // Your folders' chats, each under its folder's name, the folder you last sent a message in first: opening a folder
  // or a chat doesn't move it up, sending does. Opening a chat of another folder switches to it (see openSaved).
  const historyItem = row => {
    const li = document.createElement('li');
    const button = document.createElement('button');
    const current = row.chat && row.chat === active && !view;
    button.type = 'button';
    button.className = 'side-item' + (current ? ' active' : '');
    button.title = row.title ?? row.label;
    if (row.path) button.dataset.path = row.path;
    if (current) button.setAttribute('aria-current', 'true');
    const label = document.createElement('span'); label.className = 'history-title'; label.textContent = row.label;
    if (row.parent) {
      const from = sessions.find(s => s.path === row.parent);
      label.textContent = '↳ ' + (row.branch || row.label);
      button.title = 'Fork of ' + (from ? from.name || from.title || 'Untitled chat' : 'another chat');
    }
    const state = document.createElement('span');
    if (row.chat?.busy || (!row.chat && row.working)) { state.className = 'history-working'; state.textContent = 'Working'; }
    else if (row.chat?.monitors?.length) { state.className = 'history-watching'; state.textContent = 'Watching'; }
    else if (unread.has(row.path) || row.unread) { state.className = 'history-unread' + (row.unread === 'failed' ? ' failed' : ''); state.textContent = row.unread === 'failed' ? 'Failed' : 'Done'; }
    else { state.className = 'history-when'; state.textContent = row.modified ? ago(row.modified) : ''; }
    button.append(label, state);
    button.onclick = () => row.chat ? activate(row.chat) : openSaved(row.path);
    button.disabled = current;
    li.append(button);
    if (sidebarRowActions.length) {
      const info = normalizeSidebarRow(row);
      const wrap = document.createElement('div');
      wrap.className = 'history-row-actions';
      for (const fn of sidebarRowActions) {
        try {
          const el = fn(info);
          if (el) wrap.append(el);
        } catch (err) { console.error('[sidebar action]', err); }
      }
      if (wrap.childNodes.length) { li.classList.add('history-row'); li.append(wrap); }
    }
    return li;
  };
  if (typeof plugins !== 'undefined') {
    plugins.emit('history:render', {
      rows: rows.map(normalizeSidebarRow),
      searching: !!search.query,
      filtered: !!sidebarScopeFilter,
    });
    emitChatActiveIfChanged();
  }
  if (search.query) return renderSearch(rows, historyItem);
  const visibleRows = sidebarScopeFilter ? rows.filter(row => {
    try { return !!sidebarScopeFilter(normalizeSidebarRow(row)); } catch { return true; }
  }) : rows;
  const here = $('cwd').title;
  const groups = new Map(sidebarScopeFilter ? [] : [[here, { cwd: here, folder: $('cwd').textContent, rows: [] }]]);
  for (const row of visibleRows) {
    const cwd = row.here === false ? row.cwd : here;
    if (!groups.has(cwd)) groups.set(cwd, { cwd, folder: row.folder, rows: [] });
    groups.get(cwd).rows.push(row);
  }
  const latest = group => Math.max(0, ...group.rows.map(row => row.modified ?? 0));
  // Folders go by their name (texture), or by their path (~/code/texture) where two share a name.
  const nameOf = group => group.folder === '~' ? '~' : group.cwd.split(/[\\/]/).filter(Boolean).pop() ?? group.cwd;
  const names = [...groups.values()].map(nameOf);
  for (const group of groups.values()) group.label = names.filter(name => name === nameOf(group)).length > 1 ? group.folder : nameOf(group);
  $('history').replaceChildren(...[...groups.values()].sort((a, b) => latest(b) - latest(a)).flatMap(group => {
    const cwd = group.cwd, open = !foldedFolders.has(cwd);
    const label = document.createElement('li');
    label.className = 'history-folder'; label.title = cwd;
    label.setAttribute('role', 'presentation');
    const toggle = document.createElement('button');
    toggle.type = 'button'; toggle.className = 'folder-toggle'; toggle.setAttribute('aria-expanded', String(open));
    toggle.innerHTML = $('cwd-toggle').querySelector('svg').outerHTML;
    toggle.append(Object.assign(document.createElement('span'), { textContent: group.label }));
    toggle.onclick = () => foldFolder(cwd);
    // Where the folder is worked on: a server shows its icon; this computer shows its icon on hover. Either opens the
    // device menu, to move the project (desktop app only).
    const owner = pi.projectOwner ? (cwd === here ? project.owner : linkedOwners[cwd] ?? 'local') : 'local';
    let where = null;
    if (pi.devices && deviceList.length) {
      where = document.createElement('button');
      where.type = 'button'; where.className = 'folder-device' + (owner === 'local' ? ' on-hover' : '');
      where.innerHTML = deviceIcons[owner === 'local' ? 'local' : 'server'];
      where.title = (owner === 'local' ? 'On this computer' : 'On ' + deviceOf(owner).name) + ' · move this project';
      where.setAttribute('aria-label', where.title); where.setAttribute('aria-haspopup', 'menu'); where.setAttribute('aria-expanded', 'false');
      where.onclick = () => openFolderMenu(cwd, where);
      if (menuFolder?.cwd === cwd) { where.setAttribute('aria-expanded', 'true'); menuFolder.button = where; } // its menu is open
    }
    const add = document.createElement('button');
    add.type = 'button'; add.className = 'folder-new'; add.innerHTML = $('cwd-new').innerHTML;
    add.title = 'New chat in ' + group.label; add.setAttribute('aria-label', add.title);
    add.onclick = () => newChatIn(cwd);
    const head = document.createElement('div'); head.className = 'folder-head';
    head.append(...[toggle, where, add].filter(Boolean));
    head.onclick = event => { if (!event.target.closest('button')) foldFolder(cwd); };
    label.append(head);
    return [label, ...(open ? group.rows.map(historyItem) : [])];
  }));
  renderForks();
}
// Searching chats: titles match as you type; what was said in them (your messages and Pi's replies, on this computer
// and on your servers) comes in a moment later, each with the line that matched.
const search = { query: '', hits: new Map(), timer: null, run: 0, pending: false };
const searchKey = (device, path) => (device ?? 'local') + '\n' + path;
function markText(text, needle) {
  const out = document.createDocumentFragment(), lower = text.toLowerCase();
  let from = 0;
  for (let at = lower.indexOf(needle); needle && at !== -1; at = lower.indexOf(needle, from)) {
    out.append(text.slice(from, at), Object.assign(document.createElement('mark'), { textContent: text.slice(at, at + needle.length) }));
    from = at + needle.length;
  }
  out.append(text.slice(from));
  return out;
}
function renderSearch(rows, historyItem) {
  const needle = search.query.toLowerCase().replace(/\s+/g, ' ');
  const results = rows.filter(row => row.path || row.chat).map(row => {
    const hit = row.path && search.hits.get(searchKey(row.device, row.path));
    const inTitle = row.label.toLowerCase().includes(needle);
    return (inTitle || hit) && { row, hit, inTitle };
  }).filter(Boolean)
    .sort((a, b) => (b.inTitle - a.inTitle) || ((b.row.modified ?? Infinity) - (a.row.modified ?? Infinity)));
  const items = results.map(({ row, hit }) => {
    const li = historyItem(row), button = li.querySelector('button'), title = button.querySelector('.history-title');
    title.replaceChildren(markText(title.textContent, needle));
    const folder = row.here === false ? (row.folder ?? row.cwd ?? '').split(/[\\/]/).filter(Boolean).pop() : $('cwd').textContent.split(/[\\/]/).filter(Boolean).pop();
    if (hit || folder) {
      const line = document.createElement('span'); line.className = 'search-snippet';
      if (folder) line.append(Object.assign(document.createElement('span'), { className: 'search-folder', textContent: folder }), hit ? ' · ' : '');
      if (hit) line.append(hit.role === 'user' ? 'You: ' : '', hit.snippet.before, Object.assign(document.createElement('mark'), { textContent: hit.snippet.match }), hit.snippet.after);
      if (hit?.count > 1) line.append(' (' + hit.count + '×)');
      button.classList.add('with-snippet'); button.append(line);
    }
    return li;
  });
  if (!items.length) items.push(Object.assign(document.createElement('li'), { className: 'search-empty', textContent: search.pending ? 'Searching…' : 'No chats match “' + search.query + '”' }));
  $('history').replaceChildren(...items);
  renderForks();
}
async function searchChats() {
  const query = search.query, run = ++search.run;
  if (query.length < 2) { search.hits.clear(); search.pending = false; return renderHistory(); }
  search.pending = true; renderHistory();
  const devicesListed = [...new Set(['local', ...sessions.map(s => s.device ?? 'local')])];
  const found = await Promise.all(devicesListed.map(device => {
    const call = device === 'local' ? pi.searchSessions : api(device).searchSessions;
    return (call ? call(query) : Promise.resolve([])).then(list => list.map(hit => ({ ...hit, device })), () => []);
  }));
  if (run !== search.run) return; // a newer search started
  search.hits = new Map(found.flat().map(hit => [searchKey(hit.device, hit.path), hit]));
  search.pending = false;
  renderHistory();
}
$('chat-search').addEventListener('input', () => {
  search.query = $('chat-search').value.trim();
  $('sidebar').classList.toggle('searching', !!search.query);
  clearTimeout(search.timer);
  if (!search.query) { search.hits.clear(); search.run++; search.pending = false; return renderHistory(); }
  renderHistory(); // titles right away
  search.timer = setTimeout(searchChats, 250);
});
$('chat-search').addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    event.preventDefault(); event.stopPropagation();
    if ($('chat-search').value) { $('chat-search').value = ''; $('chat-search').dispatchEvent(new Event('input')); }
    $('chat-search').blur();
  }
  if (event.key === 'Enter') { event.preventDefault(); $('history').querySelector('button.side-item:not(:disabled)')?.click(); }
});
// Ctrl+K (⌘K, or what Settings changed it to) jumps to the search field, opening the sidebar on a phone.
addEventListener('keydown', event => {
  if (shortcutIs(event, 'search')) {
    event.preventDefault();
    if (narrow.matches) setDrawer(true); else if (document.body.classList.contains('side-collapsed')) setSideCollapsed(false);
    $('chat-search').focus(); $('chat-search').select();
  }
});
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
const forksOf = chat => chat.sessionFile ? sessions.filter(s => s.parent === chat.sessionFile && s.path !== chat.sessionFile && s.shared != null && s.here !== false) : [];
function renderForks() {
  const chat = active, banner = $('fork-banner');
  if (!chat) return;
  const mine = sessions.find(s => s.path === chat.sessionFile);
  const parentPath = mine?.parent ?? chat.parentSession;
  banner.hidden = !parentPath;
  if (parentPath) {
    // One button in the top bar: a fork icon, "Forked from" and the original's name; it opens the original.
    const original = sessions.find(s => s.path === parentPath);
    const back = document.createElement('button');
    back.type = 'button'; back.disabled = !original;
    back.title = original ? 'Open “' + sessionName(original) + '”, the chat this was forked from' : 'The chat this was forked from is not in this folder’s history';
    back.innerHTML = textureIconHTML('git-fork') + '<span class="fork-label">Forked from</span><span class="fork-parent"></span>';
    back.querySelector('.fork-parent').textContent = sessionName(original);
    back.setAttribute('aria-label', 'Forked from ' + sessionName(original));
    back.onclick = () => goToChat(parentPath, chat.sessionFile);
    banner.replaceChildren(back);
  }
  const users = shownUsers(chat), tagged = users.some(u => u.dataset.entry);
  // Before the message after the last one they share; not in a branch without that one.
  const places = new Map();
  for (const fork of forksOf(chat)) {
    const place = fork.after === undefined || !tagged ? fork.shared : fork.after === null ? 0 : users.findIndex(u => u.dataset.entry === fork.after) + 1 || null;
    if (place !== null) places.set(place, [...places.get(place) ?? [], fork]);
  }
  const signature = [...places].map(([place, forks]) => place + ':' + forks.map(s => s.path + s.branch + Math.floor(s.modified / 60000))).join('|') + '|' + (chat.view ?? '');
  if (chat.forkSignature === signature && chat.el.querySelectorAll('.fork-links').length === places.size) return;
  chat.forkSignature = signature;
  chat.el.querySelectorAll('.fork-links').forEach(row => row.remove());
  for (const [place, forks] of places) {
    const row = document.createElement('div');
    row.className = 'fork-links';
    row.innerHTML = icons.fork;
    for (const fork of forks) {
      const link = document.createElement('button');
      link.type = 'button'; link.dataset.path = fork.path; link.textContent = forkName(fork); link.title = 'Open this fork';
      link.onclick = () => goToChat(fork.path);
      row.append(link);
    }
    const before = users[place]?.previousElementSibling?.matches('.branch-summary') ? users[place].previousElementSibling : users[place];
    if (before) before.before(row); else (chat.other?.el ?? chat.el).append(row);
  }
}
// A saved chat being opened (or rejoined, still running) comes on screen once its conversation is read from its file,
// rather than empty first; a slow one shows after a moment anyway. False when it closed meanwhile.
async function showOnceRead(chat, path, listing) {
  const before = active;
  const read = () => api(chat.device).readTranscript(path);
  const shown = read().catch(() => listing?.then(read)).then(messages => {
    if (!messages || !chat.opening || chat.el.querySelector('.message.user, .message.assistant')) return;
    renderMessages(chat, messages);
    chat.preview = transcriptKey(messages);
  }).catch(() => {});
  await Promise.race([shown, new Promise(resolve => setTimeout(resolve, 1500))]);
  if (!chats.has(chat.id)) return false;
  if (active === before) activate(chat); // unless you went to another chat meanwhile
  return true;
}
// listing: when the chat's folder was just switched to on a server, the list that lets the server open it.
async function openSaved(path, device = sessions.find(s => s.path === path)?.device ?? 'local', listing = null) {
  if (sessions.find(s => s.path === path && s.device === device)?.here === false) return openInItsFolder(path, device);
  unread.delete(path);
  taskChatOpened(path, device);
  // It may still be running: on a server (from your phone, or overnight) or, on this computer, a scheduled task's run.
  // Join it rather than open a second one.
  const running = (await api(device).running().catch(() => [])).find(r => r.sessionFile === path && (pi.remote || device !== 'local' || r.unattended));
  if (running && chats.has(running.chatId)) return activate(chats.get(running.chatId));
  if (running) return showOnceRead(createChat({ attach: { ...running, device } }), path, listing);
  const chat = createChat({ from: active, device });
  Object.assign(chat, { sessionFile: path, opening: true });
  if (!await showOnceRead(chat, path, listing)) return;
  try {
    if (!await chat.whenReady) throw Error('Pi did not start for this chat.');
    await listing;
    const result = await rpc('switch_session', { sessionPath: path }, chat);
    if (result?.cancelled) notice('An extension cancelled opening that chat.', chat);
    else { await reloadTranscript(chat); await syncState(chat); }
  } catch (err) { if (chats.has(chat.id)) error(err.message ?? String(err), chat); }
  chat.opening = false;
  if (chat === active) { controls(); focusPrompt(); }
}
// A chat from another folder: Texture switches to that folder, then opens it. On this computer switching stops the
// chats of the folder you leave, so it waits while one is working; a server keeps them running.
let openingElsewhere = null;
async function openInItsFolder(path, device = 'local') {
  if (!pi.remote && [...chats.values()].some(keepsPi)) return notice('Wait for the running chat to finish before opening a chat from another folder.');
  openingElsewhere = path;
  try {
    const listed = sessions.find(s => s.path === path && s.device === device); // none for one the sidebar hasn't listed (Usage's)
    let cwd = listed?.cwd, switched = cwd !== $('cwd').title;
    if (device === 'local') ({ cwd, switched } = await pi.openSessionFolder(path));
    else if (switched) await pi.openLinkedFolder(cwd);
    if (switched) for (let i = 0; i < 100 && $('cwd').title !== cwd; i++) await new Promise(resolve => setTimeout(resolve, 20));
    if (listed) listed.here = true; // the folder's own chats, even before the list reloads
    // A server opens a chat it has listed: its list for the folder, which is now this one, comes with the refresh.
    const listing = device !== 'local' ? refreshHistory() : null;
    const open = [...chats.values()].find(c => c.sessionFile === path);
    if (open) activate(open); else await openSaved(path, device, listing);
  } catch (err) {
    if (!active) activate(createChat()); // the folder changed but the chat did not open: start one as usual
    error(cleanError(err));
  } finally { openingElsewhere = null; }
}
// Forking: a branch from one of your earlier messages opens as a new chat with its own Pi, holding the conversation
// up to just before that message and the message itself in the box to edit and resend. The original chat keeps its
// messages and keeps working if it was. Without a saved session to open (a chat Pi has not saved yet), it forks in place.
const sameText = (a, b) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();
// Pi forks only at your messages. Forking from Pi's reply therefore branches at your next message (keeping the whole
// turn, tool steps included) with an empty box, or clones the chat when that reply is the latest.
async function forkFromMessage(source, article) {
  const users = shownUsers(source);
  const after = article.matches('.assistant');
  const mine = after ? users.find(u => article.compareDocumentPosition(u) & Node.DOCUMENT_POSITION_FOLLOWING) : article;
  try {
    if (!mine) {
      // The end of the branch shown, which the file's own end need not be.
      const last = hasBranches(source) && shownPath(source).at(-1);
      return await forkAt(source, null, true, last && last.tip !== last.id && (source.view || !source.busy) ? last.tip : null);
    }
    if (mine.dataset.entry) return await forkAt(source, { entryId: mine.dataset.entry, text: messageText.get(mine) }, after);
    const index = users.indexOf(mine), text = mine.querySelector('.message-body').textContent;
    const { messages } = await rpc('get_fork_messages', undefined, source);
    // The branches aren't read (yet, or on an older server): match by position, then by text if they differ.
    let target = messages[index];
    if (!target || !sameText(target.text, text)) target = messages.find(m => sameText(m.text, text)) ?? target;
    if (!target) return error('Pi has no message to fork from here.', source);
    await forkAt(source, target, after);
  } catch (err) { error(err.message ?? String(err), source); }
}
// target null clones the chat as it is, or up to an entry (end); after keeps the box empty for a new message instead of the forked one.
async function forkAt(source, target, after = false, end = null) {
  if (source.sessionFile && !sessions.some(s => s.path === source.sessionFile)) await refreshHistory();
  const saved = source.sessionFile && sessions.some(s => s.path === source.sessionFile);
  if (!saved && source.busy) return error('This chat is still working and not saved yet. Fork it once it finishes.', source);
  const chat = saved ? createChat({ device: source.device }) : source;
  if (saved) {
    Object.assign(chat, { opening: true, title: source.title, parentSession: source.sessionFile });
    activate(chat);
  }
  try {
    if (saved) {
      if (!await chat.whenReady) throw Error('Pi did not start for the fork.');
      await rpc('switch_session', { sessionPath: source.sessionFile }, chat);
    }
    if (end && !target) await api(chat.device).goToBranch(chat.id, end);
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
const icons = { copy: textureIconHTML('copy'), copied: textureIconHTML('check'), fork: textureIconHTML('git-fork') };
// Each message has Copy (its whole text, as written: markdown for Pi's replies) and Fork, shown on hover; yours also Edit
// and its versions (see branches.js).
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
  actions.append(button('copy-button', 'Copy message', icons.copy));
  if (article.matches('.user')) actions.append(button('edit-button', 'Edit and try again', branchIcon('edit')));
  actions.append(button('fork-button', forkTitle, icons.fork));
  article.append(actions);
}
// On a touch screen branching takes two taps, as a phone makes it easy to hit by accident: the first arms the button
// ("Tap again") for a few seconds, and only a second tap then branches.
function armFork(fork) {
  for (const other of transcripts.querySelectorAll('.fork-button.armed')) disarmFork(other);
  fork.classList.add('armed');
  fork.append(Object.assign(document.createElement('span'), { className: 'fork-again', textContent: 'Tap again' }));
  fork.disarmTimer = setTimeout(() => disarmFork(fork), 3000);
}
function disarmFork(fork) {
  clearTimeout(fork.disarmTimer);
  fork.classList.remove('armed');
  fork.querySelector('.fork-again')?.remove();
}
// A tap anywhere else calls it off.
document.addEventListener('pointerdown', event => {
  for (const fork of transcripts.querySelectorAll('.fork-button.armed')) if (!fork.contains(event.target)) disarmFork(fork);
}, true);
keepsKeyboard(transcripts, '.message-actions button:not(.edit-button), .code-copy');
transcripts.addEventListener('click', async event => {
  const fork = event.target.closest('.fork-button');
  if (fork && active) {
    if (touchScreen.matches && !fork.classList.contains('armed')) return armFork(fork);
    disarmFork(fork);
    return forkFromMessage(active, fork.closest('.message'));
  }
  const pressed = event.target.closest('.edit-button, .versions button'), mine = pressed?.closest('.message');
  if (pressed && active?.tree) {
    if (pressed.matches('.edit-button')) return void startEdit(active, mine.dataset.entry);
    const all = versionsOf(active, branchNode(active, mine.dataset.entry)), at = all.findIndex(n => n.id === mine.dataset.entry);
    return void goToMessage(active, all[at + (pressed === pressed.parentElement.firstChild ? -1 : 1)]?.id, mine);
  }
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

// A hidden test, in the Android app only, of running Pi on the phone itself (RuntimePlugin.java): /runtime-test
// downloads Ubuntu and Node (about 60 MB, once) and runs a few commands in them; /runtime-test remove deletes them.
async function runtimeTest(args, chat = active) {
  const native = method => window.Capacitor.nativePromise('TextureRuntime', method, {});
  const line = item('Texture', 'notice', chat);
  if (args === 'remove') {
    line.textContent = 'Removing the test files…';
    try { await native('remove'); line.textContent = 'Removed the test files.'; } catch (err) { line.textContent = 'Couldn\'t remove them: ' + (err.message ?? err); }
    return;
  }
  line.textContent = 'Starting the test…';
  window.textureRuntimeProgress = text => { line.textContent = text; };
  try {
    const r = await native('test');
    line.textContent = (r.ok ? 'The test ran' : 'The test failed (exit ' + r.code + ')') + ' in ' + (r.ms / 1000).toFixed(1) + ' s'
      + (r.installMs ? ' · setup took ' + Math.round(r.installMs / 1000) + ' s' : '') + ' · ' + r.sizeMB + ' MB on the phone';
    const out = document.createElement('pre');
    out.className = 'runtime-test-output';
    out.textContent = r.output.trim() || '(no output)';
    line.append(out);
  } catch (err) {
    line.textContent = 'The test stopped: ' + (err.message ?? err);
  } finally {
    window.textureRuntimeProgress = null;
  }
}

async function runBuiltin(name, args, chat = active) {
  const call = (type, params) => rpc(type, params, chat);
  const say = message => notice(message, chat), fail = message => error(message, chat);
  switch (name) {
    case 'new': return $('new').click();
    case 'login': return openLogin('login', args);
    case 'logout': return openLogin('logout', args);
    case 'mcp': return showConnectors(chat?.device);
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
    case 'tree':
      if (!hasBranches(chat)) return say('This chat has no branches.');
      return openBranches();
    case 'clone': {
      stopEdit(chat); chat.view = null;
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
    remove.onclick = () => { attachments.splice(i, 1); renderAttachments(); focusPrompt(); };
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
async function attach(files) {
  const device = active?.device ?? 'local';
  try {
    for (let file of await files) {
      // A chat on a server reads files there: the project is there too, but a file from elsewhere is sent along.
      if (file.kind === 'path' && device !== 'local' && /^(?:\/|[A-Za-z]:[\\/])/.test(file.path)) file = await pi.deviceUpload(device, file.path);
      if (file.kind === 'image') attachments.push(file);
      else insertAtCaret('@' + (/\s/.test(file.path) ? '"' + file.path + '"' : file.path) + ' ');
    }
  } catch (err) { error(err.message ?? String(err)); }
  renderAttachments(); focusPrompt();
}
$('attach').onclick = () => attach(pi.pickFiles());
// Pasting files (copied in a file manager) or an image (a screenshot) attaches them. When the clipboard also has text
// and the files are only a picture of it (copying from some apps does that), the text is pasted instead.
prompt.addEventListener('paste', event => {
  const files = [...(event.clipboardData?.files ?? [])];
  if (!files.length || prompt.disabled || !pi.pasteFiles) return;
  if (event.clipboardData.getData('text/plain').trim() && !pi.hasPaths?.(files)) return;
  event.preventDefault();
  attach(pi.pasteFiles(files));
});

$('composer').addEventListener('submit', async event => {
  event.preventDefault();
  const typed = prompt.value;
  if ((!typed.trim() && !attachments.length && !replies.length) || $('send').disabled) return;
  hideMenu();
  const command = /^\/([\w:.-]+)(?:\s+([\s\S]*))?$/.exec(typed.trim());
  if (command) {
    const [, name, args = ''] = command;
    if (name === 'runtime-test' && window.Capacitor?.isNativePlatform?.()) {
      prompt.value = ''; saveDraftNow();
      return runtimeTest(args.trim());
    }
    if (builtins.some(c => c.name === name) && !(name === 'mcp' && args)) { // /mcp reconnect x and such are Pi's own
      if (active.busy && notWhileWorking.has(name)) return error('/' + name + ' has to wait until Pi finishes.');
      prompt.value = ''; saveDraftNow();
      const chat = active;
      try { await runBuiltin(name, args.trim(), chat); } catch (err) { error(err.message ?? String(err), chat); }
      return;
    }
    if (plugins.runSlashCommand(name, args.trim())) {
      prompt.value = ''; saveDraftNow();
      return;
    }
    if (terminalOnly.some(c => c.name === name) && !piCommands.some(c => c.name === name)) {
      return error('/' + name + ' needs Pi\'s terminal interface. Run pi in a terminal and use /' + name + ' there.');
    }
    if (piCommands.length && !piCommands.some(c => c.name === name)) {
      return error('Unknown command /' + name + '. Type / to see the commands Pi offers here.');
    }
  }
  const chat = active, sent = attachments, replied = replies, message = withReplies(typed);
  const askNotify = !localStorage.getItem('notifyAsked') && androidNotify('requestPermission');
  if (askNotify) { localStorage.setItem('notifyAsked', '1'); askNotify.catch(() => {}); }
  if (sent.length && chat.model?.input && !chat.model.input.includes('image')) {
    return error((chat.model.name ?? chat.model.id) + " can't read images. Switch with /model or remove the images.");
  }
  const queued = chat.busy, branch = branchToSend(chat), { edit, view: viewed, sum, kept } = chat;
  // Where it goes is settled: the strip goes, and the text stays in the box only while a summary is written first.
  const keep = !!branch?.summarize && !queued;
  if (branch) chat.sending = { keep };
  chat.busy = true;
  chat.title ||= (typed.trim() ? typed : message).replace(/\s+/g, ' ').trim().slice(0, 120);
  controls();
  const empty = () => {
    chat.edit = chat.kept = null; // sent, so what the box held before comes back into it, not this
    if (kept) return putBack(chat, kept);
    if (chat !== active) return void Object.assign(chat, { draft: '', attachments: [], replies: [] });
    prompt.value = '';
    attachments = []; renderAttachments();
    replies = []; renderReplies();
  };
  if (!keep) empty();
  saveDraftNow(); // sent: the kept copy goes (it comes back below if sending fails)
  try {
    if (queued) await canQueue(chat);
    await api(chat.device).prompt(chat.id, message, sent.map(({ data, mimeType, name }) => ({ type: 'image', data, mimeType, name })), taskZone(), branch);
    if (keep) { empty(); saveDraftNow(); }
    if (branch) {
      chat.sending = null; chat.sum = false;
      if (queued) { for (const el of chat.el.querySelectorAll('.edit-from')) el.classList.remove('edit-from'); await viewBranch(chat, null); }
      controls();
    }
  } catch (err) {
    chat.sending = null;
    if (branch) { Object.assign(chat, { edit, view: viewed, sum, kept }); if (kept && !keep && chat === active) prompt.value = ''; }
    if (chat === active) {
      if (!prompt.value) prompt.value = typed;
      if (!attachments.length || edit) { attachments = sent; renderAttachments(); }
      if (!replies.length || edit) { replies = replied; renderReplies(); }
      saveDraftNow();
    }
    chat.busy = queued && chat.busy;
    controls();
    if (branch) loadBranches(chat);
    if (cleanError(err) !== 'Stopped') error(cleanError(err), chat);
  }
});
const menu = $('command-menu');
const promptPicker = PromptPicker.create({
  prompt,
  menu,
  bar: $('command-picker-bar'),
  getBuiltins: () => builtins,
  getPiCommands: () => piCommands,
  getTerminalOnly: () => terminalOnly,
  getActive: () => active,
  rpc: (type, args, chat) => rpc(type, args, chat),
  getFiles: () => pi.files(),
  listDir: dir => pi.listDir(dir),
});
const disabledPlugins = (() => {
  try { return new Set(JSON.parse(localStorage.getItem('disabledPlugins') || '[]')); } catch { return new Set(); }
})();
function saveDisabledPlugins() {
  try { localStorage.setItem('disabledPlugins', JSON.stringify([...disabledPlugins])); } catch {}
}
const pluginGrants = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem('pluginCapabilityGrants') || '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
})();
function savePluginGrants() {
  try { localStorage.setItem('pluginCapabilityGrants', JSON.stringify(pluginGrants)); } catch {}
}
const pluginPendingApprovals = new Map(); // pluginId -> string[] (capabilities declared but not yet granted)
function getGrantedCapabilities(plugin) {
  const declared = Array.isArray(plugin?.capabilities) ? plugin.capabilities : [];
  if (!declared.length) return [];
  const stored = Array.isArray(pluginGrants[plugin.id]) ? new Set(pluginGrants[plugin.id]) : null;
  if (!stored) return [];
  return declared.filter(c => stored.has(c));
}
function unapprovedCapabilities(plugin) {
  const declared = Array.isArray(plugin?.capabilities) ? plugin.capabilities : [];
  if (!declared.length) return [];
  const stored = Array.isArray(pluginGrants[plugin.id]) ? new Set(pluginGrants[plugin.id]) : new Set();
  return declared.filter(c => !stored.has(c));
}
const plugins = TexturePlugins.create({
  onError: (err, context) => console.error('[plugins]', context, err),
  isPluginDisabled: id => disabledPlugins.has(id) || pluginPendingApprovals.has(id),
  mountHost: (def, { placement }) => {
    if (def.selfMounted) return null;
    const existing = placement === 'main' ? $(def.id) : null;
    if (existing) return { container: existing };
    // Dynamic plugin side pane reusing Texture's resizable sidePane() helper.
    if ((placement === 'side' || placement === 'either') && typeof sidePane === 'function') {
      const el = document.createElement('aside');
      el.className = 'file-viewer plugin-pane';
      el.id = 'plugin-pane-' + def.id.replace(/[^a-z0-9_-]/gi, '-');
      el.hidden = true;
      el.setAttribute('aria-label', def.title);
      const bar = document.createElement('div');
      bar.className = 'file-viewer-bar';
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'file-action file-viewer-close';
      closeBtn.title = 'Close';
      closeBtn.setAttribute('aria-label', 'Close');
      closeBtn.textContent = '×';
      closeBtn.onclick = () => plugins.closeBuffer(def.id);
      const title = document.createElement('strong');
      title.className = 'file-name';
      title.textContent = def.title;
      const body = document.createElement('div');
      body.className = 'plugin-pane-body';
      body.style.cssText = 'flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;';
      bar.append(closeBtn, title);
      el.append(bar, body);
      document.body.append(el);
      const side = sidePane(el, { key: 'pluginWidth:' + def.id, label: def.title + ' width' });
      el.hidden = false;
      side.show(true);
      return { container: body, el, side };
    }
    return null;
  },
  unmountHost: (def, handle) => {
    if (handle?.side && handle?.el) {
      handle.el.hidden = true;
      handle.side.show(false);
      handle.el.remove();
      return;
    }
    const section = $(def.id);
    if (section) section.hidden = true;
    const nav = $(def.id + '-nav');
    if (nav) { nav.classList.remove('active'); nav.removeAttribute('aria-current'); }
  },
  sendToChat: (item) => {
    if (!item) return;
    if (view) showView(null);
    const snippet = item.type === 'file' || item.type === 'folder' ? '@' + item.path + ' ' : (item.text ?? '');
    if (!snippet) return;
    const sep = prompt.value && !/\s$/.test(prompt.value) ? ' ' : '';
    prompt.value += sep + snippet;
    prompt.focus();
    saveDraftNow();
  },
  fallbackOpen: (item) => {
    if (!item) return null;
    if (item.type === 'file' && item.path) {
      return item.open ? item.open() : openFileItem(item);
    }
    if (item.type === 'url' && item.url) {
      return pi.openExternal(item.url);
    }
    return null;
  },
});
plugins.registerAction({
  id: 'chat:attach',
  title: 'Attach to chat',
  description: 'Add a file, folder, or text selection to the active prompt',
  keywords: ['send', 'context', 'include', 'mention', 'attach'],
  source: 'texture',
  accepts: ['file', 'folder', 'selection', 'text'],
  run: item => plugins.sendContext(item),
});
plugins.attachPromptPicker(promptPicker);
window.texturePlugins = plugins;

async function answerCallBuffer(chat, { id, placeholder }) {
  let answer;
  try {
    const req = JSON.parse(placeholder || '{}');
    if (req.action === 'list') {
      answer = { result: plugins.listBuffers({ openOnly: req.openOnly !== false }) };
    } else if (req.action === 'call') {
      if (typeof req.buffer !== 'string' || !req.buffer.trim()) throw Error('Give a buffer id.');
      if (typeof req.method !== 'string' || !req.method.trim()) throw Error('Give a method name.');
      const buf = plugins.getBuffer(req.buffer);
      if (!buf) throw Error(`Unknown buffer "${req.buffer}".`);
      if (!buf.open) throw Error(`Buffer "${req.buffer}" is not open.`);
      const result = await plugins.callBuffer(req.buffer, req.method, req.args ?? {});
      answer = { result: result ?? null };
    } else {
      throw Error('Unknown action: use "list" or "call".');
    }
  } catch (err) {
    answer = { error: cleanError(err) };
  }
  api(chat.device).reply(chat.id, id, JSON.stringify(answer)).catch(() => {});
}

// External plugin loader + live reload (/plugins, /plugins reload).
// Runs plugins inside isolated sandboxed iframes (via pi.artifact + pageURL) so Texture's strict CSP stays intact.
const externalPluginIds = new Set();
let pluginLoadErrors = [], pluginDirPath = '', lastBrowserState = null;
const pluginFrames = new Map(); // iframe -> { pluginId, bufferId, capabilities, subscriptions, ready, initialContext, pendingContext, queue }
const pendingPluginCalls = new Map(); // callId -> { iframe, resolve, reject, timer }
const browserViewBuffers = new Set(); // bufferIds whose plugin declares "browser-view"
let nextPluginCallId = 0;
const PLUGIN_STORAGE_LIMIT = 256 * 1024;
const PLUGIN_KEY_PATTERN = /^[a-zA-Z0-9._:-]{1,128}$/;
const BROWSER_GO_ACTIONS = new Set(['back', 'forward', 'reload', 'stop']);

function frameCovered(r, iframe) {
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
    const top = document.elementFromPoint(r.x + 8 + (r.width - 16) * i / 8, r.y + 2 + (r.height - 4) * j / 8);
    if (top !== iframe) return true;
  }
  return false;
}

function unsubscribePluginFrame(meta) {
  if (!meta?.subscriptions) return;
  for (const off of meta.subscriptions.values()) {
    try { off(); } catch {}
  }
  meta.subscriptions.clear();
}

function pluginStorageKey(pluginId, key) {
  if (typeof key !== 'string' || !PLUGIN_KEY_PATTERN.test(key)) throw Error('Invalid storage key');
  return 'texturePlugin:' + pluginId + ':' + key;
}

function sendPluginHostMessage(iframe, message) {
  const meta = pluginFrames.get(iframe);
  if (!meta) return false;
  if (meta.ready) {
    iframe.contentWindow?.postMessage({ textureHost: true, ...message }, '*');
  } else {
    meta.queue.push(message);
  }
  return true;
}

function rejectPluginCallsFor(iframe, reason) {
  for (const [id, pending] of pendingPluginCalls) {
    if (pending.iframe !== iframe) continue;
    clearTimeout(pending.timer);
    pendingPluginCalls.delete(id);
    pending.reject(Error(reason));
  }
}

new MutationObserver(() => {
  const css = typeof fileTheme === 'function' ? fileTheme().css : '';
  for (const frame of pluginFrames.keys()) {
    sendPluginHostMessage(frame, { kind: 'theme', payload: { css } });
  }
}).observe(document.documentElement, { attributeFilter: ['data-theme'] });

addEventListener('message', event => {
  const data = event.data;
  if (!data || typeof data.texturePlugin !== 'string') return;
  const entry = [...pluginFrames.entries()].find(([frame]) => frame.contentWindow === event.source);
  if (!entry) return;
  const [iframe, meta] = entry;
  if (data.texturePlugin !== meta.pluginId) return;
  const p = data.payload ?? {};
  if (data.kind === 'ready') {
    meta.ready = true;
    if (meta.pendingContext !== undefined) {
      const item = meta.pendingContext;
      meta.pendingContext = undefined;
      iframe.contentWindow?.postMessage({ textureHost: true, kind: 'context', payload: item }, '*');
    }
    while (meta.queue.length) {
      const msg = meta.queue.shift();
      iframe.contentWindow?.postMessage({ textureHost: true, ...msg }, '*');
    }
  } else if (data.kind === 'emit' && typeof p.event === 'string') {
    if (!plugins.canEmitEvent(meta, p.event)) {
      console.warn(`Plugin "${meta.pluginId}" cannot emit non-namespaced event "${p.event}".`);
      return;
    }
    plugins.emit(p.event, p.payload);
  } else if (data.kind === 'open' && p.item) {
    try {
      plugins.assertCapability(meta, 'host-open');
      plugins.open(p.item, p.opts);
    } catch (err) {
      console.warn(cleanError(err));
      return;
    }
  } else if (data.kind === 'sendContext' && p.item) {
    try {
      plugins.assertCapability(meta, 'chat-context');
      plugins.sendContext(p.item, p.targetId);
    } catch (err) {
      console.warn(cleanError(err));
      return;
    }
  } else if (data.kind === 'runAction' && typeof p.id === 'string') {
    if (!plugins.canRunAction(meta, p.id)) {
      console.warn(`Plugin "${meta.pluginId}" does not have the "host-actions" capability to run "${p.id}".`);
      return;
    }
    plugins.runAction(p.id, p.item).catch(err => console.warn(cleanError(err)));
  } else if (data.kind === 'subscribe' && typeof p.event === 'string') {
    const required = plugins.requiredCapabilityForEvent(p.event);
    if (!required) return; // only explicitly allowed capability events may cross into sandboxed iframes
    try {
      plugins.assertCapability(meta, required);
    } catch (err) {
      console.warn(cleanError(err));
      return;
    }
    if (!meta.subscriptions.has(p.event)) {
      const off = plugins.on(p.event, payload => {
        sendPluginHostMessage(iframe, { kind: 'event', payload: { event: p.event, payload } });
      });
      meta.subscriptions.set(p.event, off);
    }
    if (p.event === 'browser:state' && lastBrowserState) {
      sendPluginHostMessage(iframe, { kind: 'event', payload: { event: 'browser:state', payload: lastBrowserState } });
    } else if (p.event === 'chat:active') {
      sendPluginHostMessage(iframe, { kind: 'event', payload: { event: 'chat:active', payload: currentChatPayload() } });
    }
  } else if (data.kind === 'unsubscribe' && typeof p.event === 'string') {
    const off = meta.subscriptions.get(p.event);
    if (off) {
      meta.subscriptions.delete(p.event);
      try { off(); } catch {}
    }
  } else if (data.kind === 'result' || data.kind === 'error') {
    const pending = pendingPluginCalls.get(p.id);
    if (!pending || pending.iframe !== iframe) return;
    clearTimeout(pending.timer);
    pendingPluginCalls.delete(p.id);
    if (data.kind === 'result') pending.resolve(p.result);
    else pending.reject(Error(p.error || 'Plugin method failed'));
  } else if (data.kind === 'request' && typeof p.id === 'number') {
    const reply = (kind, payload) => iframe.contentWindow?.postMessage({ textureHost: true, kind, payload: { id: p.id, ...payload } }, '*');
    const settlePromise = promise => Promise.resolve(promise)
      .then(result => reply('result', { result: result ?? true }))
      .catch(err => reply('error', { error: cleanError(err) }));
    try {
      const req = p.payload ?? {};
      const requiredCap = plugins.requiredCapabilityForRequest(p.kind);
      if (requiredCap) plugins.assertCapability(meta, requiredCap);
      if (p.kind === 'storage.get') {
        const raw = localStorage.getItem(pluginStorageKey(meta.pluginId, req.key));
        reply('result', { result: raw === null ? null : JSON.parse(raw) });
      } else if (p.kind === 'storage.set') {
        const storageKey = pluginStorageKey(meta.pluginId, req.key);
        const raw = JSON.stringify(req.value ?? null);
        if (raw.length > PLUGIN_STORAGE_LIMIT) throw Error('Value exceeds 256 KB storage limit');
        localStorage.setItem(storageKey, raw);
        reply('result', { result: true });
      } else if (p.kind === 'storage.remove') {
        localStorage.removeItem(pluginStorageKey(meta.pluginId, req.key));
        reply('result', { result: true });
      } else if (p.kind === 'browser.open') {
        if (!pi.browserOpen) throw Error('Browser view is not available on this platform.');
        const url = req.url === undefined || req.url === null || req.url === '' ? undefined : String(req.url);
        settlePromise(pi.browserOpen(url));
      } else if (p.kind === 'browser.go') {
        if (!pi.browserGo) throw Error('Browser view is not available on this platform.');
        if (!BROWSER_GO_ACTIONS.has(req.where)) throw Error('Invalid browser action: ' + String(req.where));
        settlePromise(pi.browserGo(req.where));
      } else if (p.kind === 'browser.place') {
        if (!pi.browserPlace) throw Error('Browser view is not available on this platform.');
        if (!req.rect) {
          settlePromise(pi.browserPlace(null));
        } else {
          const fr = iframe.getBoundingClientRect();
          const x = Number(req.rect.x), y = Number(req.rect.y), width = Number(req.rect.width), height = Number(req.rect.height);
          const rect = Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(width) && Number.isFinite(height) && width > 8 && height > 8
            ? { x: fr.x + x, y: fr.y + y, width, height }
            : null;
          const visible = rect && !frameCovered(rect, iframe) ? rect : null;
          settlePromise(pi.browserPlace(visible));
        }
      } else if (p.kind === 'browser.close') {
        if (!pi.browserClose) throw Error('Browser view is not available on this platform.');
        settlePromise(pi.browserClose());
      } else if (p.kind === 'browser.openExternal') {
        if (!pi.openExternal) throw Error('External links are not available on this platform.');
        if (typeof req.url !== 'string' || !/^https?:\/\//i.test(req.url)) throw Error('Only http and https URLs can be opened externally.');
        settlePromise(pi.openExternal(req.url));
      } else if (p.kind === 'chats.list') {
        reply('result', { result: savedChatSummaries() });
      } else if (p.kind === 'chats.active') {
        reply('result', { result: currentChatPayload() });
      } else if (p.kind === 'chats.open') {
        const key = typeof req.key === 'string' ? req.key : '';
        const sepIdx = key.indexOf('\n');
        const targetPath = typeof req.path === 'string' ? req.path : (sepIdx !== -1 ? key.slice(sepIdx + 1) : '');
        if (!targetPath) throw Error('Missing chat path or key.');
        const openChat = [...chats.values()].find(c => c.sessionFile === targetPath);
        if (openChat) activate(openChat);
        else openSaved(targetPath);
        reply('result', { result: true });
      } else if (p.kind === 'chats.openArtifact') {
        const list = getActiveChatArtifacts();
        const match = Number.isInteger(req.index)
          ? list[req.index]
          : list.find(a => a.kind === req.kind && (req.path ? a.path === req.path : a.title === req.title));
        if (!match) throw Error('Artifact not found in active chat.');
        if (view) showView(null);
        match.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        if (match.kind === 'file') match.el.open?.();
        reply('result', { result: true });
      } else if (p.kind === 'chats.rename') {
        const name = typeof req.name === 'string' ? req.name.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
        if (!name) throw Error('Chat name cannot be empty.');
        const key = typeof req.key === 'string' ? req.key : '';
        const sepIdx = key.indexOf('\n');
        const targetPath = typeof req.path === 'string' ? req.path : (sepIdx !== -1 ? key.slice(sepIdx + 1) : '');
        const chat = targetPath
          ? [...chats.values()].find(c => c.sessionFile === targetPath)
          : active;
        if (!chat) throw Error('Open the chat before renaming it.');
        settlePromise((async () => {
          await rpc('set_session_name', { name }, chat);
          chat.title = name;
          await refreshHistory();
          return true;
        })());
      } else {
        reply('error', { error: 'Unknown plugin request: ' + p.kind });
      }
    } catch (err) {
      reply('error', { error: cleanError(err) });
    }
  }
});

async function loadExternalPlugins() {
  for (const id of [...externalPluginIds]) { plugins.unloadPlugin(id); externalPluginIds.delete(id); }
  pluginPendingApprovals.clear();
  browserViewBuffers.clear();
  pluginLoadErrors = [];
  if (!pi.plugins) return { plugins: [], errors: [], dir: '' };
  const platform = pi.remote ? 'web' : 'desktop';
  const result = await pi.plugins({ platform }).catch(err => ({ dir: '', plugins: [], errors: [{ folder: 'plugins', message: cleanError(err) }] }));
  pluginDirPath = result.dir ?? '';
  pluginLoadErrors = result.errors ?? [];
  for (const plugin of result.plugins ?? []) {
    if (!plugin.sandbox) {
      pluginLoadErrors.push({ folder: plugin.id, message: 'Unsandboxed plugins are disabled under strict CSP (set sandbox: true).' });
      continue;
    }
    const grantedCapabilities = getGrantedCapabilities(plugin);
    const pendingCapabilities = unapprovedCapabilities(plugin);
    if (pendingCapabilities.length) pluginPendingApprovals.set(plugin.id, pendingCapabilities);
    plugins.registerPlugin({ ...plugin, grantedCapabilities }, scoped => {
      const specs = plugin.buffers?.length
        ? plugin.buffers
        : [{ id: plugin.id, title: plugin.name, description: plugin.description, placement: 'side' }];
      for (const spec of specs) {
        const bufferId = spec.id?.includes(':') ? spec.id : plugin.id + ':' + (spec.id || 'main');
        let frame = null;
        const methods = {};
        if (spec.methods && typeof spec.methods === 'object' && !Array.isArray(spec.methods)) {
          for (const [name, meta] of Object.entries(spec.methods)) {
            if (!name || typeof name !== 'string') continue;
            methods[name] = {
              description: typeof meta?.description === 'string' ? meta.description : '',
              input: meta?.input && typeof meta.input === 'object' ? meta.input : {},
              call: (args = {}) => new Promise((resolve, reject) => {
                if (!frame || !pluginFrames.has(frame)) {
                  reject(Error(`Buffer "${bufferId}" is not open.`));
                  return;
                }
                const id = ++nextPluginCallId;
                const timer = setTimeout(() => {
                  pendingPluginCalls.delete(id);
                  reject(Error(`Method "${name}" on "${bufferId}" timed out.`));
                }, 10_000);
                pendingPluginCalls.set(id, { iframe: frame, resolve, reject, timer });
                sendPluginHostMessage(frame, { kind: 'call', payload: { id, method: name, args } });
              }),
            };
          }
        }
        const capabilities = [...grantedCapabilities];
        if (capabilities.includes('browser-view')) browserViewBuffers.add(bufferId);
        scoped.registerBuffer({
          id: bufferId,
          title: spec.title || plugin.name,
          description: spec.description || plugin.description,
          keywords: spec.keywords ?? [],
          aliases: spec.aliases ?? [],
          placement: spec.placement || 'side',
          accepts: spec.accepts ?? [],
          priority: spec.priority ?? 0,
          match: plugins.matcherFromManifest(spec.match),
          methods,
          mount: (container, { context }) => {
            if (!container) return;
            const page = crypto.randomUUID() + '.html';
            const themeCss = typeof fileTheme === 'function' ? fileTheme().css : '';
            const html = plugins.buildSandboxHTML(plugin, { bufferId, context: context ?? null, themeCss, capabilities });
            const iframe = document.createElement('iframe');
            iframe.setAttribute('sandbox', 'allow-scripts');
            iframe.title = spec.title || plugin.name;
            iframe.style.cssText = 'flex:1;width:100%;height:100%;border:0;';
            frame = iframe;
            const frameMeta = { pluginId: plugin.id, bufferId, capabilities, subscriptions: new Map(), ready: false, initialContext: context, pendingContext: undefined, queue: [] };
            pluginFrames.set(iframe, frameMeta);
            container.replaceChildren(iframe);
            pi.artifact(html, page).then(() => {
              if (iframe.isConnected) iframe.src = pageURL(page);
            }).catch(err => notice('Plugin "' + plugin.name + '" failed to load: ' + cleanError(err)));
            return () => {
              rejectPluginCallsFor(iframe, `Buffer "${bufferId}" was closed.`);
              unsubscribePluginFrame(frameMeta);
              if (capabilities.includes('browser-view')) pi.browserPlace?.(null).catch(() => {});
              pluginFrames.delete(iframe);
              iframe.remove();
              frame = null;
            };
          },
          onContext: item => {
            const meta = frame && pluginFrames.get(frame);
            if (!meta) return;
            if (meta.ready) {
              frame.contentWindow?.postMessage({ textureHost: true, kind: 'context', payload: item }, '*');
            } else if (item !== meta.initialContext) {
              meta.pendingContext = item;
            }
          },
        });
      }
      for (const act of plugin.actions ?? []) {
        scoped.registerAction({
          id: act.id?.includes(':') ? act.id : plugin.id + ':' + act.id,
          title: act.title || act.id,
          description: act.description ?? '',
          keywords: act.keywords ?? [],
          aliases: act.aliases ?? [],
          accepts: act.accepts ?? [],
          run: item => plugins.openBuffer(
            act.buffer?.includes(':') ? act.buffer : plugin.id + ':' + (act.buffer || specs[0].id || 'main'),
            { context: item },
          ),
        });
      }
    });
    externalPluginIds.add(plugin.id);
  }
  return result;
}
plugins.registerAction({
  id: 'plugins',
  title: 'Plugins',
  description: 'List installed plugins, or run /plugins reload to reload them live',
  keywords: ['plugin', 'reload', 'extensions', 'addons'],
  source: 'texture',
  accepts: ['text'],
  run: async item => {
    const formatPluginLine = p => {
      const status = p.error
        ? ` [error: ${p.error}]`
        : pluginPendingApprovals.has(p.id)
          ? ` [needs approval: ${pluginPendingApprovals.get(p.id).join(', ')}]`
          : p.enabled ? '' : ' [disabled]';
      return `${p.name} (${p.id} v${p.version})${status}`;
    };
    const arg = (item?.text ?? '').trim().toLowerCase();
    if (arg === 'reload') {
      await loadExternalPlugins();
      const loaded = plugins.listPlugins();
      const lines = [`Reloaded ${loaded.length} plugin${loaded.length === 1 ? '' : 's'}${pluginDirPath ? ' from ' + pluginDirPath : ''}.`];
      for (const p of loaded) lines.push(formatPluginLine(p));
      for (const err of pluginLoadErrors) lines.push(`Error (${err.folder}): ${err.message}`);
      return notice(lines.join('\n'));
    }
    const loaded = plugins.listPlugins();
    const lines = loaded.length
      ? loaded.map(formatPluginLine)
      : [`No external plugins loaded${pluginDirPath ? ' in ' + pluginDirPath : ''}.`];
    for (const err of pluginLoadErrors) lines.push(`Error (${err.folder}): ${err.message}`);
    notice(lines.join('\n'));
  },
});
loadExternalPlugins().catch(() => {});
const hideMenu = () => promptPicker.hide();
const updateMenu = () => promptPicker.update();
prompt.addEventListener('input', () => promptPicker.update());
prompt.addEventListener('click', () => promptPicker.update());
prompt.addEventListener('blur', hideMenu);
prompt.addEventListener('keydown', event => {
  if (promptPicker.handleKeydown(event)) return;
  // A phone's keyboard has no Shift+Enter, so there Enter starts a new line and the send button sends.
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !touchScreen.matches) {
    event.preventDefault();
    $('composer').requestSubmit();
  }
});
$('stop').onclick = async () => {
  $('stop').disabled = true;
  const chat = active;
  try { await api(chat.device).abort(chat.id); } catch (err) { controls(); error(err.message, chat); }
};
$('folder').onclick = async () => {
  try { await pi.folder(); } catch (err) { error(err.message); }
};
// A new chat takes over the Pi of the one you leave when that is idle; one still working keeps its own.
$('new').onclick = () => {
  showView(null);
  if (active && !active.busy && !active.opening && !active.el.childElementCount) return focusPrompt(); // already on an empty chat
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
const viewTitles = { packages: 'Packages', scheduled: 'Scheduled', usage: 'Usage' };
function showView(name) {
  if (view === name) return;
  const previous = view;
  view = name;
  if (previous && plugins.getBuffer(previous)?.open) plugins.closeBuffer(previous);
  if (name) closeFind(false);
  for (const other of Object.keys(viewTitles)) {
    $(other).hidden = other !== name;
    $(other + '-nav').classList.toggle('active', other === name);
    other === name ? $(other + '-nav').setAttribute('aria-current', 'page') : $(other + '-nav').removeAttribute('aria-current');
  }
  $('scroll').hidden = $('composer').parentElement.hidden = !!name;
  if ($('catalog-dialog').open) $('catalog-dialog').close();
  if ($('settings-dialog').open) $('settings-dialog').close();
  // With a keyboard the search is ready to type in; on a touch screen focusing it would pop up the keyboard unasked.
  if (name === 'packages') { closePackagePage({ focus: false }); loadInstalled(); if (!touchScreen.matches) $('installed-filter').focus(); }
  else if (name && plugins.getBuffer(name) && !plugins.getBuffer(name).open) plugins.openBuffer(name);
  if (!$('device-menu').hidden) closeDeviceMenu();
  renderHistory();
  renderDevice();
  renderBranches(active && heldElsewhere(active));
}
plugins.registerBuffer({
  id: 'usage',
  title: 'Usage',
  description: 'Show token and cost usage statistics',
  keywords: ['cost', 'tokens', 'spend', 'stats', 'billing'],
  source: 'texture',
  placement: 'main',
  mount: () => { loadUsage(); },
  methods: {
    refresh: {
      description: 'Reload token and cost usage statistics',
      call: () => loadUsage(),
    },
  },
});
plugins.on('buffer:open', ({ id, placement }) => {
  if (placement === 'main' && id in viewTitles && view !== id) showView(id);
});
$('packages-nav').onclick = () => showView('packages');
$('usage-nav').onclick = () => showView('usage');
// Settings: a floating window over whatever is open, with Themes and Shortcuts as tabs. The gear (or its shortcut)
// opens it and closes it again; so do Esc, the close button and a click outside it.
const settingsDialog = $('settings-dialog');
const settingsTabs = { themes: 'Themes', chats: 'Chats', shortcuts: 'Keyboard shortcuts', signins: 'Sign-ins', plugins: 'Plugins' };
let settingsTab = 'themes';
function showSettingsTab(tab) {
  settingsTab = tab;
  for (const name of Object.keys(settingsTabs)) {
    const on = name === tab;
    $('settings-tab-' + name).setAttribute('aria-selected', String(on));
    $('settings-tab-' + name).tabIndex = on ? 0 : -1;
    $('settings-' + name).hidden = !on;
  }
  $('settings-section-title').textContent = settingsTabs[tab];
  stopRecording();
  shortcutNote('');
  if (tab === 'themes') renderThemes(); else if (tab === 'signins') renderSignins(); else if (tab === 'chats') renderChatSettings(); else if (tab === 'plugins') renderPluginsSettings(); else renderShortcuts();
}
function openSettings(tab = settingsTab) {
  if (touchScreen.matches && tab === 'shortcuts') tab = 'themes'; // no Shortcuts tab on a touch screen (see style.css)
  if ($('catalog-dialog').open) $('catalog-dialog').close();
  showSettingsTab(tab);
  settingsDialog.showModal();
  $('settings-nav').classList.add('active');
  $('settings-nav').setAttribute('aria-expanded', 'true');
  // With a keyboard, straight to the theme in use (arrows then move through them); on a touch screen nothing is focused.
  if (touchScreen.matches) document.activeElement?.blur();
  else (tab === 'themes' ? document.querySelector('.theme-card[aria-pressed="true"]') : $('settings-tab-' + tab))?.focus();
}
settingsDialog.addEventListener('close', () => {
  stopRecording();
  $('settings-nav').classList.remove('active');
  $('settings-nav').setAttribute('aria-expanded', 'false');
});
settingsDialog.addEventListener('click', event => { if (event.target === settingsDialog) settingsDialog.close(); }); // the backdrop
$('settings-close').onclick = () => settingsDialog.close();
$('settings-nav').onclick = () => settingsDialog.open ? settingsDialog.close() : openSettings();
for (const name of Object.keys(settingsTabs)) $('settings-tab-' + name).onclick = () => showSettingsTab(name);
function pluginNote(text) {
  const note = $('plugins-note');
  if (note) note.textContent = text ?? '';
}
function renderPluginsSettings() {
  const intro = $('plugins-intro'), list = $('plugins-list');
  if (!list) return;
  if (intro) {
    intro.textContent = pluginDirPath
      ? 'Install external plugins from a GitHub link or local folder into ' + pluginDirPath + '.'
      : 'Install external plugins from a GitHub link or local folder.';
  }
  const loaded = plugins.listPlugins();
  const rows = [];
  for (const p of loaded) {
    const isExternal = externalPluginIds.has(p.id);
    const pending = pluginPendingApprovals.get(p.id) ?? [];
    const row = document.createElement('div');
    row.className = 'plugin-row' + (p.error ? ' plugin-row-error' : pending.length ? ' plugin-row-pending' : '');
    const main = document.createElement('div');
    main.className = 'plugin-row-main';
    const head = document.createElement('div');
    head.className = 'plugin-row-head';
    const name = document.createElement('strong');
    name.textContent = p.name;
    const ver = document.createElement('span');
    ver.className = 'muted';
    ver.textContent = p.id + ' v' + p.version;
    head.append(name, ver);
    const meta = document.createElement('div');
    meta.className = 'plugin-row-meta';
    meta.textContent = p.description || (isExternal ? 'External sandboxed plugin' : 'Built-in plugin');
    main.append(head, meta);
    if (p.capabilities?.length) {
      const caps = document.createElement('div');
      caps.className = 'plugin-row-caps';
      for (const cap of p.capabilities) {
        const chip = document.createElement('span');
        const approved = p.grantedCapabilities?.includes(cap);
        chip.className = 'plugin-cap' + (approved ? ' granted' : ' pending');
        chip.textContent = approved ? cap : 'needs approval: ' + cap;
        chip.title = plugins.CAPABILITIES[cap] ?? cap;
        caps.append(chip);
      }
      main.append(caps);
    }
    if (pending.length) {
      const reqNote = document.createElement('div');
      reqNote.className = 'plugin-row-meta';
      reqNote.textContent = 'Requests: ' + pending.map(c => plugins.CAPABILITIES[c] ?? c).join(' ');
      main.append(reqNote);
    }
    if (p.error) {
      const errLine = document.createElement('div');
      errLine.className = 'plugin-row-meta plugin-row-errtext';
      errLine.textContent = 'Setup failed: ' + p.error;
      main.append(errLine);
    }
    row.append(main);
    const controlsWrap = document.createElement('div');
    controlsWrap.style.cssText = 'display:flex;align-items:center;gap:6px;flex:none;';
    if (pending.length && isExternal) {
      const approveBtn = document.createElement('button');
      approveBtn.type = 'button';
      approveBtn.className = 'pkg-button primary';
      approveBtn.textContent = 'Approve & enable';
      approveBtn.onclick = async () => {
        approveBtn.disabled = true;
        pluginGrants[p.id] = [...p.capabilities];
        savePluginGrants();
        disabledPlugins.delete(p.id);
        saveDisabledPlugins();
        await loadExternalPlugins();
        pluginNote('Approved capabilities and enabled ' + p.name + '.');
        renderPluginsSettings();
      };
      controlsWrap.append(approveBtn);
    } else {
      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'pkg-button' + (p.enabled ? '' : ' primary');
      toggleBtn.setAttribute('aria-pressed', String(p.enabled));
      toggleBtn.textContent = p.enabled ? 'Disable' : 'Enable';
      toggleBtn.onclick = () => {
        const next = !p.enabled;
        if (next) disabledPlugins.delete(p.id);
        else disabledPlugins.add(p.id);
        saveDisabledPlugins();
        plugins.setPluginEnabled(p.id, next);
        pluginNote((next ? 'Enabled ' : 'Disabled ') + p.name + '.');
        renderPluginsSettings();
      };
      controlsWrap.append(toggleBtn);
    }
    if (isExternal && pi.removePlugin) {
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'pkg-button';
      removeBtn.textContent = 'Remove';
      removeBtn.onclick = async () => {
        removeBtn.disabled = true;
        try {
          await pi.removePlugin(p.id);
          disabledPlugins.delete(p.id);
          saveDisabledPlugins();
          delete pluginGrants[p.id];
          savePluginGrants();
          await loadExternalPlugins();
          pluginNote('Removed ' + p.name + '.');
          renderPluginsSettings();
        } catch (err) {
          removeBtn.disabled = false;
          pluginNote(cleanError(err));
        }
      };
      controlsWrap.append(removeBtn);
    }
    row.append(controlsWrap);
    rows.push(row);
  }
  for (const err of pluginLoadErrors) {
    const row = document.createElement('div');
    row.className = 'plugin-row plugin-row-error';
    const main = document.createElement('div');
    main.className = 'plugin-row-main';
    const head = document.createElement('div');
    head.className = 'plugin-row-head';
    const name = document.createElement('strong');
    name.textContent = err.folder;
    head.append(name);
    const meta = document.createElement('div');
    meta.className = 'plugin-row-meta';
    meta.textContent = err.message;
    main.append(head, meta);
    row.append(main);
    rows.push(row);
  }
  if (!rows.length) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'No plugins loaded yet.';
    list.replaceChildren(empty);
    return;
  }
  list.replaceChildren(...rows);
}
const pluginsInstallForm = $('plugins-install-form');
const pluginsBrowseBtn = $('plugins-browse-btn');
if (pluginsBrowseBtn && pi.pickPluginFolder) {
  pluginsBrowseBtn.hidden = false;
  pluginsBrowseBtn.onclick = async () => {
    const folder = await pi.pickPluginFolder().catch(() => null);
    if (!folder) return;
    const input = $('plugins-install-path');
    input.value = folder;
    pluginsInstallForm?.requestSubmit();
  };
}
if (pluginsInstallForm) {
  pluginsInstallForm.onsubmit = async event => {
    event.preventDefault();
    const input = $('plugins-install-path'), btn = $('plugins-install-btn');
    const sourcePath = input.value.trim();
    if (!sourcePath) return;
    if (!pi.installPlugin) return pluginNote('Plugin install is not available here.');
    btn.disabled = true;
    pluginNote('Installing…');
    try {
      const installed = await pi.installPlugin(sourcePath);
      input.value = '';
      await loadExternalPlugins();
      const pending = pluginPendingApprovals.get(installed.id) ?? [];
      pluginNote(pending.length
        ? 'Installed ' + installed.name + '. Review requested capabilities below and click Approve & enable.'
        : 'Installed ' + installed.name + ' (' + installed.id + ' v' + installed.version + ').');
      renderPluginsSettings();
    } catch (err) {
      pluginNote(cleanError(err));
    } finally {
      btn.disabled = false;
    }
  };
}
const pluginsReloadBtn = $('plugins-reload');
if (pluginsReloadBtn) {
  pluginsReloadBtn.onclick = async () => {
    pluginsReloadBtn.disabled = true;
    try {
      await loadExternalPlugins();
      pluginNote('Reloaded ' + plugins.listPlugins().length + ' plugin' + (plugins.listPlugins().length === 1 ? '' : 's') + '.');
      renderPluginsSettings();
    } catch (err) {
      pluginNote(cleanError(err));
    } finally {
      pluginsReloadBtn.disabled = false;
    }
  };
}
// Arrow keys move between the tabs, as in any tab list.
document.querySelector('.settings-tablist').addEventListener('keydown', event => {
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  const names = Object.keys(settingsTabs).filter(name => $('settings-tab-' + name).offsetParent); // shown ones only
  const next = names[(names.indexOf(settingsTab) + (event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1) + names.length) % names.length];
  showSettingsTab(next);
  $('settings-tab-' + next).focus();
});

// Shortcuts: each action with its keys. Clicking the keys records new ones: press them (Esc cancels, Backspace
// leaves the action without a shortcut). Keys another action had move over, and that one is left without.
// Editing keys (copy, paste, undo, select all), the window's own (quit, close, zoom) and keys without Ctrl, ⌘ or Alt
// (they'd take over typing) are refused; F1–F12 work alone.
const reservedKeys = new Set(['Mod+C', 'Mod+V', 'Mod+X', 'Mod+A', 'Mod+Z', 'Mod+Shift+Z', 'Mod+Y', 'Mod+Q', 'Mod+W', 'Mod+=', 'Mod+-', 'Mod+0', 'Mod+Shift+I']);
const shortcutNote = (text, error = false) => { $('shortcut-note').textContent = text; $('shortcut-note').classList.toggle('error', error); };
const resetIcon = textureIconHTML('rotate-ccw');
function keysContent(keys) {
  if (!keys) { const none = document.createElement('span'); none.className = 'shortcut-none'; none.textContent = 'None'; return [none]; }
  return keyParts(keys).map(part => { const kbd = document.createElement('kbd'); kbd.textContent = part; return kbd; });
}
function renderShortcuts(focusId) {
  const rows = [];
  for (const group of [...new Set(SHORTCUTS.map(item => item.group))]) {
    const head = document.createElement('h4'); head.className = 'shortcut-group'; head.textContent = group;
    rows.push(head, ...SHORTCUTS.filter(item => item.group === group).map(item => {
      const row = document.createElement('div');
      row.className = 'shortcut-row' + (shortcutKeys[item.id] !== item.keys ? ' changed' : '');
      row.dataset.id = item.id;
      const label = document.createElement('span'); label.className = 'shortcut-label'; label.textContent = item.label;
      const keys = document.createElement('button'); keys.type = 'button'; keys.className = 'shortcut-keys';
      keys.setAttribute('aria-label', 'Change the shortcut for ' + item.label + ': ' + (shortcutText(item.id) || 'none'));
      keys.append(...keysContent(shortcutKeys[item.id]));
      keys.onclick = () => recordingShortcut === item.id ? stopRecording(item.id) : startRecording(item.id);
      const reset = document.createElement('button'); reset.type = 'button'; reset.className = 'pkg-icon shortcut-reset';
      reset.innerHTML = resetIcon;
      reset.title = 'Back to ' + keysText(item.keys);
      reset.setAttribute('aria-label', 'Reset ' + item.label + ' to ' + keysText(item.keys));
      reset.onclick = () => setShortcut(item.id, item.keys);
      row.append(label, keys, reset);
      return row;
    }));
  }
  $('shortcut-list').replaceChildren(...rows);
  $('shortcuts-reset').disabled = SHORTCUTS.every(item => shortcutKeys[item.id] === item.keys);
  if (focusId) $('shortcut-list').querySelector('[data-id="' + focusId + '"] .shortcut-keys')?.focus();
}
function startRecording(id) {
  stopRecording();
  recordingShortcut = id;
  const button = $('shortcut-list').querySelector('[data-id="' + id + '"] .shortcut-keys');
  button.classList.add('recording');
  button.textContent = 'Press keys…';
  button.focus();
  shortcutNote('Press the new keys for ' + SHORTCUTS.find(item => item.id === id).label + '. Esc cancels, Backspace removes it.');
}
function stopRecording(focusId) {
  if (!recordingShortcut) return;
  recordingShortcut = null;
  renderShortcuts(focusId);
}
function saveShortcuts() {
  const changed = Object.fromEntries(SHORTCUTS.filter(item => shortcutKeys[item.id] !== item.keys).map(item => [item.id, shortcutKeys[item.id]]));
  try { Object.keys(changed).length ? localStorage.setItem('shortcuts', JSON.stringify(changed)) : localStorage.removeItem('shortcuts'); } catch {}
  showShortcutHints();
}
function setShortcut(id, keys) {
  const item = SHORTCUTS.find(entry => entry.id === id);
  const other = keys && SHORTCUTS.find(entry => entry.id !== id && shortcutKeys[entry.id] === keys);
  shortcutKeys[id] = keys;
  if (other) shortcutKeys[other.id] = '';
  recordingShortcut = null;
  saveShortcuts();
  renderShortcuts(id);
  shortcutNote(!keys ? item.label + ' has no shortcut now.'
    : other ? keysText(keys) + ' is ' + item.label + ' now; ' + other.label + ' has no shortcut.'
    : item.label + ': ' + keysText(keys) + '.');
}
$('shortcuts-reset').onclick = () => {
  stopRecording();
  shortcutKeys = { ...shortcutDefaults };
  saveShortcuts();
  renderShortcuts();
  shortcutNote('All shortcuts are back to their defaults.');
};
// While recording, every key goes to the recorder (before any shortcut, and before Esc can close the window).
document.addEventListener('keydown', event => {
  if (!recordingShortcut) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (['Control', 'Meta', 'Alt', 'Shift', 'AltGraph', 'CapsLock', 'OS'].includes(event.key)) return; // wait for the key itself
  const id = recordingShortcut, plain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
  if (event.key === 'Escape' && plain) { stopRecording(id); shortcutNote(''); return; }
  if ((event.key === 'Backspace' || event.key === 'Delete') && plain) return setShortcut(id, '');
  const keys = comboOf(event);
  if (!keys) return shortcutNote('Texture can’t use that key. Try another.', true);
  if (!/(^|\+)(Mod|Alt)\+/.test(keys) && !/^(Shift\+)?F\d{1,2}$/.test(keys)) return shortcutNote(keysText(keys) + ' would take over typing: add Ctrl' + (isMac ? ' or ⌘' : '') + ' or Alt.', true);
  if (reservedKeys.has(keys)) return shortcutNote(keysText(keys) + ' is kept for editing or the window. Try another.', true);
  setShortcut(id, keys);
}, true);
// Clicking anywhere else while recording calls it off (the shortcut buttons themselves handle their own clicks).
document.addEventListener('pointerdown', event => {
  if (recordingShortcut && !event.target.closest?.('#shortcut-list button, #shortcuts-reset')) { stopRecording(); shortcutNote(''); }
}, true);
// Switches are staged: flip as many as you like, then Save writes them to Pi's settings together (Discard drops them).
// Each package also has a page with its README, read from its folder or, for one on npm, from the npm registry.
const pkgChanges = new Map(); // resource path -> { type, path, enabled }
const pkgOpen = new Set(); // keys of the cards shown open
let pkgKind = 'all', pagePackage = null;
// Messages go where you are looking: a package's page, the catalog window, or the list.
function packageStatus(text, isError = false) {
  const where = !$('package-page').hidden ? 'package-page-status' : $('catalog-dialog').open ? 'catalog-status' : 'packages-status';
  for (const id of ['package-page-status', 'catalog-status', 'packages-status']) if (id !== where) $(id).textContent = '';
  $(where).textContent = text.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  $(where).classList.toggle('error', isError);
}
// Runs one package change at a time, with the controls that start one disabled meanwhile.
let packageBusy = false;
const packageControls = () => document.querySelectorAll('#packages button:not(.pkg-expand, .pkg-back, .catalog-name, #browse-catalog, #catalog-close, [aria-pressed]), #packages .pkg-switch');
async function packageTask(label, task) {
  if (packageBusy) return;
  packageBusy = true;
  packageControls().forEach(el => { el.disabled = true; });
  packageStatus(label);
  try { await task(); }
  catch (err) { packageStatus(err.message ?? String(err), true); }
  finally {
    packageBusy = false;
    packageControls().forEach(el => { el.disabled = false; });
  }
}
// Package calls go to the device the Packages tab shows (on the desktop app, picked with the top bar's device button);
// a server running an older Texture lacks the newer ones.
const pkgCall = (method, ...args) => pkgCallOn(pkgDevice, method, ...args);
async function pkgCallOn(device, method, ...args) {
  if (device === 'local') return pi[method](...args);
  const name = deviceOf(device).name;
  try { return await pi.deviceCall(device, method, args); }
  catch (err) {
    const message = cleanError(err);
    throw Error(/Unknown request/.test(message) ? name + ' runs an older Texture without this. Update the server to use it.' : message);
  }
}
function switchPkgDevice(id) {
  if (id === pkgDevice) return;
  if (packageBusy) return packageStatus('Wait for the package change to finish first.', true);
  if (pkgChanges.size && !confirm('Discard ' + plural(pkgChanges.size, 'unsaved change') + ' to ' + (pkgDevice === 'local' ? 'this computer' : deviceOf(pkgDevice).name) + '’s packages?')) return;
  pkgDevice = id;
  pkgChanges.clear(); pkgUpdates = {}; updatesFor = ''; installed = null; resetConnectors();
  if (pagePackage) closePackagePage({ focus: false });
  $('installed-list').replaceChildren(); $('pkg-chips').hidden = true; $('pkg-savebar').hidden = true; $('update-all').hidden = true;
  renderDevice();
  packageStatus(id === 'local' ? '' : 'Loading ' + deviceOf(id).name + '’s packages…');
  loadInstalled().then(() => { if (pkgDevice === id && id !== 'local' && installed) packageStatus(''); });
}
async function loadInstalled() {
  const device = pkgDevice;
  try {
    const list = await pkgCall('packages');
    if (device !== pkgDevice) return; // switched meanwhile
    installed = list;
    // A staged change for something gone, or that now matches what Pi has, is dropped.
    const now = new Map(Object.values(installed.resources).flat().map(r => [r.path, r.enabled]));
    for (const [path, change] of pkgChanges) if (change.type !== 'connectors' && (!now.has(path) || now.get(path) === change.enabled)) pkgChanges.delete(path);
    renderInstalled(); renderCatalog();
    checkUpdates(); loadConnectors();
  }
  catch (err) { if (device === pkgDevice) packageStatus(err.message ?? String(err), true); }
}
// Updates: npm is asked which of your npm packages have a newer version out (again after 5 minutes, or straight away
// after an install, update or removal). Those cards say so and get an Update icon; Update all updates every package.
let pkgUpdates = {}, updatesChecked = 0, updatesFor = '';
async function checkUpdates({ force = false } = {}) {
  const device = pkgDevice, list = installed && device + '\n' + installed.packages.map(p => p.source + '@' + p.version).join('\n');
  if (!installed || !pi.packageUpdates || (!force && list === updatesFor && Date.now() - updatesChecked < 5 * 60_000)) return;
  updatesChecked = Date.now(); updatesFor = list;
  try {
    const found = await pkgCall('packageUpdates', installed.packages.map(({ source, version }) => ({ source, version: version ?? null })));
    if (device !== pkgDevice) return;
    pkgUpdates = found;
    renderInstalled();
    if (pagePackage) renderPageActions(pagePackage, pagePackage.info ?? {});
  } catch { if (device === pkgDevice) { updatesChecked = 0; updatesFor = ''; } } // offline, say: no labels, and another try next time
}
const updateFor = pkg => pkg && pkgUpdates[pkg.source];
function updatePackage(pkg) {
  const label = packageLabel(pkg.source), to = updateFor(pkg);
  return packageTask('Updating ' + label + (to ? ' to v' + to : '') + '…', async () => {
    await pkgCall('updatePackage', pkg.source);
    delete pkgUpdates[pkg.source];
    await loadInstalled();
    const now = installed.packages.find(p => p.source === pkg.source)?.version;
    packageStatus('Updated ' + label + (now ? ' to v' + now : '') + '. Chats you start next use it.');
  });
}
$('update-all').onclick = () => {
  const count = Object.keys(pkgUpdates).length;
  packageTask('Updating every package' + (count ? ' (' + plural(count, 'newer version') + ' on npm)' : '') + '… This can take a few minutes.', async () => {
    await pkgCall('updatePackages');
    pkgUpdates = {};
    await loadInstalled();
    packageStatus('Updated your packages. Chats you start next use them.');
  });
};
const kinds = { extensions: 'Extensions', skills: 'Skills', prompts: 'Prompts' };
const kindTag = { extensions: 'Extension', skills: 'Skill', prompts: 'Prompt' };
// A skill is named by its folder, a prompt by its /command, an extension by its file in the package.
function resourceName(type, resource) {
  if (resource.name) return resource.name;
  const parts = resource.path.split(/[\\/]/);
  if (type === 'skills') return parts.at(-1) === 'SKILL.md' ? parts.at(-2) : parts.at(-1).replace(/\.md$/, '');
  if (type === 'prompts') return '/' + parts.at(-1).replace(/\.md$/, '');
  return resource.baseDir && resource.path.startsWith(resource.baseDir) ? resource.path.slice(resource.baseDir.length + 1) : parts.at(-1);
}
const packageLabel = source => source.replace(/^npm:/, '');
const sourceKind = source => /^npm:/.test(source) ? 'npm' : /^(?:git:|git@|ssh:)/.test(source) || /\.git$/.test(source) ? 'git' : /^https:/.test(source) ? 'URL' : 'local';
const npmName = source => /^npm:/.test(source) ? source.slice(4).replace(/(.)@[^/@]*$/, '$1') : null;
const isOn = resource => pkgChanges.get(resource.path)?.enabled ?? resource.enabled;
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
function packageGroups() {
  const groups = installed.packages.map(pkg => ({ key: pkg.source, pkg, title: packageLabel(pkg.source), resources: [] }));
  const own = { key: ':own', title: 'Your own files', note: installed.agentDir, resources: [] };
  const texture = { key: ':texture', title: 'Built into Texture', builtIn: true, resources: [] };
  for (const type of Object.keys(kinds)) {
    for (const resource of installed.resources[type] ?? []) {
      const group = resource.origin === 'package' ? groups.find(g => g.pkg.source === resource.source) : resource.origin === 'texture' ? texture : own;
      group?.resources.push({ type, resource, name: resourceName(type, resource) });
    }
  }
  if (own.resources.length) groups.push(own);
  if (texture.resources.length) groups.push(texture);
  return groups;
}
function stage(changes) {
  for (const { type, resource, enabled } of changes) {
    if (enabled === resource.enabled) pkgChanges.delete(resource.path);
    else pkgChanges.set(resource.path, { type, path: resource.path, enabled });
  }
  renderInstalled();
}
function switchInput(checked, label, key) {
  const box = document.createElement('input');
  box.type = 'checkbox'; box.className = 'pkg-switch'; box.setAttribute('role', 'switch');
  box.checked = checked; box.disabled = packageBusy; box.setAttribute('aria-label', label); box.dataset.focusKey = key;
  return box;
}
function button(text, className, onclick) {
  const b = document.createElement('button'); b.type = 'button'; b.className = className; b.textContent = text; b.onclick = onclick; b.disabled = packageBusy && !/pkg-expand|pkg-back|catalog-name/.test(className);
  return b;
}
// A card's actions are icons, named by their tooltip and label.
const pkgIcons = {
  page: textureIconHTML('file-text'), folder: textureIconHTML('folder'),
  remove: textureIconHTML('trash-2'), update: textureIconHTML('download'),
};
function iconButton(icon, label, onclick) {
  const b = button('', 'pkg-icon ' + icon, onclick);
  b.title = label; b.setAttribute('aria-label', label); b.dataset.icon = icon;
  b.innerHTML = pkgIcons[icon];
  return b;
}
function renderChips(all) {
  const counts = { all: all.length, off: all.filter(r => !isOn(r.resource)).length };
  for (const type of ['connectors', ...Object.keys(kinds)]) counts[type] = all.filter(r => r.type === type).length;
  const labels = { all: 'All', connectors: 'Connectors', ...kinds, off: 'Turned off' };
  const focused = document.activeElement?.closest('#pkg-chips')?.dataset.kind ?? document.activeElement?.dataset.kind;
  $('pkg-chips').replaceChildren(...Object.keys(labels).filter(kind => kind === 'all' || kind === pkgKind || counts[kind]).map(kind => {
    const chip = document.createElement('button'); chip.type = 'button'; chip.dataset.kind = kind;
    chip.textContent = labels[kind] + ' · ' + counts[kind];
    chip.setAttribute('aria-pressed', String(kind === pkgKind));
    chip.onclick = () => { pkgKind = kind; renderInstalled(); };
    return chip;
  }));
  if (focused) document.querySelector('#pkg-chips [data-kind="' + focused + '"]')?.focus();
  $('pkg-chips').hidden = !all.length;
}
function renderInstalled() {
  if (!installed) return;
  const focusKey = document.activeElement?.closest('#installed-list') && document.activeElement.dataset.focusKey;
  const filter = $('installed-filter').value.trim().toLowerCase();
  const groups = packageGroups();
  renderChips([...connectorGroups(), ...groups].flatMap(g => g.resources));
  const connected = connectorSection(filter); // the connectors' own group, above the packages (connectors.js)
  const narrowed = !!filter || pkgKind !== 'all';
  const cards = groups.map(group => {
    const failure = installed.failures.find(f => f.source === group.pkg?.source);
    const matches = !filter || group.title.toLowerCase().includes(filter);
    const shown = group.resources.filter(r => (pkgKind === 'all' || (pkgKind === 'off' ? !isOn(r.resource) : r.type === pkgKind))
      && (matches || r.name.toLowerCase().includes(filter)));
    if (!shown.length && !(matches && pkgKind === 'all')) return null;
    const open = pkgOpen.has(group.key) || (narrowed && shown.length > 0);
    const on = group.resources.filter(r => isOn(r.resource)).length;
    const card = document.createElement('article');
    card.className = 'pkg-card' + (group.pkg ? '' : ' own') + (group.builtIn ? ' built-in' : '') + (failure ? ' failed' : '') + (open ? ' open' : '')
      + (group.resources.some(r => pkgChanges.has(r.resource.path)) ? ' changed' : '');
    const head = document.createElement('div'); head.className = 'pkg-head';
    const expand = button('', 'pkg-expand', null);
    expand.setAttribute('aria-expanded', String(open)); expand.dataset.focusKey = 'open:' + group.key;
    expand.replaceChildren(window.lucide.createElement(window.lucide.icons.ChevronRight, { 'aria-hidden': 'true' }));
    const title = document.createElement('span'); title.className = 'pkg-title';
    const name = document.createElement('strong'); name.textContent = group.title; name.title = group.pkg?.source ?? group.note;
    const meta = document.createElement('span'); meta.className = 'pkg-meta';
    meta.textContent = failure ? failure.message
      : group.pkg ? [sourceKind(group.pkg.source), group.pkg.version && 'v' + group.pkg.version, group.resources.length ? on + ' of ' + group.resources.length + ' on' : 'nothing to load'].filter(Boolean).join(' · ')
      : [group.builtIn ? 'Ships with Texture' : group.note, on + ' of ' + group.resources.length + ' on'].join(' · ');
    const newer = !failure && updateFor(group.pkg);
    if (newer) { // the newer version right after the installed one: v1.2.0 → 1.3.0
      const text = meta.textContent, from = text.indexOf('v' + group.pkg.version), at = from + group.pkg.version.length + 1;
      const kind = document.createElement('span'); kind.className = 'pkg-kind'; kind.textContent = text.slice(0, from); // "npm · ", left out on a phone
      const badge = document.createElement('span'); badge.className = 'pkg-update'; badge.textContent = ' → ' + newer;
      badge.title = 'v' + newer + ' is out';
      meta.replaceChildren(kind, text.slice(from, at), badge, text.slice(at));
    }
    title.append(name, meta);
    expand.append(title);
    head.append(expand);
    const body = document.createElement('div'); body.className = 'pkg-body'; body.hidden = !open;
    expand.onclick = () => {
      const opening = body.hidden;
      body.hidden = !opening; card.classList.toggle('open', opening); expand.setAttribute('aria-expanded', String(opening));
      opening ? pkgOpen.add(group.key) : pkgOpen.delete(group.key);
    };
    if (newer) head.append(iconButton('update', 'Update to v' + newer, () => updatePackage(group.pkg)));
    if (group.pkg) head.append(iconButton('page', 'Page: README and details', () => openPackagePage({ source: group.pkg.source })));
    const folder = group.pkg?.installedPath ?? group.note;
    if (folder && !group.builtIn && !pi.remote && pkgDevice === 'local') head.append(iconButton('folder', 'Open folder', () => pi.showPackagePath(folder).catch(err => packageStatus(err.message, true))));
    if (group.pkg) head.append(iconButton('remove', 'Remove ' + group.title, () => removePackage(group.pkg)));
    if (group.resources.length) {
      const all = switchInput(on === group.resources.length, 'Everything in ' + group.title, 'all:' + group.key);
      all.indeterminate = on > 0 && on < group.resources.length;
      all.onchange = () => stage(group.resources.map(r => ({ ...r, enabled: all.checked })));
      head.append(all);
    }
    card.append(head);
    for (const { type, resource, name: itemName } of shown) {
      const row = document.createElement('label');
      row.className = 'pkg-resource' + (isOn(resource) ? '' : ' off') + (pkgChanges.has(resource.path) ? ' changed' : '');
      row.title = resource.origin === 'texture' ? 'Lets the model draw charts, diagrams and small interactive widgets in the chat' : resource.path;
      const tag = document.createElement('span'); tag.className = 'pkg-tag'; tag.textContent = kindTag[type];
      const text = document.createElement('span'); text.className = 'pkg-resource-name'; text.textContent = itemName;
      const box = switchInput(isOn(resource), itemName, 'item:' + resource.path);
      box.onchange = () => stage([{ type, resource, enabled: box.checked }]);
      row.append(tag, text, box);
      body.append(row);
    }
    if (!group.resources.length && !failure) {
      const p = document.createElement('p'); p.className = 'pkg-empty'; p.textContent = 'No extensions, skills or prompts.'; body.append(p);
    }
    card.append(body);
    return card;
  }).filter(Boolean);
  // The built-in card alone still counts as nothing installed: the note goes above it.
  if (connected && !cards.length && (filter || pkgKind !== 'all')) { /* what matches is a connector */ }
  else if (!cards.length || (!narrowed && cards.every(card => card.classList.contains('built-in')))) {
    const p = document.createElement('p'); p.className = 'pkg-empty';
    p.textContent = filter ? 'Nothing installed matches “' + filter + '”. Press Enter to look in the catalog.'
      : pkgKind !== 'all' ? 'Nothing here.' : 'Nothing installed yet. Find packages with Browse catalog.';
    cards.unshift(p);
  }
  if (connected && cards.length) cards.unshift(loginEl('h2', { className: 'pkg-section-title', textContent: 'Packages' }));
  $('installed-list').replaceChildren(...(connected ? [connected] : []), ...cards);
  const updates = Object.keys(pkgUpdates).filter(source => installed.packages.some(p => p.source === source)).length;
  $('update-all').hidden = !installed.packages.length;
  $('update-all').innerHTML = pkgIcons.update + '<span class="update-label">Update all</span>'
    + (updates ? '<span class="update-count">' + updates + '</span>' : '');
  $('update-all').setAttribute('aria-label', 'Update all' + (updates ? ', ' + plural(updates, 'newer version') : ''));
  $('update-all').title = (updates ? plural(updates, 'package') + ' with a newer version on npm. ' : '') + 'Updates every installed package, from npm, git or a URL.';
  if (focusKey) [...document.querySelectorAll('#installed-list [data-focus-key]')].find(el => el.dataset.focusKey === focusKey)?.focus();
  const count = pkgChanges.size;
  $('pkg-savebar').hidden = !count;
  $('pkg-pending').textContent = plural(count, 'unsaved change') + ' · they apply to chats you start next';
}
$('installed-filter').oninput = renderInstalled;
$('pkg-discard').onclick = () => { pkgChanges.clear(); renderInstalled(); packageStatus(''); };
$('pkg-save').onclick = () => {
  const changes = [...pkgChanges.values()];
  if (!changes.length) return;
  packageTask('Saving ' + plural(changes.length, 'change') + '…', async () => {
    const switched = changes.filter(c => c.type === 'connectors'), resources = changes.filter(c => c.type !== 'connectors');
    if (resources.length) await pkgCall('togglePackageResources', resources);
    if (switched.length) await pkgCall('toggleConnectors', switched.map(({ path, enabled }) => ({ name: path.slice('mcp:'.length), enabled })));
    pkgChanges.clear();
    await loadInstalled();
    packageStatus('Saved ' + plural(changes.length, 'change') + '. Chats you start next use them.');
  });
};
function removePackage(pkg) {
  const label = packageLabel(pkg.source);
  if (!confirm('Remove ' + label + '? Pi uninstalls it and stops loading its extensions, skills and prompts.')) return;
  return packageTask('Removing ' + label + '…', async () => {
    // Pi saves a local package's path relative to its settings file, and removes it by its full path.
    const local = /^[./~]/.test(pkg.source) && pkg.installedPath;
    await pkgCall('removePackage', local || pkg.source);
    if (pagePackage) closePackagePage(); // its page offered Remove: back to where it was opened from
    await loadInstalled();
    packageStatus('Removed ' + label + '. Chats you start next go without it.');
  });
}
// Browse catalog: a floating window over the list, with popular packages until you search. Esc or × closes it.
let catalogKind = 'packages'; // or 'connectors', drawn by connectors.js
function openCatalog(query, kind = catalogKind) {
  setCatalogKind(kind);
  const dialog = $('catalog-dialog');
  // A dialog focuses its first field (the search) on opening; on a touch screen that brings up the keyboard, so
  // there it starts on the close button instead.
  $('catalog-close').autofocus = touchScreen.matches;
  if (!dialog.open) { dialog.showModal(); loadOtherPackages(); }
  showCatalogGrid();
  if (kind === 'connectors') { if (query !== undefined) $('catalog-query').value = query; searchConnectors($('catalog-query').value.trim()); }
  else if (query !== undefined && query !== catalogQuery) { $('catalog-query').value = query; searchCatalog(query); }
  else if (catalogQuery === undefined) searchCatalog('');
  else renderCatalog();
  if (!touchScreen.matches) $('catalog-query').focus();
}
function setCatalogKind(kind) {
  catalogKind = kind;
  for (const b of $('catalog-kinds').children) b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
  const connecting = kind === 'connectors';
  $('catalog-query').placeholder = connecting ? 'Search connectors' : 'Search Pi packages on npm';
  $('catalog-query').setAttribute('aria-label', connecting ? 'Search connectors' : 'Search the Pi package catalog');
  $('catalog-installed-only').closest('label').hidden = connecting;
}
// The switch keeps what you typed, and looks for it on the other side.
$('catalog-kinds').onclick = event => {
  const kind = event.target.closest('button')?.dataset.kind;
  if (!kind || kind === catalogKind) return;
  setCatalogKind(kind); packageStatus(''); $('catalog-list').scrollTop = 0; $('catalog-list').replaceChildren();
  runCatalogSearch();
};
const runCatalogSearch = () => { const query = $('catalog-query').value.trim(); return catalogKind === 'connectors' ? searchConnectors(query) : query === catalogQuery ? renderCatalog() : searchCatalog(query); };
$('browse-catalog').onclick = () => openCatalog(undefined, pkgKind === 'connectors' ? 'connectors' : 'packages');
$('catalog-close').onclick = () => $('catalog-dialog').close();
// A click on the dimmed backdrop (the dialog itself, outside its content) closes it too.
$('catalog-dialog').addEventListener('click', event => { if (event.target === $('catalog-dialog')) $('catalog-dialog').close(); });
// Esc on a package's page goes back to the cards; Esc on the cards closes the window.
$('catalog-dialog').addEventListener('cancel', event => { if (pagePackage?.inCatalog) { event.preventDefault(); closePackagePage(); } });
// (The event can come late, with the window already open again.)
$('catalog-dialog').addEventListener('close', () => { if ($('catalog-dialog').open) return; if (pagePackage?.inCatalog) closePackagePage({ focus: false }); $('catalog-status').textContent = ''; });
$('catalog-installed-only').onchange = renderCatalog;
$('source-toggle').onclick = () => {
  const show = $('source-install').hidden;
  $('source-install').hidden = !show;
  $('source-toggle').setAttribute('aria-expanded', String(show));
  if (show) $('source').focus();
};

// The catalog: npm packages marked pi-package, the same list pi.dev/packages shows. Popular ones until you search.
// The catalog loads 48 packages at a time, most weekly downloads first, and the next 48 as you near the end.
let catalog = [], catalogLoading = false, catalogMore = false, catalogTotal = null, catalogFailed = false;
function searchCatalog(query) {
  catalogQuery = query; catalog = []; catalogMore = false; catalogTotal = null;
  $('catalog-list').scrollTop = 0;
  return loadCatalogPage();
}
async function loadCatalogPage() {
  const query = catalogQuery, offset = catalog.length;
  catalogLoading = true; catalogFailed = false;
  renderCatalog();
  try {
    const page = await pi.catalogPage(query, offset, 48);
    if (catalogQuery !== query || catalog.length !== offset) return;
    catalog.push(...page.items);
    catalogMore = page.more; catalogTotal = page.total;
    packageStatus('');
  } catch (err) {
    if (catalogQuery !== query) return;
    catalogFailed = true; // the sentinel becomes a Try again button, rather than retrying by itself
    packageStatus(err.message ?? String(err), true);
  } finally {
    if (catalogQuery === query) { catalogLoading = false; renderCatalog(); }
  }
}
// Watches the end of the list: once it is within a screen of view, the next page loads.
const catalogObserver = new IntersectionObserver(entries => {
  if (entries.some(entry => entry.isIntersecting) && catalogKind === 'packages' && catalogMore && !catalogLoading && !catalogFailed) loadCatalogPage();
}, { root: $('catalog-list'), rootMargin: '0px 0px 800px 0px' });
const isInstalled = name => installed?.packages.some(pkg => pkg.source === 'npm:' + name || pkg.source.startsWith('npm:' + name + '@'));
// The npm packages each of your other devices has, so one installed here still offers Install on the devices without
// it (asked when the catalog or a package's page opens, and after an install). A device not asked yet counts as without.
const otherPkgs = new Map(); // device id → Set of npm names
const npmNames = list => new Set(list.packages.map(p => p.source.match(/^npm:(@?[^@]+)/)?.[1]).filter(Boolean));
const pkgTargets = () => deviceList.filter(d => d.kind === 'local' || d.kind === 'server');
const installedOn = (id, name) => id === pkgDevice ? !!isInstalled(name) : !!otherPkgs.get(id)?.has(name);
// The online devices a package can still go on: those without it.
const missingOn = name => pkgServers().length ? pkgTargets().filter(d => d.status === 'online' && !installedOn(d.id, name)).map(d => d.id) : [];
let otherPkgsAsked = 0;
async function loadOtherPackages() {
  if (!pkgServers().length) return;
  loadOtherConnectors();
  const asked = ++otherPkgsAsked;
  await Promise.allSettled(pkgTargets().filter(d => d.status === 'online' && d.id !== pkgDevice).map(async d => {
    const list = await pkgCallOn(d.id, 'packages');
    if (asked === otherPkgsAsked) otherPkgs.set(d.id, npmNames(list));
  }));
  if (asked !== otherPkgsAsked) return;
  renderCatalog();
  if (pagePackage) renderPageActions(pagePackage, pagePackage.info ?? {});
}
// Installs on the device the tab shows, or (the catalog's Install menu) on others: each at the same time.
const deviceLabel = id => id === 'local' ? 'this computer' : deviceOf(id).name;
const listNames = names => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1);
async function installSource(source, label = source, targets = [pkgDevice]) {
  const elsewhere = targets.length > 1 || targets[0] !== pkgDevice, on = elsewhere ? ' on ' + listNames(targets.map(deviceLabel)) : '';
  await packageTask('Installing ' + label + on + '… (npm can take a minute)', async () => {
    const results = await Promise.allSettled(targets.map(id => pkgCallOn(id, 'installPackage', source)));
    if (targets.includes(pkgDevice)) await loadInstalled();
    const done = targets.filter((id, i) => results[i].status === 'fulfilled').map(deviceLabel);
    const failed = targets.map((id, i) => [deviceLabel(id), results[i].reason]).filter(([, reason]) => reason);
    if (!done.length && failed.length === 1) throw failed[0][1];
    packageStatus((done.length ? 'Installed ' + label + (elsewhere ? ' on ' + listNames(done) : '') + '. Chats you start next load it.' : '')
      + failed.map(([name, err]) => ' Not on ' + name + ': ' + cleanError(err)).join('').trim(), failed.length > 0);
  });
  if (elsewhere) loadOtherPackages();
}
function installFromCatalog(name, targets = [pkgDevice]) {
  const on = targets.length > 1 || targets[0] !== pkgDevice ? ' on ' + listNames(targets.map(deviceLabel)) : '';
  if (!confirm('Install ' + name + on + '? Packages run code on the device they are on, so install ones you trust.')) return Promise.resolve();
  return installSource('npm:' + name, name, targets);
}
// The catalog's Install: on the device the tab shows. With servers its ▾ opens a menu to install on another device,
// or on all of them at once.
function installButton(name, className, after = () => {}) {
  const main = button('Install', className, () => installFromCatalog(name).then(after));
  if (!pkgServers().length) return main;
  main.title = 'Install on ' + deviceLabel(pkgDevice);
  const more = button('', className + ' install-more', null);
  more.replaceChildren(window.lucide.createElement(window.lucide.icons.ChevronDown, { 'aria-hidden': 'true' }));
  more.title = 'Install on another device, or on all'; more.setAttribute('aria-label', more.title);
  more.setAttribute('aria-haspopup', 'menu'); more.setAttribute('aria-expanded', 'false');
  more.onclick = () => $('install-menu')?.anchor === more ? closeInstallMenu() : openInstallMenu(more, name, after);
  const wrap = document.createElement('span'); wrap.className = 'install-split';
  wrap.append(main, more);
  return wrap;
}
// A package the device shown has, missing on others: Install on… opens the same menu, for those.
function installElsewhereButton(name, className, after = () => {}) {
  const b = button('Install on…', className + ' install-more install-elsewhere', null);
  b.title = 'Install on ' + listNames(missingOn(name).map(deviceLabel));
  b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false');
  b.onclick = () => $('install-menu')?.anchor === b ? closeInstallMenu() : openInstallMenu(b, name, after);
  return b;
}
// how: the same for a connector (connectors.js), which knows by itself where it is and how to add it.
function openInstallMenu(anchor, name, after, how = { on: id => installedOn(id, name), add: targets => installFromCatalog(name, targets), verb: 'Install', done: 'Installed' }) {
  closeInstallMenu();
  const menu = document.createElement('div'); menu.id = 'install-menu'; menu.className = 'device-menu install-menu';
  menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', how.verb + ' ' + name + ' on'); menu.anchor = anchor;
  const option = (icon, text, targets, { status, disabled, title, current, has }) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'device-option' + (current ? ' current' : ''); b.setAttribute('role', 'menuitem');
    b.innerHTML = icon;
    const label = document.createElement('span'); label.className = 'device-option-name'; label.textContent = text; b.append(label);
    if (has) { const tag = document.createElement('span'); tag.className = 'device-option-note'; tag.textContent = how.done; b.append(tag); }
    else if (status) { const dot = document.createElement('span'); dot.className = 'device-dot'; dot.dataset.status = status; b.append(dot); }
    b.disabled = !!disabled; b.title = title;
    b.onclick = () => { closeInstallMenu(); how.add(targets).then(after); };
    return b;
  };
  const devices = pkgTargets(), missing = devices.filter(d => d.status === 'online' && !how.on(d.id)).map(d => d.id);
  const some = devices.some(d => how.on(d.id)); // then All devices is all the rest
  // The device the tab shows (where plain Install installs) is shaded, as the device menu shades the current one.
  menu.append(...devices.map(d => {
    const has = how.on(d.id);
    return option(deviceIcons[d.kind], d.name, [d.id], {
      status: d.status, disabled: has || d.status !== 'online', current: d.id === pkgDevice, has,
      title: has ? name + ' is ' + how.done.toLowerCase() + ' on ' + deviceLabel(d.id) : d.status !== 'online' ? d.problem || d.name + ' is ' + statusText[d.status].toLowerCase()
        : how.verb + ' on ' + deviceLabel(d.id) + (d.id === pkgDevice ? ' (the packages shown, as ' + how.verb + ' does)' : '') });
  }),
    Object.assign(document.createElement('hr'), { className: 'device-sep' }),
    option(deviceIcons.all, some ? 'All the rest' : 'All devices', missing, { disabled: missing.length < 2, title: how.verb + ' on ' + listNames(missing.map(deviceLabel)) }));
  (anchor.closest('dialog') ?? document.body).append(menu); // in the catalog window's top layer, when it is in one
  // Under the ▾, right-aligned with it, or above it when there is no room below.
  const at = anchor.getBoundingClientRect(), height = menu.offsetHeight, below = at.bottom + 6 + height <= innerHeight - 8;
  Object.assign(menu.style, { position: 'fixed', right: 'auto', left: Math.max(8, at.right - menu.offsetWidth) + 'px', top: (below ? at.bottom + 6 : Math.max(8, at.top - 6 - height)) + 'px' });
  const placed = menu.getBoundingClientRect(); // a containing block other than the window (a transformed dialog) shifts it
  menu.style.left = parseFloat(menu.style.left) * 2 - placed.left + 'px'; menu.style.top = parseFloat(menu.style.top) * 2 - placed.top + 'px';
  anchor.setAttribute('aria-expanded', 'true');
  menu.querySelector('.device-option:not(:disabled)')?.focus();
}
function closeInstallMenu() {
  const menu = $('install-menu');
  if (!menu) return;
  menu.anchor.setAttribute('aria-expanded', 'false');
  if (menu.contains(document.activeElement)) menu.anchor.focus();
  menu.remove();
}
// A click elsewhere, scrolling the list under it, or Esc (which would otherwise close the catalog window) closes it.
document.addEventListener('pointerdown', event => { if ($('install-menu') && !event.target.closest('#install-menu, .install-more')) closeInstallMenu(); }, true);
document.addEventListener('scroll', event => { if ($('install-menu') && !$('install-menu').contains(event.target)) closeInstallMenu(); }, true);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && $('install-menu')) { event.preventDefault(); event.stopPropagation(); closeInstallMenu(); }
}, true);
// "Updated 8 days ago", from npm's last publish date.
const relativeTime = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
function updatedAgo(date) {
  const ms = Date.parse(date);
  if (!ms) return '';
  const days = (ms - Date.now()) / 86_400_000;
  const [value, unit] = Math.abs(days) < 1 ? [Math.round(days * 24), 'hour'] : Math.abs(days) < 30 ? [Math.round(days), 'day']
    : Math.abs(days) < 365 ? [Math.round(days / 30), 'month'] : [Math.round(days / 365), 'year'];
  return 'Updated ' + relativeTime.format(value, unit);
}
const compactNumber = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const catalogIcons = {
  author: textureIconHTML('user'), downloads: textureIconHTML('download'), updated: textureIconHTML('clock'),
};
function catalogLine(icon, text) {
  const p = document.createElement('p'); p.className = 'catalog-line';
  p.innerHTML = catalogIcons[icon];
  p.append(text);
  return p;
}
function renderCatalog() {
  if (catalogKind === 'connectors') return renderConnectorCatalog();
  const onlyInstalled = $('catalog-installed-only').checked;
  const shown = catalog.filter(pkg => !onlyInstalled || isInstalled(pkg.name));
  const list = $('catalog-list'), scroll = list.scrollTop;
  const focused = document.activeElement?.closest('#catalog-list') && document.activeElement.closest('.catalog-card')?.querySelector('.catalog-name')?.textContent;
  const of = catalogTotal != null && catalogTotal > shown.length ? ' of ' + catalogTotal.toLocaleString() : '';
  $('catalog-count').textContent = catalogQuery === undefined || (catalogLoading && !catalog.length) ? (catalogQuery ? 'Searching…' : 'Loading packages…')
    : onlyInstalled ? plural(shown.length, 'installed package') + ' among the ' + catalog.length.toLocaleString() + ' loaded'
    : 'Showing ' + shown.length.toLocaleString() + of + ' ' + (shown.length === 1 && !of ? 'package' : 'packages') + (catalogQuery ? ' for “' + catalogQuery + '”' : '') + ' · most downloaded first';
  const cards = shown.map(pkg => {
    const li = document.createElement('li'); li.className = 'catalog-card';
    const open = () => openPackagePage({ name: pkg.name, catalog: pkg, inCatalog: true });
    // The whole card opens the package's page; its name is the button you reach by keyboard.
    li.onclick = event => { if (!event.target.closest('button')) open(); };
    const head = document.createElement('div'); head.className = 'catalog-card-head';
    const name = button(pkg.name, 'catalog-name', open);
    name.title = 'Open ' + pkg.name + '’s page';
    head.append(name);
    const installedHere = isInstalled(pkg.name);
    if (isStarter(pkg.name)) { const badge = document.createElement('span'); badge.className = 'catalog-badge recommended'; badge.textContent = 'Recommended'; head.append(badge); }
    if (installedHere) { const badge = document.createElement('span'); badge.className = 'catalog-badge'; badge.textContent = 'Installed'; head.append(badge); }
    li.append(head);
    if (pkg.author) li.append(catalogLine('author', 'By ' + pkg.author));
    li.append(catalogLine('downloads', compactNumber.format(pkg.downloads) + ' a week · v' + pkg.version));
    if (updatedAgo(pkg.date)) li.append(catalogLine('updated', updatedAgo(pkg.date)));
    const description = document.createElement('p'); description.className = 'catalog-description'; description.textContent = pkg.description;
    li.append(description);
    if (!installedHere || missingOn(pkg.name).length) {
      const foot = document.createElement('div'); foot.className = 'catalog-card-foot';
      foot.append(installedHere ? installElsewhereButton(pkg.name, 'pkg-button install') : installButton(pkg.name, 'pkg-button install'));
      li.append(foot);
    }
    return li;
  });
  if (!cards.length && catalogQuery !== undefined && !catalogLoading && !catalogFailed) {
    const p = document.createElement('li'); p.className = 'catalog-empty';
    p.textContent = onlyInstalled ? 'None of these packages are installed.' : catalogQuery ? 'No packages in the catalog match “' + catalogQuery + '”.' : 'The catalog is empty.';
    cards.push(p);
  }
  // The end of the list: loading more, a Try again after a failure, or nothing once all are shown. Showing installed
  // only filters what is loaded, without loading the rest of the catalog.
  if (!onlyInstalled && (catalogLoading || catalogFailed || catalogMore)) {
    const end = document.createElement('li'); end.className = 'catalog-more';
    if (catalogFailed) end.append(button('Try again', 'pkg-button', () => loadCatalogPage()));
    else end.textContent = catalogLoading ? (catalog.length ? 'Loading more…' : '') : '';
    cards.push(end);
  }
  list.replaceChildren(...cards);
  list.scrollTop = scroll;
  if (focused) [...list.querySelectorAll('.catalog-name')].find(b => b.textContent === focused)?.focus({ preventScroll: true });
  const end = list.querySelector('.catalog-more');
  catalogObserver.disconnect();
  if (end && !catalogLoading && !catalogFailed) catalogObserver.observe(end); // fires at once if the end is already near
}
// Searching as you type, a moment after you stop; Enter searches straight away.
let catalogTimer;
$('catalog-query').oninput = () => { clearTimeout(catalogTimer); catalogTimer = setTimeout(runCatalogSearch, 350); };
$('catalog-search').onsubmit = event => { event.preventDefault(); clearTimeout(catalogTimer); runCatalogSearch(); };
// Enter in the list's search looks the same words up in the catalog window.
$('installed-search').onsubmit = event => { event.preventDefault(); openCatalog($('installed-filter').value.trim(), pkgKind === 'connectors' ? 'connectors' : 'packages'); };
$('source-install').onsubmit = event => {
  event.preventDefault();
  const source = $('source').value.trim();
  if (!source) return $('source').focus();
  installSource(source).then(() => { if (!$('packages-status').classList.contains('error')) $('source').value = ''; });
};

// A package's page: its details, actions and README, in place of the list until you go back.
const webURL = url => {
  const text = (url ?? '').replace(/^git\+/, '').replace(/^git:\/\//, 'https://').replace(/^git@([^:]+):/, 'https://$1/').replace(/\.git$/, '');
  return /^https:\/\//.test(text) ? text : null;
};
// From the catalog the page opens inside its window, in place of the cards; otherwise in place of the list.
function showCatalogGrid() {
  if (pagePackage?.inCatalog) closePackagePage({ focus: false });
  $('catalog-browse').hidden = false;
}
// Shows the page's frame for a package, or a connector (connectors.js).
function showPage(target) {
  pagePackage = target;
  const page = $('package-page');
  if (target.inCatalog) { $('catalog-dialog').append(page); $('catalog-browse').hidden = true; }
  else { $('packages-home').after(page); $('packages-home').hidden = true; }
  page.hidden = false;
  page.scrollTop = 0; $('packages').scrollTop = 0;
  $('package-back').lastChild.textContent = target.inCatalog ? 'Catalog' : 'Packages';
  packageStatus('');
}
async function openPackagePage(target) {
  showPage(target);
  $('package-name').textContent = target.source ? packageLabel(target.source) : target.name;
  $('package-meta').textContent = '';
  $('package-description').textContent = target.catalog?.description ?? installed?.packages.find(p => p.source === target.source)?.description ?? '';
  renderPageActions(target, {});
  if (!target.inCatalog) loadOtherPackages(); // the catalog asked when it opened
  const readme = $('package-readme');
  readme.classList.add('empty'); readme.textContent = 'Loading the README…';
  $('package-back').focus();
  try {
    const info = await pkgCall('packageReadme', target.source ? { source: target.source } : { name: target.name });
    if (pagePackage !== target) return;
    const pkg = installed?.packages.find(p => p.source === target.source);
    $('package-meta').textContent = [
      target.source ? sourceKind(target.source) : 'npm', (info.version ?? target.catalog?.version) && 'v' + (info.version ?? target.catalog.version),
      info.license, target.catalog && target.catalog.downloads.toLocaleString() + ' downloads a week',
      pkg ? 'installed' : isInstalled(target.name) && 'installed', info.from === 'npm' && target.source && 'README from npm',
    ].filter(Boolean).join(' · ');
    if (info.description) $('package-description').textContent = info.description;
    target.info = info; // kept so a later update check can redraw the actions
    renderPageActions(target, info);
    if (info.readme?.trim()) { readme.classList.remove('empty'); richCode(readme, info.readme); }
    else readme.textContent = info.found === false ? 'This package is not in its folder yet. Pi installs it when a chat starts.' : 'This package has no README.';
  } catch (err) {
    if (pagePackage !== target) return;
    readme.textContent = 'Could not load the README. ' + (err.message ?? String(err)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  }
}
function renderPageActions(target, info) {
  if (target.connector) return renderConnectorActions(target.connector);
  const pkg = installed?.packages.find(p => p.source === target.source)
    ?? (target.name && installed?.packages.find(p => p.source === 'npm:' + target.name || p.source.startsWith('npm:' + target.name + '@')));
  const name = target.name ?? (target.source && npmName(target.source));
  const actions = [];
  target.info = info; // for loadOtherPackages to draw these again
  if (!pkg && name) actions.push(installButton(name, 'pkg-button primary', () => renderPageActions(target, info)));
  else if (name && missingOn(name).length) actions.push(installElsewhereButton(name, 'pkg-button', () => renderPageActions(target, info)));
  if (name) actions.push(button('npm', 'pkg-button', () => pi.openExternal('https://www.npmjs.com/package/' + name).catch(err => packageStatus(err.message, true))));
  const site = webURL(info.homepage) ?? webURL(info.repository) ?? (target.source && webURL(target.source));
  if (site) actions.push(button(/github\.com|gitlab\.com|codeberg\.org/.test(site) ? 'Repository' : 'Homepage', 'pkg-button', () => pi.openExternal(site).catch(err => packageStatus(err.message, true))));
  if (pkg?.installedPath && !pi.remote && pkgDevice === 'local') actions.push(button('Open folder', 'pkg-button', () => pi.showPackagePath(pkg.installedPath).catch(err => packageStatus(err.message, true))));
  if (updateFor(pkg)) actions.unshift(button('Update to v' + updateFor(pkg), 'pkg-button primary', () => updatePackage(pkg).then(() => renderPageActions(target, info))));
  if (pkg) actions.push(button('Remove', 'pkg-button danger', () => removePackage(pkg)));
  $('package-actions').replaceChildren(...actions);
  $('package-readme').dataset.base = (webURL(info.repository) && /github\.com/.test(webURL(info.repository)) ? webURL(info.repository) + '/blob/HEAD/' : '');
}
function closePackagePage({ focus = true } = {}) {
  if ($('package-page').hidden) return;
  const from = pagePackage;
  pagePackage = null;
  $('package-page').hidden = true;
  $('package-page-status').textContent = '';
  if (from?.inCatalog) {
    $('packages-home').after($('package-page'));
    $('catalog-browse').hidden = false;
    renderCatalog(); // an install on the page shows on its card
    if (focus && from.connector) focusConnector(from.connector);
    else if (focus) ([...document.querySelectorAll('#catalog-list .catalog-name')].find(b => b.textContent === from.name) ?? $('catalog-query')).focus();
    return;
  }
  $('packages-home').hidden = false;
  if (!focus) return;
  const key = from?.source ? 'open:' + from.source : null;
  // Back to the card you came from; failing that the search, but not on a touch screen, where that brings up the keyboard.
  ([...document.querySelectorAll('#installed-list [data-focus-key]')].find(el => el.dataset.focusKey === key) ?? (touchScreen.matches ? null : $('installed-filter')))?.focus();
}
$('package-back').onclick = () => closePackagePage();
// README links open outside Texture; a relative one is resolved against the package's GitHub repository.
$('package-readme').addEventListener('click', event => {
  const a = event.target.closest('a');
  if (!a) return;
  event.preventDefault();
  const href = a.getAttribute('href') ?? '';
  if (href.startsWith('#')) return document.getElementById(href.slice(1))?.scrollIntoView();
  let url = /^(?:https?:|mailto:)/i.test(href) ? href : null;
  if (!url && $('package-readme').dataset.base && !/^[a-z][a-z0-9+.-]*:/i.test(href)) url = new URL(href.replace(/^\.?\//, ''), $('package-readme').dataset.base).href;
  if (url) pi.openExternal(url).catch(err => packageStatus(err.message, true));
});

// Usage: what your Pi sessions cost, added up from the cost Pi saved with each reply (see main.cjs).
let usage, usageRange = '30d';
const dayMs = 86_400_000;
const startOfDay = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
async function loadUsage() {
  $('usage-status').textContent = usage ? '' : 'Adding up your sessions…';
  try {
    usage = await pi.usage();
    $('usage-status').textContent = '';
    renderUsage();
  }
  catch (err) { $('usage-status').textContent = (err.message ?? String(err)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''); }
}
for (const button of document.querySelectorAll('#usage-ranges button')) {
  button.onclick = () => { usageRange = button.dataset.range; renderUsage(); };
}
$('usage-refresh').onclick = loadUsage;
// The chart's colours: the three costliest models in the period, then the rest together.
const usageColors = ['#d97757', '#f0c9a8', '#5b8fc7'], usageOtherColor = '#7d7b74';
// Each name as its last part (a folder's own name, a model without its provider), with as many parts before it as
// it takes to tell apart names that end the same.
function uniqueNames(names) {
  const parts = new Map(names.map(n => [n, String(n).split('/').filter(Boolean)]));
  const out = new Map();
  for (const name of names) {
    const mine = parts.get(name);
    let take = 1;
    const ending = (p, n) => p.slice(-n).join('/');
    while (take < mine.length && names.some(other => other !== name && ending(parts.get(other), take) === ending(mine, take))) take++;
    out.set(name, ending(mine, take) || String(name));
  }
  return out;
}
function usageShare(cost, total) {
  const box = document.createElement('div'); box.className = 'usage-share';
  const track = document.createElement('div'); track.className = 'usage-share-track';
  const fill = document.createElement('div'); fill.style.width = (total ? cost / total * 100 : 0) + '%';
  const pct = document.createElement('span'); pct.textContent = total ? Math.round(cost / total * 100) + '%' : '–';
  track.append(fill); box.append(track, pct);
  return box;
}
// A table: head is [label, width, class] per column; each row is its cells (text or nodes), the first naming the row.
function usageTable(title, head, rows) {
  const section = document.createElement('section'); section.className = 'usage-section';
  const h2 = document.createElement('h2'); h2.textContent = title;
  if (!rows.length) {
    const p = document.createElement('p'); p.className = 'package-empty'; p.textContent = 'Nothing in this period.';
    section.append(h2, p);
    return section;
  }
  const table = document.createElement('table'); table.className = 'usage-table' + (rows.some(row => 'open' in row) ? ' usage-chats' : '');
  const headRow = table.createTHead().insertRow();
  for (const [label, width, cls] of head) {
    const th = document.createElement('th'); th.scope = 'col'; th.style.width = width;
    if (cls) th.className = cls;
    if (label) th.textContent = label; else { const hidden = document.createElement('span'); hidden.className = 'visually-hidden'; hidden.textContent = 'Open'; th.append(hidden); }
    headRow.append(th);
  }
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    if (row.muted) tr.className = 'muted';
    // A chat's whole row opens it (on a phone, where the → column is left out for room, it's the only way).
    if (row.open) { tr.classList.add('openable'); tr.onclick = event => { if (!event.target.closest('button')) row.open(); }; }
    row.cells.forEach((cell, i) => {
      const td = document.createElement(i ? 'td' : 'th');
      if (!i) td.scope = 'row';
      if (head[i][2]) td.className = head[i][2];
      if (cell instanceof Node) td.append(cell); else td.textContent = cell;
      if (!i && row.title) td.title = row.title;
      tr.append(td);
    });
  }
  const wrap = document.createElement('div'); wrap.className = 'usage-table-wrap';
  wrap.append(table);
  section.append(h2, wrap);
  return section;
}
// The bubble under a warning mark by the total (see renderUsage), pointing at the mark, kept inside the card.
function showUsageHint(button, text) {
  const hint = $('usage-hint'), card = hint.parentElement;
  hideUsageHint();
  hint.textContent = text;
  hint.dataset.for = button.id;
  hint.hidden = false;
  button.setAttribute('aria-expanded', 'true');
  const box = card.getBoundingClientRect(), mark = button.getBoundingClientRect();
  const center = mark.left + mark.width / 2 - box.left, width = hint.offsetWidth;
  const left = Math.max(8, Math.min(box.width - width - 8, center - width / 2));
  hint.style.left = left + 'px';
  hint.style.top = (mark.bottom - box.top + 8) + 'px';
  hint.style.setProperty('--arrow', (center - left) + 'px');
}
function hideUsageHint() {
  const hint = $('usage-hint');
  if (hint.dataset.for) $(hint.dataset.for)?.setAttribute('aria-expanded', 'false');
  hint.hidden = true;
  delete hint.dataset.for;
  delete hint.dataset.peek;
}
addEventListener('pointerdown', event => {
  if (!$('usage-hint').hidden && !event.target.closest('.usage-warning, #usage-hint')) hideUsageHint();
}, true);
addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('usage-hint').hidden) { event.preventDefault(); event.stopImmediatePropagation(); hideUsageHint(); }
}, true);
function renderUsage() {
  if (!usage) return;
  for (const button of document.querySelectorAll('#usage-ranges button')) button.setAttribute('aria-pressed', String(button.dataset.range === usageRange));
  const now = Date.now(), today = startOfDay(now);
  const first = usage.replies.reduce((min, r) => Math.min(min, r[0] || min), now);
  const from = { today, '7d': today - 6 * dayMs, '30d': today - 29 * dayMs, all: startOfDay(first) }[usageRange];
  const replies = usage.replies.filter(r => r[0] >= from);
  const cost = replies.reduce((total, r) => total + (r[1] ?? 0), 0);
  // The total, and how it compares with as long a stretch just before (today: yesterday up to this time).
  $('usage-total').textContent = money(cost);
  const span = usageRange === 'today' ? now - today : usageRange === 'all' ? 0 : now - from;
  const before = span ? usage.replies.reduce((total, r) => r[0] >= from - (usageRange === 'today' ? dayMs : span) && r[0] < (usageRange === 'today' ? now - dayMs : from) ? total + (r[1] ?? 0) : total, 0) : 0;
  const change = before ? Math.round((cost - before) / before * 100) : null;
  $('usage-delta').textContent = change == null ? '' : (change >= 0 ? '+' : '−') + Math.abs(change) + '%';
  $('usage-delta').title = change == null ? '' : 'Compared with ' + (usageRange === 'today' ? 'yesterday by this time' : 'the ' + (usageRange === '7d' ? '7' : '30') + ' days before');
  const unknown = replies.filter(r => r[1] == null).length;
  // Warnings by the total, for what it leaves out: replies with no known cost (the orange mark), and devices that could
  // not be asked, being offline or too slow (the red one). Each one's text shows in a bubble under it: while the
  // pointer is on it (or it has keyboard focus), and kept there by a click or tap; another click or tap, or one anywhere
  // else, puts it away.
  const missing = usage.unreachable ?? [];
  hideUsageHint(); // one shown for another period
  const warn = (button, text) => {
    button.hidden = !text;
    button.removeAttribute('title'); // the bubble instead of the browser's tooltip
    button.setAttribute('aria-label', text || '');
    button.setAttribute('aria-expanded', 'false');
    const hint = $('usage-hint'), mine = () => hint.dataset.for === button.id;
    const peek = () => { if (!mine()) { showUsageHint(button, text); hint.dataset.peek = '1'; } };
    const unpeek = () => { if (mine() && hint.dataset.peek) hideUsageHint(); };
    button.onmouseenter = () => { if (!touchScreen.matches) peek(); };
    button.onmouseleave = unpeek;
    button.onfocus = () => { if (button.matches(':focus-visible')) peek(); };
    button.onblur = unpeek;
    // A click keeps a peeked bubble up (it no longer goes with the pointer); a click on a kept one puts it away.
    button.onclick = () => { if (mine() && !hint.dataset.peek) hideUsageHint(); else { if (!mine()) showUsageHint(button, text); delete hint.dataset.peek; } };
  };
  warn($('usage-unpriced'), unknown && fmt(unknown) + (unknown === 1 ? ' reply has' : ' replies have') + ' no known cost (the provider did not report one) and count' + (unknown === 1 ? 's' : '') + ' as $0.');
  warn($('usage-unreachable'), missing.length && 'Couldn’t reach ' + missing.join(', ') + ', so ' + (missing.length === 1 ? 'its' : 'their') + ' chats aren’t counted.');
  // Models by cost; Pi records some as provider/provider/model, so each shows once by its own name.
  const modelKey = i => usage.models[i].replace(/^([^/]+)\/\1\//, '$1/');
  const group = key => {
    const totals = new Map();
    for (const r of replies) { const k = key(r); const t = totals.get(k) ?? { cost: 0, replies: 0, last: 0 }; t.cost += r[1] ?? 0; t.replies++; t.last = Math.max(t.last, r[0]); totals.set(k, t); }
    return [...totals].sort((a, b) => b[1].cost - a[1].cost || b[1].replies - a[1].replies);
  };
  const models = group(r => modelKey(r[6]));
  const modelNames = uniqueNames(models.map(([m]) => m));
  const charted = models.slice(0, models.length > 4 ? 3 : 4).map(([m]) => m);
  const series = [...charted.map((m, i) => ({ name: modelNames.get(m), color: usageColors[i] ?? usageOtherColor, key: m }))];
  if (models.length > charted.length) series.push({ name: 'other', color: usageOtherColor });
  const seriesOf = r => { const i = charted.indexOf(modelKey(r[6])); return i < 0 ? series.length - 1 : i; };
  $('usage-legend').replaceChildren(...series.filter((s, i) => replies.some(r => (r[1] ?? 0) > 0 && seriesOf(r) === i)).map(s => {
    const item = document.createElement('span');
    const key = document.createElement('i'); key.style.background = s.color;
    item.append(key, s.name);
    return item;
  }));
  // Cost over time: hours for today, days otherwise (weeks past 120 days), one bar each, split by model.
  const step = usageRange === 'today' ? 3_600_000 : (now - from) / dayMs > 120 ? 7 * dayMs : dayMs;
  const count = Math.max(1, Math.ceil((usageRange === 'today' ? today + dayMs - from : now - from + 1) / step));
  const buckets = Array.from({ length: count }, (_, i) => ({ start: from + i * step, cost: 0, replies: 0, parts: series.map(() => 0) }));
  for (const r of replies) {
    const b = buckets[Math.min(count - 1, Math.floor((r[0] - from) / step))];
    b.cost += r[1] ?? 0; b.replies++; b.parts[seriesOf(r)] += r[1] ?? 0;
  }
  const max = Math.max(...buckets.map(b => b.cost), 0);
  // A round top for the scale: 1, 2 or 5 times a power of ten, at or above the highest bar.
  const magnitude = max ? 10 ** Math.floor(Math.log10(max)) : 1;
  const top = max ? [1, 2, 5, 10].map(m => m * magnitude).find(v => v >= max) : 1;
  const scaleMoney = v => '$' + (v >= 1 || !v ? +v.toFixed(2) : +v.toPrecision(2));
  $('usage-scale').replaceChildren(...[top, top / 2, 0].map(v => { const s = document.createElement('span'); s.textContent = scaleMoney(v); return s; }));
  const when = b => step === 3_600_000 ? new Date(b.start).toLocaleTimeString([], { hour: 'numeric' })
    : (step > dayMs ? 'Week of ' : '') + new Date(b.start).toLocaleDateString([], { month: 'short', day: 'numeric' });
  const tick = b => step === 3_600_000 ? when(b) : count <= 7 ? new Date(b.start).toLocaleDateString([], { weekday: 'short' })
    : new Date(b.start).toLocaleDateString([], step > dayMs ? { month: 'short', year: 'numeric' } : { month: 'short', day: 'numeric' });
  const tickEvery = step === 3_600_000 ? 6 : count <= 7 ? 1 : Math.ceil(count / 5);
  const chart = $('usage-chart');
  chart.replaceChildren(...buckets.map(b => {
    const bar = document.createElement('button'); bar.type = 'button'; bar.className = 'usage-bar';
    bar.dataset.label = when(b) + ' · ' + money(b.cost) + ' · ' + fmt(b.replies) + (b.replies === 1 ? ' reply' : ' replies');
    bar.setAttribute('aria-label', bar.dataset.label);
    const stack = document.createElement('span'); stack.className = 'usage-stack';
    stack.style.height = (b.cost / top * 100) + '%';
    b.parts.forEach((part, i) => {
      if (!part) return;
      const piece = document.createElement('span'); piece.style.background = series[i].color; piece.style.flexGrow = String(part);
      stack.append(piece);
    });
    bar.append(stack);
    bar.onmouseenter = () => { if (!touchScreen.matches) pickBar(bar); };
    bar.onfocus = () => { if (!touching) pickBar(bar); }; // a touch picks its bar itself, below
    bar.onclick = () => { if (!touchScreen.matches) pickBar(bar); };
    return bar;
  }));
  function pickBar(bar) {
    chart.querySelector('.picked')?.classList.remove('picked');
    bar?.classList.add('picked');
    chart.classList.toggle('picking', !!bar);
    // The picked bar's card: its total and what each model cost, beside the bar on the side with more room.
    const card = $('usage-readout');
    card.hidden = !bar;
    if (!bar) return card.replaceChildren();
    const b = buckets[[...chart.children].indexOf(bar)];
    const head = document.createElement('div'); head.className = 'usage-day-head';
    const date = document.createElement('span'); date.textContent = when(b);
    const total = document.createElement('strong'); total.textContent = money(b.cost);
    head.append(date, total);
    const rows = b.parts.map((part, i) => [part, i]).filter(([part]) => part > 0).sort((x, y) => y[0] - x[0]).map(([part, i]) => {
      const row = document.createElement('div'); row.className = 'usage-day-row';
      const key = document.createElement('i'); key.className = 'usage-key'; key.style.background = series[i].color;
      const name = document.createElement('span'); name.textContent = series[i].name;
      const value = document.createElement('span'); value.textContent = money(part);
      row.append(key, name, value);
      return row;
    });
    const count = document.createElement('div'); count.className = 'usage-day-count';
    count.textContent = fmt(b.replies) + (b.replies === 1 ? ' reply' : ' replies');
    card.replaceChildren(head, ...rows, count);
    const width = card.offsetWidth, room = card.parentElement.clientWidth, gap = 8;
    const right = bar.offsetLeft + bar.offsetWidth + gap;
    const left = right + width <= room || bar.offsetLeft < room / 2 ? right : bar.offsetLeft - width - gap;
    card.style.left = Math.max(0, Math.min(room - width, left)) + 'px';
  }
  chart.onmouseleave = () => { if (!touchScreen.matches) pickBar(null); };
  // Touch: a finger anywhere on the chart (or its dates) picks the bar beneath it, and sliding it sideways moves from
  // bar to bar; the card stays up after the finger lifts. Tapping the same bar again, or anywhere off the chart, puts
  // it away. Sliding up or down still scrolls the page (touch-action: pan-y), which calls the drag off.
  const wrap = chart.parentElement;
  const barAt = x => {
    const bars = [...chart.children];
    if (!bars.length) return null;
    const box = chart.getBoundingClientRect();
    const i = Math.floor((x - box.left) / box.width * bars.length);
    return bars[Math.max(0, Math.min(bars.length - 1, i))];
  };
  let touchStart = null;
  wrap.onpointerdown = event => {
    if (event.pointerType !== 'touch') return;
    const bar = barAt(event.clientX);
    touchStart = { x: event.clientX, wasPicked: bar?.classList.contains('picked'), moved: false };
    pickBar(bar);
  };
  wrap.onpointermove = event => {
    if (event.pointerType !== 'touch' || !touchStart) return;
    if (Math.abs(event.clientX - touchStart.x) > 6) touchStart.moved = true;
    const bar = barAt(event.clientX);
    if (bar && !bar.classList.contains('picked')) pickBar(bar);
  };
  wrap.onpointerup = event => {
    if (event.pointerType !== 'touch' || !touchStart) return;
    if (!touchStart.moved && touchStart.wasPicked) pickBar(null); // a second tap on the same bar
    touchStart = null;
  };
  wrap.onpointercancel = () => { touchStart = null; }; // the page took over to scroll; the card stays
  usageUnpick = () => { if (chart.querySelector('.picked')) pickBar(null); };
  chart.onfocusout = event => { if (!chart.contains(event.relatedTarget)) pickBar(null); };
  pickBar(null);
  $('usage-axis').replaceChildren(...buckets.map((b, i) => { const s = document.createElement('span'); s.textContent = i % tickEvery ? '' : tick(b); return s; }));
  // By model, by folder, and the chats that cost most (a chat's subagent runs count toward it).
  const share = c => usageShare(c, cost);
  const withOthers = (rows, limit, othersLabel) => {
    if (rows.length <= limit + 1) return rows.map(([k, t]) => ({ k, t }));
    const rest = rows.slice(limit).reduce((sum, [, t]) => sum + t.cost, 0);
    return [...rows.slice(0, limit).map(([k, t]) => ({ k, t })), { others: othersLabel(rows.length - limit), t: { cost: rest } }];
  };
  const keyFor = name => {
    const i = series.findIndex(s => s.key === name);
    const key = document.createElement('i'); key.className = 'usage-key'; key.style.background = i < 0 ? usageOtherColor : series[i].color;
    return key;
  };
  const modelRows = withOthers(models, 4, n => n + ' others').map(({ k, t, others }) => {
    const name = document.createElement('span'); name.className = 'usage-name';
    name.append(keyFor(k), others ?? modelNames.get(k));
    return { cells: [name, share(t.cost), money(t.cost)], muted: !!others, title: others ? '' : k };
  });
  const home = /^\/(?:home|Users)\/[^/]+/;
  const tilde = cwd => cwd ? cwd.replace(home, '~') : 'Unknown folder';
  const folders = group(r => usage.sessions[r[7]].cwd ?? '');
  // A subagent run counts toward its chat (on the same device), and a chat moved between devices is one chat: its
  // copies share a name. It opens from its copy here, if there is one.
  const devicesList = usage.devices ?? [{ name: '', here: true }];
  const deviceOf = i => devicesList[usage.sessions[i]?.device ?? 0] ?? devicesList[0];
  const owner = i => { const s = usage.sessions[i]; return s.parent ? usage.sessions.findIndex(p => p.path === s.parent && p.device === s.device) : i; };
  const chatOf = i => { const o = owner(i); return o < 0 ? 'session ' + i : usage.sessions[o].chat ?? 'session ' + o; };
  const copies = new Map();
  usage.sessions.forEach((s, i) => { if (!s.parent) { const k = s.chat ?? 'session ' + i; copies.set(k, [...copies.get(k) ?? [], i]); } });
  const shownCopy = key => (copies.get(key) ?? []).reduce((best, i) => best < 0 || (deviceOf(i).here && !deviceOf(best).here) || (deviceOf(i).here === deviceOf(best).here && (usage.sessions[i].started ?? 0) > (usage.sessions[best].started ?? 0)) ? i : best, -1);
  const chatsRaw = group(r => chatOf(r[7])).slice(0, 10).map(([key, t]) => [key, t, shownCopy(key)]);
  const folderNames = uniqueNames([...new Set([...folders.map(([cwd]) => tilde(cwd)), ...chatsRaw.map(([, , i]) => tilde(usage.sessions[i]?.cwd))])]);
  const folderRows = withOthers(folders, 4, n => n + ' others').map(({ k, t, others }) => (
    { cells: [others ?? folderNames.get(tilde(k)), share(t.cost), money(t.cost)], muted: !!others, title: others ? '' : tilde(k) }));
  const day = t => startOfDay(t) === today ? 'today' : new Date(t).toLocaleDateString([], new Date(t).getFullYear() === new Date(now).getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
  const several = devicesList.length > 1;
  const chatRows = chatsRaw.map(([key, t, i]) => {
    const s = usage.sessions[i] ?? {}, device = deviceOf(i);
    const runs = new Set(replies.filter(r => usage.sessions[r[7]].parent && chatOf(r[7]) === key).map(r => r[7])).size;
    const name = document.createElement('div'); name.className = 'usage-chat';
    const label = document.createElement('span'); label.textContent = s.label ?? 'Unknown';
    const where = document.createElement('span'); where.className = 'usage-chat-where'; where.title = tilde(s.cwd);
    where.textContent = [several && device.name, folderNames.get(tilde(s.cwd)), day(t.last), runs && 'with ' + runs + ' subagent run' + (runs === 1 ? '' : 's')].filter(Boolean).join(' · ');
    name.append(label, where);
    const open = document.createElement('button'); open.type = 'button'; open.className = 'usage-open';
    open.innerHTML = textureIconHTML('arrow-right'); // drawn, so it sits in the middle
    open.setAttribute('aria-label', 'Open ' + (s.label ?? 'this chat'));
    open.disabled = !s.path || i < 0 || !device.here;
    open.title = open.disabled && device.name && !device.here ? 'This chat is on ' + device.name : 'Open this chat';
    open.onclick = () => openUsageChat(s.path);
    return { cells: [name, money(t.cost), open], open: open.disabled ? null : () => openUsageChat(s.path) };
  });
  const columns = (what) => [[what, '46%'], ['Share', '32%'], ['Cost', '22%', 'num']];
  const pair = document.createElement('div'); pair.className = 'usage-pair';
  pair.append(usageTable('By model', columns('Model'), modelRows), usageTable('By folder', columns('Folder'), folderRows));
  // Each device's share, once there is more than one; what another computer sent is as of when it sent it.
  if (several) {
    const deviceRows = group(r => usage.sessions[r[7]].device ?? 0).map(([d, t]) => {
      const device = devicesList[d], name = document.createElement('div'); name.className = 'usage-chat';
      const label = document.createElement('span'); label.textContent = device.name + (device.here ? ' (this device)' : '');
      name.append(label);
      if (device.at) { const when = document.createElement('span'); when.className = 'usage-chat-where'; when.textContent = 'as of ' + ago(device.at); name.append(when); }
      return { cells: [name, share(t.cost), money(t.cost)] };
    });
    pair.append(usageTable('By device', columns('Device'), deviceRows));
  }
  $('usage-tables').replaceChildren(pair, usageTable('Chats that cost most', [['Chat', '76%'], ['Cost', '16%', 'num'], ['', '8%', 'num']], chatRows));
}
// Opens a chat from the Usage tab, switching folders first if it belongs to another one.
// It goes the way the sidebar's chats do (openInItsFolder), so a folder switch keeps the chat it opens rather than
// starting a new one there.
async function openUsageChat(path) {
  if (!pi.remote && [...chats.values()].some(keepsPi)) return $('usage-status').textContent = 'Wait for running chats to finish before opening a chat from another folder.';
  await openInItsFolder(path, 'local');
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
// On a phone the search field sits at the bottom of the drawer, within thumb reach.
function placeSearch() {
  const box = document.querySelector('.chat-search');
  if (narrow.matches) $('sidebar').append(box); else document.querySelector('.side-top').prepend(box);
}
placeSearch();
narrow.addEventListener('change', placeSearch);
function setSideCollapsed(collapsed) {
  document.body.classList.toggle('side-collapsed', collapsed);
  $('expand').hidden = !collapsed && !narrow.matches;
  localStorage.setItem('sideCollapsed', collapsed ? '1' : '');
}
setSideWidth(Number(localStorage.getItem('sideWidth')) || sideDefault, false);
setSideCollapsed(!!localStorage.getItem('sideCollapsed'));
$('side-resize').setAttribute('aria-valuemin', String(sideMin));
$('side-resize').setAttribute('aria-valuemax', String(sideMax));
// The drawer covers whatever you were typing in (the message box, a search, a form), so opening it always puts the
// keyboard away: letting go of the focused text field is what hides Android's keyboard.
const typing = 'input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="range"], [type="color"], [type="file"]), textarea, select, [contenteditable]:not([contenteditable="false"])';
function closeKeyboard() {
  const field = document.activeElement;
  if (field?.matches?.(typing) && !$('sidebar').contains(field)) field.blur();
}
// On a phone the sidebar is a drawer over the chat instead: the same buttons open and close it.
const setDrawer = open => {
  document.body.classList.toggle('side-open', open);
  if (open) closeKeyboard();
};
// Android's Back button (MainActivity asks here first): closes what's on top (the image viewer or another dialog, an
// open file, the device menu, the sidebar drawer), or leaves Packages / Usage for the chat. False: nothing to close, so the app goes
// to the background as usual.
// Escape leaves Packages and Usage, unless something on top of them (a dialog, a menu) takes it first.
addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.defaultPrevented || !view || document.querySelector('dialog[open]')) return;
  event.preventDefault();
  showView(null);
  if (!narrow.matches) $('prompt').focus();
});
// Escape drops what the message is replying to, or leaves the edit or branch you're at (branches.js), once nothing else open (the command menu, a picker, the image
// viewer, a dialog) has taken it.
addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.defaultPrevented || view || document.querySelector('dialog[open]')
    || !$('picker').hidden) return;
  if (replies.length) { event.preventDefault(); $('reply-drop').click(); } else if (leaveBranch()) event.preventDefault();
});
// Search in the open chat: Ctrl/Cmd+F or the button at the top right. Matches are marked with the browser's highlight
// API (the chat itself isn't changed), the current one stronger; Enter and Shift+Enter (or the arrows) move between
// them, scrolling each into view and opening a folded work block it is in. Escape, × or Back closes it. It searches
// what the chat shows, so a reply still streaming in is found as far as it has come; typing searches again.
const find = { ranges: [], index: -1, timer: null };
const findSupported = 'highlights' in CSS;
function openFind() {
  if (!active || view) return;
  document.body.classList.add('finding');
  $('find-bar').hidden = false;
  $('find-input').focus();
  $('find-input').select();
  if ($('find-input').value) runFind(false);
}
function closeFind(refocus = true) {
  if ($('find-bar').hidden) return false;
  $('find-bar').hidden = true;
  document.body.classList.remove('finding');
  clearTimeout(find.timer);
  find.ranges = []; find.index = -1;
  if (findSupported) { CSS.highlights.delete('find'); CSS.highlights.delete('find-current'); }
  if (refocus) focusPrompt();
  return true;
}
// Every match in the chat in front, as ranges. A match may run across formatting (a bold word, a link), as the text
// of each message is searched as one.
function findRanges(query) {
  const ranges = [];
  if (!query || !active) return ranges;
  const needle = query.toLowerCase();
  const skip = 'button, .message-actions, .message-label, .katex-mathml, svg, style, script, iframe, textarea';
  for (const block of active.other ? shownBlocks(active) : active.el.children) {
    const nodes = [], walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
      acceptNode: node => node.parentElement.closest(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    let text = '';
    for (let node; (node = walker.nextNode());) { nodes.push({ node, at: text.length }); text += node.data; }
    const lower = text.toLowerCase();
    // The node a position falls in, and where in it.
    const locate = (pos, end) => {
      let lo = 0, hi = nodes.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (nodes[mid].at < pos || (!end && nodes[mid].at === pos)) lo = mid; else hi = mid - 1; }
      return [nodes[lo].node, pos - nodes[lo].at];
    };
    for (let i = lower.indexOf(needle); i !== -1; i = lower.indexOf(needle, i + needle.length)) {
      const range = new Range();
      range.setStart(...locate(i, false));
      range.setEnd(...locate(i + needle.length, true));
      ranges.push(range);
    }
  }
  return ranges;
}
function runFind(keepPlace = true) {
  const query = $('find-input').value.trim();
  const before = find.ranges[find.index];
  find.ranges = findRanges(query);
  // Start at the first match from where you are reading, not the top of the chat.
  const top = scroll.getBoundingClientRect().top;
  find.index = !find.ranges.length ? -1 : keepPlace && before ? Math.max(0, find.ranges.findIndex(r => r.compareBoundaryPoints(Range.START_TO_START, before) >= 0))
    : Math.max(0, find.ranges.findIndex(r => r.getBoundingClientRect().bottom > top));
  showFind(true);
}
function showFind(move) {
  const count = find.ranges.length, query = $('find-input').value.trim();
  $('find-count').textContent = !query ? '' : count ? (find.index + 1) + ' of ' + count : 'No matches';
  $('find-prev').disabled = $('find-next').disabled = count < 2;
  if (!findSupported) return;
  CSS.highlights.set('find', new Highlight(...find.ranges));
  const current = find.ranges[find.index];
  if (current) CSS.highlights.set('find-current', new Highlight(current)); else CSS.highlights.delete('find-current');
  if (!move || !current) return;
  for (let el = current.startContainer.parentElement; el && el !== active.el; el = el.parentElement) if (el.matches('details:not([open])')) el.open = true;
  const box = current.getBoundingClientRect(), area = scroll.getBoundingClientRect();
  if (box.top < area.top + 40 || box.bottom > area.bottom - 40) scroll.scrollTop += box.top - area.top - scroll.clientHeight / 3;
  current.startContainer.parentElement.scrollIntoView({ block: 'nearest', inline: 'nearest' }); // a wide code block or table
}
function stepFind(by) {
  if (!find.ranges.length) return;
  find.index = (find.index + by + find.ranges.length) % find.ranges.length;
  showFind(true);
}
$('find-toggle').onclick = openFind;
$('find-close').onclick = () => closeFind();
$('find-next').onclick = () => stepFind(1);
$('find-prev').onclick = () => stepFind(-1);
// The arrows leave focus (and a phone's keyboard) in the field.
for (const id of ['find-next', 'find-prev']) $(id).addEventListener('mousedown', event => event.preventDefault());
// Clicking or tabbing anywhere else ends the search (but not dragging a scrollbar to look through the matches, nor
// the window losing focus).
addEventListener('pointerdown', event => {
  if ($('find-bar').hidden || $('find-bar').contains(event.target)) return;
  const el = event.target;
  if (el instanceof Element && el.clientWidth && (event.offsetX > el.clientWidth || event.offsetY > el.clientHeight)) return;
  closeFind(false);
}, true);
$('find-bar').addEventListener('focusout', event => { if (event.relatedTarget && !$('find-bar').contains(event.relatedTarget)) closeFind(false); });
$('find-input').addEventListener('input', () => { clearTimeout(find.timer); find.timer = setTimeout(() => { find.timer = null; runFind(false); }, 150); });
$('find-input').addEventListener('keydown', event => {
  if (event.key === 'Enter') {
    event.preventDefault();
    if (find.timer) { clearTimeout(find.timer); find.timer = null; runFind(false); } // typed just now: search first
    else stepFind(event.shiftKey ? -1 : 1);
  } else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeFind(); }
});
addEventListener('keydown', event => {
  if (shortcutIs(event, 'find') && active && !view && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    openFind();
  }
});

window.textureBack = () => {
  const open = [...document.querySelectorAll('dialog[open]')].pop();
  if (open?.matches('.setup')) return textureWelcome.back(); // the welcome (welcome.js)
  if (open) { open.requestClose ? open.requestClose() : open.close(); return true; }
  if (fileViewer.close() || branchPane?.close()) return true;
  if (closeFind(false)) return true;
  if (!$('device-menu').hidden) { closeDeviceMenu(); return true; }
  if (document.body.classList.contains('side-open')) { setDrawer(false); return true; }
  if (view) { showView(null); return true; }
  return leaveBranch(); // an edit, or another branch (branches.js)
};
function fitSidebar() {
  if (narrow.matches) $('expand').hidden = false; else { setDrawer(false); $('expand').hidden = !document.body.classList.contains('side-collapsed'); }
}
narrow.addEventListener('change', fitSidebar);
fitSidebar();
$('collapse').onclick = () => { if (narrow.matches) return setDrawer(false); setSideCollapsed(true); $('expand').focus(); };
$('expand').onclick = () => { if (narrow.matches) return setDrawer(true); setSideCollapsed(false); $('collapse').focus(); };
$('side-backdrop').onclick = () => setDrawer(false);
// Swiping: a sideways swipe to the right over the chat pulls the drawer out, following your finger, and one to the left
// pushes it back. Let go a fifth of the way, or with a light flick, and it opens (or closes); otherwise it springs
// back. Over something scrolled sideways (a wide table, code, math), a swipe right scrolls it back first, and opens
// the drawer once it is at its start. Swipes in the message box, menus and dialogs are left alone. HTML previews
// pass their touches up (see swipeScript), so a swipe over one works too.
// A swipe up at the bottom of the chat brings up the keyboard, as pulling the message box into view.
{
  const side = $('sidebar');
  let drag = null;
  const ignore = target => target.closest('textarea, input, select, .picker, .device-menu, .cmd-picker, #command-menu, dialog, .usage-chart-wrap');
  // Whether the touch is on something that can still scroll left (so a swipe right should scroll it, not the drawer).
  const scrolledSideways = target => { for (let el = target; el && el !== document.body; el = el.parentElement) if (el.scrollLeft > 0) return true; return false; };
  // Whether the touch is on something inside the chat that scrolls up and down itself (a long code block, a tool's
  // output): a swipe up there scrolls it, and must not bring up the keyboard.
  const scrollsItself = target => {
    for (let el = target; el && el !== scroll; el = el.parentElement)
      if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return true;
    return false;
  };
  // target: the element touched (an embed's frame for its touches). scrolled: whether that can still scroll left.
  const start = (x, y, t, target, scrolled) => {
    drag = null;
    if (!narrow.matches || ignore(target) || document.querySelector('dialog[open]')) return;
    drag = { x, y, open: document.body.classList.contains('side-open'), moving: false, width: side.offsetWidth, offset: 0, lastX: x, lastT: t, speed: 0, scrolled,
      // Up only counts at the bottom of the chat, or on the welcome alone (a new chat, or the app still starting, when
      // nothing has scrolled it down yet); anywhere else a swipe up scrolls the chat. It works whether or not the
      // message box already has focus, as long as the keyboard isn't up.
      up: !document.body.classList.contains('side-open') && !!target.closest('#scroll') && !scrollsItself(target)
        && (!$('welcome').hidden || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 4) && !prompt.disabled
        && !document.body.classList.contains('keyboard-up') };
  };
  // Returns true when the drawer took the move, so the page should not scroll.
  const move = (x, y, t) => {
    if (!drag) return false;
    const dx = x - drag.x, dy = y - drag.y;
    // The keyboard comes up when the finger lifts: Android shows it only for a focus made then. A light tap of the
    // vibration motor says the swipe has gone far enough; moving back down before lifting the finger calls it off.
    if (drag.vertical) {
      const keyboard = dy < -50 && Math.abs(dy) > Math.abs(dx) * 1.5;
      if (keyboard && !drag.keyboard) buzz();
      drag.keyboard = keyboard;
      return false;
    }
    if (!drag.moving) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return false;
      // More sideways than up or down, towards the other state, and not scrolling something back: the drawer
      // follows. Anything else is a scroll.
      if (Math.abs(dx) < Math.abs(dy) * 0.9 || (dx > 0) === drag.open || (dx > 0 && drag.scrolled)) {
        if (drag.up && dy < 0 && Math.abs(dy) > Math.abs(dx)) drag.vertical = true; else drag = null;
        return false;
      }
      drag.moving = true;
      side.style.transition = 'none'; side.style.visibility = 'visible';
      if (!drag.open) closeKeyboard(); // the drawer starts to cover the page as soon as it follows the finger
    }
    drag.offset = Math.min(0, drag.open ? dx : dx - drag.width);
    side.style.transform = 'translateX(' + drag.offset + 'px)';
    const dt = t - drag.lastT;
    if (dt > 0) drag.speed = (x - drag.lastX) / dt; // px per ms, + is towards open
    drag.lastX = x; drag.lastT = t;
    return true;
  };
  const release = lifted => {
    // Android brings the keyboard up only for a new focus, so a box that had focus without it lets go first. In the
    // Android app, right after launch that still shows only a cursor (the WebView hasn't had Android's input focus
    // yet), so the app is asked for the keyboard too (KeyboardPlugin.java).
    if (drag?.keyboard && lifted) {
      if (document.activeElement === prompt) prompt.blur();
      prompt.focus();
      window.Capacitor?.nativePromise?.('TextureKeyboard', 'show')?.catch(() => {});
    }
    if (!drag?.moving) { drag = null; return; }
    const flick = Math.abs(drag.speed) > 0.15 ? drag.speed > 0 : null;
    const pulled = drag.open ? -drag.offset : drag.width + drag.offset; // how far the finger moved the drawer
    const open = flick ?? (pulled > drag.width / 5 ? !drag.open : drag.open);
    side.style.transition = side.style.transform = side.style.visibility = '';
    setDrawer(open);
    drag = null;
  };
  addEventListener('touchstart', event => {
    if (event.touches.length !== 1) { drag = null; return; }
    const { clientX: x, clientY: y } = event.touches[0];
    start(x, y, performance.now(), event.target, scrolledSideways(event.target));
  }, { passive: true });
  addEventListener('touchmove', event => {
    const { clientX: x, clientY: y } = event.touches[0];
    if (move(x, y, performance.now()) && event.cancelable) event.preventDefault();
  }, { passive: false });
  addEventListener('touchend', () => release(true));
  addEventListener('touchcancel', () => release(false));
  // Touches inside an HTML preview, in the frame's coordinates.
  addEventListener('message', event => {
    const touch = event.data?.textureTouch;
    if (!touch) return;
    const iframe = [...document.querySelectorAll('.artifact iframe')].find(f => f.contentWindow === event.source);
    if (!iframe) return;
    const box = iframe.getBoundingClientRect(), x = box.left + Number(event.data.x), y = box.top + Number(event.data.y);
    if (touch === 'start') start(x, y, performance.now(), iframe, !!event.data.scrolled);
    else if (touch === 'move' && Number.isFinite(x) && Number.isFinite(y)) move(x, y, performance.now());
    else if (touch === 'end' || touch === 'cancel') release(touch === 'end');
  });
}
// The keyboard on a touch screen, seen as the view getting much shorter. While it is up, the page is marked
// (keyboard-up): the model and cost line moves above the message box, so the send button sits right by the keys.
// Android's back button puts the keyboard away but leaves the message box focused, with its text still selected. When
// the view grows back to its height without the keyboard while the message box has focus, it lets go of it.
if (matchMedia('(pointer: coarse)').matches) {
  const height = () => visualViewport?.height ?? innerHeight;
  let full = height(), width = innerWidth, shrunk = false;
  const keyboard = up => { shrunk = up; document.body.classList.toggle('keyboard-up', up); placeSessionCard(); };
  (window.visualViewport ?? window).addEventListener('resize', () => {
    if (innerWidth !== width) { width = innerWidth; full = height(); keyboard(false); return; } // turned: a new full height
    const now = height();
    if (now > full) full = now;
    if (now < full - 120) { if (!shrunk) keyboard(true); } // the keyboard is up
    else if (shrunk) {
      keyboard(false);
      if (document.activeElement === prompt) { prompt.setSelectionRange(prompt.selectionEnd, prompt.selectionEnd); prompt.blur(); }
    }
  });
}
// The part of the screen that is visible, above the keyboard, for what must fit it exactly (the catalog on a phone).
// With the keyboard up, Android may shift the page up to show the field you type in, scrolling it although it
// doesn't scroll; that is undone, so a full-screen window stays in place and just gets shorter.
if (window.visualViewport) {
  const fit = () => {
    const root = document.documentElement;
    root.style.setProperty('--view-height', visualViewport.height + 'px');
    root.style.setProperty('--view-top', visualViewport.offsetTop + 'px');
    if (document.querySelector('dialog[open]') && root.scrollTop) root.scrollTop = 0;
  };
  visualViewport.addEventListener('resize', fit);
  visualViewport.addEventListener('scroll', fit);
  fit();
}
// When a longer run ends (8 seconds or more): a double tap of vibration on a phone, and on the desktop a notification
// if the window isn't in front or another chat is; a click on it brings you to the chat.
// In the Android app, a notification too when you are elsewhere (the app in the background, or another chat in
// front): Android's own, through NotifyPlugin.java, as its WebView has no web notifications. Permission is asked once,
// when you first send a message (Android can't ask while the app is in the background).
function finishedPing(chat) {
  const took = Date.now() - (chat.runStarted ?? Date.now());
  chat.runStarted = null;
  if (took < 8000) return;
  const elsewhere = document.visibilityState !== 'visible' || !document.hasFocus() || chat !== active;
  const answer = [...chat.el.querySelectorAll('.message.assistant .message-body')].pop()?.textContent.replace(/\s+/g, ' ').trim() ?? '';
  const title = 'Pi finished' + (chat.title ? ' · ' + chat.title.slice(0, 60) : ''), body = answer.slice(0, 300) || 'Took ' + minutes(took) + '.';
  const path = chat.sessionFile;
  if (matchMedia('(pointer: coarse)').matches) {
    const shown = elsewhere && androidNotify('show', { title, body, tag: path || chat.id, chatId: chat.id, path: path ?? '' });
    if (shown) { shown.catch(() => {}); return; } // the notification buzzes itself
    const native = window.Capacitor?.nativePromise?.('Haptics', 'notification', { type: 'SUCCESS' });
    if (native) native.catch(() => navigator.vibrate?.([30, 70, 30])); else navigator.vibrate?.([30, 70, 30]);
    return;
  }
  if (!('Notification' in window) || Notification.permission !== 'granted' || !elsewhere) return;
  const note = new Notification(title, { body: body.slice(0, 140), tag: path || chat.id });
  note.onclick = () => {
    note.close();
    pi.focusWindow?.().catch(() => {});
    window.focus();
    openFinished({ chatId: chat.id, path });
  };
}
// From a "Pi finished" notification: its chat, if it is still open here, or else the saved one from the list.
function openFinished({ chatId, path }) {
  const chat = chats.get(chatId);
  if (chat) { if (active !== chat) activate(chat); }
  else if (path && active?.sessionFile !== path) document.querySelector('#history button[data-path="' + CSS.escape(path) + '"]')?.click();
}
window.textureOpenChat = openFinished;
// A tap on one that started the app: once the list of chats is there to open it from.
const takeOpened = androidNotify('takeOpened');
if (takeOpened) (async () => {
  const { opened } = await takeOpened.catch(() => ({}));
  if (!opened) return;
  for (let i = 0; i < 40 && !document.querySelector('#history button[data-path]'); i++) await new Promise(r => setTimeout(r, 250));
  openFinished(opened);
})();
// A short, light vibration: the Android app's haptics plugin, or the browser's vibration where there is one.
function buzz() {
  const native = window.Capacitor?.nativePromise?.('Haptics', 'impact', { style: 'LIGHT' });
  if (native) native.catch(() => navigator.vibrate?.(10)); else navigator.vibrate?.(10);
}
// The desktop app's menu, from the ☰ button in the top corner (its bar is hidden). Not in the web and phone apps,
// nor on macOS, which shows it in the system's menu bar.
if (pi.appMenu && !/Mac/.test(navigator.platform)) {
  const button = $('app-menu');
  button.hidden = false;
  button.onclick = () => { const r = button.getBoundingClientRect(); pi.appMenu(r.left, r.bottom + 4).catch(showError); };
  // Minimize, maximize and close, as the title bar had them.
  $('window-controls').hidden = false;
  const maximize = $('window-maximize');
  const showMaximized = on => {
    maximize.title = on ? 'Restore' : 'Maximize'; maximize.setAttribute('aria-label', maximize.title);
    maximize.replaceChildren(textureIcon(on ? 'copy' : 'square'));
  };
  window.showMaximized = showMaximized;
  $('window-minimize').onclick = () => pi.windowControl('minimize');
  maximize.onclick = () => pi.windowControl('maximize').then(showMaximized);
  $('window-close').onclick = () => pi.windowControl('close');
}
function menuAction(action) {
  ({ new: () => $('new').click(), folder: () => $('folder').click(), packages: () => $('packages-nav').click(), usage: () => $('usage-nav').click(),
    settings: () => $('settings-nav').click(), sidebar: () => setSideCollapsed(!document.body.classList.contains('side-collapsed')) })[action]?.();
}
// Shortcuts for the sidebar's tabs and Settings, shown beside each tab on hover and in the buttons' tooltips. The page
// handles them, so they work in the browser too; the app menu only lists them (and is told when they change).
const navShortcuts = { new: 'new', folder: 'folder', packages: 'packages-nav', usage: 'usage-nav', settings: 'settings-nav' };
for (const id of ['new', 'folder', 'packages', 'usage']) {
  const hint = document.createElement('kbd');
  hint.className = 'nav-key';
  $(navShortcuts[id]).append(hint);
}
const searchHint = document.createElement('kbd');
searchHint.className = 'search-key';
document.querySelector('.chat-search').append(searchHint);
const shortcutTitles = { 'settings-nav': ['Settings', 'settings'], collapse: ['Hide sidebar', 'sidebar'], expand: ['Show sidebar', 'sidebar'],
  'find-toggle': ['Search this chat', 'find'], quote: ['Reply to this', 'reply'] };
function showShortcutHints() {
  for (const id of ['new', 'folder', 'packages', 'usage']) {
    const hint = $(navShortcuts[id]).querySelector('.nav-key');
    hint.textContent = shortcutText(id);
    hint.hidden = !shortcutKeys[id];
  }
  searchHint.textContent = shortcutText('search');
  searchHint.hidden = !shortcutKeys.search;
  for (const [id, [title, action]] of Object.entries(shortcutTitles)) $(id).title = title + (shortcutKeys[action] ? ' (' + shortcutText(action) + ')' : '');
  // The desktop app's menu shows them too, written as Electron accelerators.
  window.pi?.setShortcuts?.(Object.fromEntries(SHORTCUTS.map(({ id }) => [id, shortcutKeys[id] ? shortcutKeys[id].replace('Mod', 'CmdOrCtrl') : null])));
}
showShortcutHints();
addEventListener('keydown', event => {
  const id = Object.keys(navShortcuts).find(action => shortcutIs(event, action));
  if (!id) return;
  event.preventDefault();
  if (!$(navShortcuts[id]).disabled) $(navShortcuts[id]).click();
});
// On a phone, picking something in the drawer (a chat, New chat, Packages, Usage) closes it, so what you picked is in
// view. Settings is a window over everything, so the drawer stays open behind it, there again when Settings closes.
$('sidebar').addEventListener('click', event => { if (narrow.matches && event.target.closest('.side-item, .nav-item')) setDrawer(false); });
if (pi.remote) {
  $('disconnect').hidden = false;
  $('disconnect').onclick = () => { if (confirm('Disconnect from this server? You will need the access key to connect again.')) pi.disconnect(); };
}
document.addEventListener('keydown', event => {
  if (shortcutIs(event, 'sidebar')) {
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

// Signing in to model providers: /login and /logout, which in Pi need its terminal app. Texture runs Pi's own login
// flows (login.mjs) on the device the chat in front runs on, and shows each step here: a sign-in page to open, a
// device code to enter, a field for an API key or a pasted code. Pi saves the credential; Texture never sees it again.
const loginDialog = $('login-dialog');
// setup: the sign-in is a part of the first screens (setUpModel) rather than in its window.
const login = { device: 'local', mode: 'login', providers: [], provider: null, cancelled: false, setup: false };
{ // running: a sign-in underway, which keeps the app running out of sight when Pi is on this phone (see keepRunning)
  let running = false;
  Object.defineProperty(login, 'running', { enumerable: true, get: () => running, set: value => {
    running = value;
    signingIn = running && pi.hub && login.device === 'local' ? 'Signing in' + (login.provider?.name ? ' to ' + login.provider.name : '') : null;
    keepRunning();
  } });
}
const loginCall = (method, ...args) => pkgCallOn(login.device, method, ...args);
const loginRemote = () => !!pi.remote || login.device !== 'local'; // the browser that signs in is not where Pi runs
function loginEl(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children.filter(c => c != null && c !== false));
  return el;
}
const loginButton = (text, onclick, className = '') => loginEl('button', { type: 'button', className, textContent: text, onclick });
// A provider's logo (provider-icons.js), or its initial where there is none.
function providerIcon(p) {
  const mark = typeof providerMarkFor === 'function' ? providerMarkFor(p.id) : null;
  const icon = loginEl('span', { className: 'provider-icon' + (mark ? '' : ' initial') });
  icon.setAttribute('aria-hidden', 'true');
  if (mark) icon.innerHTML = '<svg viewBox="0 0 24 24" fill-rule="evenodd">' + mark + '</svg>'; // fixed paths from provider-icons.js
  else icon.textContent = (p.name || p.id).replace(/^[^A-Za-z0-9]+/, '').charAt(0).toUpperCase();
  return icon;
}
const loginTitle = () => login.mode === 'login' ? 'Sign in to a provider' : 'Sign out of a provider';
// type: which way to sign in when a provider has both (Settings' Replace key asks for the API key).
async function openLogin(mode = 'login', query = '', device = active?.device ?? 'local', type = null) {
  login.mode = mode;
  login.device = device;
  $('login-device').textContent = pkgServers().length || login.device !== 'local' ? 'on ' + (login.device === 'local' ? pi.hub ? 'this phone' : 'this computer' : deviceOf(login.device).name) : '';
  $('login-filter').value = '';
  showLoginList();
  if (!loginDialog.open && !login.setup) loginDialog.showModal();
  $('login-list').replaceChildren(loginEl('p', { className: 'login-empty', textContent: 'Loading providers…' }));
  try { login.providers = (await loginCall('loginProviders')).providers ?? []; if (mode === 'login') prepareStarterSet(login.device, login.providers); }
  catch (err) { return $('login-list').replaceChildren(loginEl('p', { className: 'login-empty failed', textContent: cleanError(err) })); }
  const exact = query && login.providers.find(p => p.id === query.toLowerCase());
  if (exact && mode === 'login') return pickProvider(exact, type);
  $('login-filter').value = query;
  renderLoginList();
  if (!touchScreen.matches) $('login-filter').focus();
}
function showLoginList() {
  login.running = false; login.provider = null;
  $('login-title').textContent = loginTitle();
  $('login-pick').hidden = false; $('login-flow').hidden = true; $('login-back').hidden = true;
  loginDialog.classList.remove('in-flow');
  $('login-flow').replaceChildren();
  if (login.setup) textureWelcome.signInTo(null);
}
function renderLoginList() {
  const filter = $('login-filter').value.trim().toLowerCase();
  const shown = login.providers
    .filter(p => login.mode === 'login' ? p.oauth || p.apiKey : p.signedIn)
    .filter(p => !filter || (p.name + ' ' + p.id + ' ' + (p.oauth ?? '') + ' ' + (p.apiKey ?? '')).toLowerCase().includes(filter))
    .sort((a, b) => (!!b.signedIn - !!a.signedIn) || (!!b.oauth - !!a.oauth) || a.name.localeCompare(b.name));
  const rows = shown.map(p => {
    const methods = [p.oauth && 'Sign in', p.apiKey && 'API key'].filter(Boolean).join(' · ');
    const row = loginEl('button', { type: 'button', className: 'login-provider', onclick: () => login.mode === 'login' ? pickProvider(p) : signOut(p) },
      providerIcon(p), loginEl('span', { className: 'login-provider-text' }, loginEl('strong', { textContent: p.name }),
        loginEl('span', { className: 'login-provider-meta', textContent: login.mode === 'login' ? methods : 'Signed in with ' + (p.signedIn === 'oauth' ? 'a subscription' : 'an API key') })),
      p.signedIn && login.mode === 'login' ? loginEl('span', { className: 'login-badge', textContent: 'Signed in' }) : null);
    row.setAttribute('role', 'listitem');
    return row;
  });
  if (!rows.length) rows.push(loginEl('p', { className: 'login-empty', textContent: login.mode === 'logout' && !filter ? 'You are not signed in to any provider.' : 'No provider matches “' + filter + '”.' }));
  $('login-list').replaceChildren(...rows);
}
$('login-filter').oninput = renderLoginList;
$('login-filter').addEventListener('keydown', event => {
  if (event.key === 'Enter') { event.preventDefault(); $('login-list').querySelector('.login-provider')?.click(); }
});
// Picking a provider shows how to sign in to it: a card for the subscription (in the browser) and one for an API key.
// Nothing starts until one is picked; then a switch above goes to the other. With only an API key, it's asked for at
// once, as nothing leaves Texture before Save. type (Settings' Sign in again or Replace key) goes straight there.
const choiceIcons = { oauth: 'app-window', api_key: 'key-round' };
function pickProvider(p, type) {
  if (type && p[type === 'oauth' ? 'oauth' : 'apiKey']) return startLogin(p, type);
  if (!p.oauth) return startLogin(p, 'api_key');
  cancelLogin();
  showLoginFlow(p, null);
  login.type = null;
  const card = (t, title, line) => loginEl('button', { type: 'button', className: 'login-choice', title: t === 'oauth' ? p.oauth : p.apiKey, onclick: () => startLogin(p, t) },
    loginEl('span', { className: 'login-choice-icon', innerHTML: textureIconHTML(choiceIcons[t]) }),
    loginEl('span', { className: 'login-choice-text' }, loginEl('strong', { textContent: title }), loginEl('span', { textContent: line })));
  const cards = loginEl('div', { className: 'login-choices' }, card('oauth', 'Sign in', 'With your account, in the browser'), p.apiKey ? card('api_key', 'API key', 'Paste a key') : null);
  loginBody().append(cards);
  if (!touchScreen.matches) cards.querySelector('button').focus();
}
// One screen per provider: its name up top, the Sign in / API key switch once one is picked (when it has both),
// then Pi's steps.
function showLoginFlow(p, type) {
  login.provider = p;
  $('login-title').replaceChildren(providerIcon(p), loginEl('span', { textContent: p.name }));
  $('login-pick').hidden = true; $('login-flow').hidden = false; $('login-back').hidden = !!p.connector; // a connector was not picked from the list
  loginDialog.classList.add('in-flow');
  if (login.setup) textureWelcome.signInTo(p.name, providerIcon(p));
  const tabs = type && p.oauth && p.apiKey ? loginEl('div', { className: 'login-tabs', role: 'tablist' }, ...[['oauth', 'Sign in', p.oauth], ['api_key', 'API key', p.apiKey]].map(([t, label, detail]) => {
    const tab = loginButton(label, () => { if (t !== login.type) startLogin(p, t); });
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(t === type));
    tab.title = detail;
    return tab;
  })) : null;
  $('login-flow').replaceChildren(...[tabs, loginEl('div', { className: 'login-body' })].filter(Boolean));
}
const loginBody = () => $('login-flow').querySelector('.login-body');
async function startLogin(p, type) {
  cancelLogin();
  showLoginFlow(p, type);
  loginProgress('Starting…');
  const attempt = crypto.randomUUID();
  Object.assign(login, { running: true, cancelled: false, type, attempt, headless: false, url: null });
  try { await (p.connector ? loginCall('connectorLogin', p.connector, attempt) : loginCall('login', p.id, type, attempt)); }
  catch (err) { if (login.attempt === attempt) { login.running = false; loginFailed(cleanError(err)); } }
  if (!touchScreen.matches) $('login-flow').querySelector('[aria-selected="true"]')?.focus();
}
function cancelLogin() {
  if (!login.running) return;
  login.running = false; login.cancelled = true;
  loginCall('loginCancel').catch(() => {});
}
// The spinner line: updated in place where a step put it, else last.
function loginProgress(text) {
  const body = loginBody();
  if (!body) return;
  let line = body.querySelector('.login-progress');
  if (!line) body.append(line = loginEl('p', { className: 'login-progress' }));
  line.textContent = text;
}
function loginStep(...children) {
  const step = loginEl('div', { className: 'login-step' }, ...children);
  const line = loginBody().querySelector(':scope > .login-progress');
  line ? line.before(step) : loginBody().append(step);
  return step;
}
async function copyFor(button, text, label) {
  try { await pi.copyText(text); button.textContent = 'Copied'; }
  catch { button.textContent = 'Could not copy'; }
  setTimeout(() => { button.textContent = label; }, 1500);
}
const openURL = url => /^https?:\/\//i.test(url) && pi.openExternal(url).catch(err => loginProgress(cleanError(err)));
const linkButton = (text, onclick) => loginButton(text, onclick, 'login-link');
// Pi's own questions with an obvious answer are answered here: its default way to sign in, or the one for signing in
// from another device when Pi runs elsewhere. Anything else is asked.
const forAnotherDevice = o => /headless|device code|another device|copy code/i.test(o.label + ' ' + (o.description ?? ''));
function autoOption(options = []) {
  const remote = options.find(forAnotherDevice);
  const usual = options.find(o => /\(default\)|recommended/i.test(o.label));
  return loginRemote() ? remote ?? usual : usual;
}
function loginEvent(record) {
  if (!login.running || !(loginDialog.open || login.setup) || record.attempt !== login.attempt || (record.device ?? 'local') !== login.device) return;
  const body = loginBody();
  if (record.event) {
    const e = record.event;
    if (e.type === 'auth_url') {
      // The desktop app opens the browser itself; a browser tab can only open one from a click.
      const auto = !pi.remote;
      login.url = e.url;
      if (auto) openURL(e.url);
      body.querySelector(':scope > .login-progress')?.remove();
      const copy = linkButton('Copy link', () => copyFor(copy, e.url, 'Copy link'));
      loginStep(auto ? loginEl('p', { className: 'login-progress', textContent: 'Waiting for the browser…' }) : loginButton('Open sign-in page', () => openURL(e.url), 'primary'),
        loginEl('div', { className: 'login-links' }, auto ? linkButton('Open again', () => openURL(e.url)) : null, copy)).dataset.browser = '';
      if (!auto && !touchScreen.matches) body.querySelector('.primary')?.focus();
    } else if (e.type === 'device_code') {
      body.querySelector(':scope > .login-progress')?.remove();
      let host = 'the sign-in page';
      try { host = new URL(e.verificationUri).hostname.replace(/^www\./, ''); } catch {}
      loginStep(loginEl('p', { className: 'login-muted', textContent: 'Enter on ' + host }),
        loginEl('p', { className: 'login-code', textContent: e.userCode }),
        loginButton('Copy and open ' + host, async () => { await pi.copyText(e.userCode).catch(() => {}); openURL(e.verificationUri); }, 'primary'),
        loginEl('p', { className: 'login-progress', textContent: 'Waiting for the browser…' })).classList.add('centered');
    } else if (e.type === 'info') {
      loginStep(loginEl('p', { className: 'login-muted', textContent: e.message }),
        e.links?.length ? loginEl('div', { className: 'login-links' }, ...e.links.map(l => linkButton(l.label || l.url, () => openURL(l.url)))) : null);
    } else loginProgress(e.message);
  } else if (record.prompt) loginPrompt(record.prompt);
  else if (record.closed) body.querySelector('[data-prompt="' + CSS.escape(record.closed) + '"]')?.remove();
  else if (record.done) {
    login.running = false;
    if (login.provider.connector) { const { connector } = login.provider; loginDialog.close(); return connectorSignedIn(connector); }
    promptPicker.clearCache(); // model lists change
    const name = login.provider.name;
    const setup = login.setup, device = login.device;
    const signedIn = added => textureWelcome.signedIn({ name, added, settings: replyLimitRow(device), onStart: () => { textureWelcome.close(); activate(createChat({ device })); /* with its own Pi, which knows of the sign-in */ }, onMore: () => setup ? setUpModel() : (textureWelcome.close(), openLogin('login', '', device)) });
    // The first sign-in on a device is followed by the starter set (starter-set.js).
    if (setup) offerStarterSet(device, signedIn, () => textureWelcome.screen === 'signin');
    else {
      loginDialog.close();
      offerStarterSet(device, added => added?.length ? signedIn(added) : added && textureWelcome.close(), () => !document.querySelector('dialog[open]'));
    }
    loginCall('loginProviders').then(r => { login.providers = r.providers ?? login.providers; }).catch(() => {});
    if (setup) return;
    if (settingsDialog.open && settingsTab === 'signins') renderSignins();
    else if (active) {
      const line = item('Texture', 'notice');
      line.classList.add('login-notice');
      line.append(loginEl('span', { className: 'login-ok', innerHTML: textureIconHTML('check') }),
        'Signed in to ' + name, ' ',
        linkButton('New chat', () => $('new').click()));
    }
  } else if (record.error) {
    login.running = false;
    if (login.cancelled || /cancel|abort/i.test(record.error)) return;
    loginFailed(record.error);
  }
}
// Errors stay on the provider's screen, with Try again; Back is up top.
function loginFailed(message) {
  const body = loginBody();
  if (!body) return;
  const p = login.provider, type = login.type;
  body.replaceChildren(loginEl('p', { className: 'login-error', role: 'alert', textContent: (message.length > 600 ? message.slice(0, 600) + '…' : message) }),
    loginEl('div', { className: 'login-actions' }, loginButton('Try again', () => startLogin(p, type), 'primary')));
  if (!touchScreen.matches) body.querySelector('.primary').focus();
}
// What Pi asks for: a choice, an API key (hidden as you type), or a code or address pasted from the browser.
function loginPrompt(prompt) {
  const body = loginBody();
  const answer = (value, quiet) => {
    if (!quiet) { el.remove(); loginProgress(value === null ? 'Cancelling…' : 'Checking…'); }
    loginCall('loginAnswer', prompt.id, value).catch(err => loginFailed(cleanError(err)));
  };
  let el;
  if (prompt.type === 'select') {
    const pick = autoOption(prompt.options);
    if (pick) { login.headless = forAnotherDevice(pick); return answer(pick.id, true); }
    body.querySelector(':scope > .login-progress')?.remove();
    el = loginStep(loginEl('p', { className: 'login-muted', textContent: prompt.message }),
      loginEl('div', { className: 'login-options' }, ...(prompt.options ?? []).map(o => loginEl('button', { type: 'button', className: 'login-method', onclick: () => answer(o.id) },
        loginEl('strong', { textContent: o.label }), o.description ? loginEl('span', { textContent: o.description }) : null))));
    el.querySelector('button')?.focus();
    el.dataset.prompt = prompt.id;
    return;
  }
  const input = loginEl('input', { type: prompt.type === 'secret' ? 'password' : 'text', placeholder: prompt.placeholder ?? '', autocomplete: 'off', spellcheck: false });
  input.setAttribute('aria-label', prompt.message);
  const form = loginEl('form', { className: 'login-form', onsubmit: event => { event.preventDefault(); input.value.trim() ? answer(input.value.trim()) : input.focus(); } },
    input, loginEl('button', { className: 'primary', textContent: prompt.type === 'secret' ? 'Save' : 'Continue' }));
  if (prompt.type === 'manual_code' && body.querySelector('[data-browser]')) {
    // The browser usually hands the sign-in back by itself; pasting is for a browser on another device, or when Pi runs
    // on a server, where it is the way. Either way the box stays open.
    input.id = 'login-paste-input';
    input.removeAttribute('aria-label');
    el = loginEl('div', { className: 'login-paste' }, loginEl('label', { htmlFor: input.id, textContent: login.provider.connector ? prompt.message : 'Paste the code' }), form);
    body.append(el);
    if ((loginRemote() || login.headless) && !touchScreen.matches) input.focus();
  } else {
    body.querySelector(':scope > .login-progress')?.remove();
    // Named above the field when no switch says what it is (a provider with only an API key), and always for a
    // question in plain text.
    const name = prompt.type === 'text' ? prompt.message : !$('login-flow').querySelector('.login-tabs') && prompt.type === 'secret' ? 'API key' : '';
    if (name) { input.id = 'login-input'; input.removeAttribute('aria-label'); }
    el = loginStep(name ? loginEl('label', { className: 'login-field-label', htmlFor: 'login-input', textContent: name }) : null, form);
    if (!touchScreen.matches || prompt.type === 'secret') input.focus();
  }
  el.dataset.prompt = prompt.id;
}
// Signing out asks first; Pi forgets the credential on that device. Returns whether it did.
async function logoutProvider(p, device) {
  if (!confirm('Sign out of ' + p.name + '? Pi forgets its ' + (p.signedIn === 'oauth' ? 'sign-in' : 'API key') + '; new chats can’t use its models until you sign in again.')) return false;
  try {
    await pkgCallOn(device, 'logout', p.id);
    promptPicker.clearCache();
    p.signedIn = null;
    return true;
  } catch (err) { alert(cleanError(err)); return false; }
}
async function signOut(p) {
  if (!await logoutProvider(p, login.device)) return;
  renderLoginList();
  if (active) notice('Signed out of ' + p.name + '. Chats already open keep what they started with.');
}

// Settings › Sign-ins: the providers Pi is signed in to, on this computer or a server, each with Sign out, and
// Sign in to a provider (the /login window).
let signinsDevice = null, signinsLoad = 0;
const signinsPlace = id => id === 'local' && pi.remote && !pi.hub ? 'the server' : deviceLabel(id);
// Settings kept on a device: which one's to show.
const deviceChips = (servers, device, pick) => [{ id: 'local', name: 'This computer', status: 'online' }, ...servers].map(d => {
  const chip = loginEl('button', { type: 'button', textContent: d.name, disabled: d.status !== 'online' && d.id !== 'local', onclick: () => pick(d.id) });
  chip.setAttribute('aria-pressed', String(d.id === device));
  if (chip.disabled) chip.title = d.problem || d.name + ' is offline';
  return chip;
});
async function renderSignins() {
  const servers = pkgServers();
  if (!signinsDevice || (signinsDevice !== 'local' && !servers.some(d => d.id === signinsDevice))) signinsDevice = active?.device && servers.some(d => d.id === active.device) ? active.device : 'local';
  const device = signinsDevice, load = ++signinsLoad;
  $('signins-devices').hidden = !servers.length;
  $('signins-devices').replaceChildren(...deviceChips(servers, device, id => { signinsDevice = id; renderSignins(); }));
  $('signins-intro').textContent = 'Model providers Pi can use on ' + signinsPlace(device) + '. Pi keeps the sign-ins and API keys there; new chats use them.';
  const list = $('signins-list');
  if (!list.childElementCount || list.dataset.device !== device) list.replaceChildren(loginEl('p', { className: 'login-empty', textContent: 'Loading…' }));
  list.dataset.device = device;
  let providers;
  try { providers = (await pkgCallOn(device, 'loginProviders')).providers ?? []; }
  catch (err) { if (load === signinsLoad) list.replaceChildren(loginEl('p', { className: 'login-empty failed', textContent: cleanError(err) })); return; }
  if (load !== signinsLoad) return; // switched meanwhile
  const signed = providers.filter(p => p.signedIn).sort((a, b) => a.name.localeCompare(b.name));
  list.replaceChildren(...signed.map(p => loginEl('div', { className: 'signin-row' },
    providerIcon(p), loginEl('span', { className: 'login-provider-text' }, loginEl('strong', { textContent: p.name }),
      loginEl('span', { className: 'login-provider-meta', textContent: p.signedIn === 'oauth' ? 'Account' + (p.oauth ? ' · ' + p.oauth : '') : 'API key' })),
    p.oauth || p.apiKey ? loginButton(p.signedIn === 'oauth' ? 'Sign in again' : 'Replace key', () => openLogin('login', p.id, device, p.signedIn)) : null,
    loginButton('Sign out', async () => { if (await logoutProvider(p, device)) renderSignins(); }, 'danger'))));
  if (!signed.length) list.append(loginEl('p', { className: 'login-empty', textContent: 'Not signed in to any provider on ' + signinsPlace(device) + ' yet.' }));
}
$('signins-add').onclick = () => openLogin('login', '', signinsDevice ?? 'local');
const loginBack = () => { cancelLogin(); showLoginList(); renderLoginList(); $('login-filter').focus(); };
$('login-back').onclick = loginBack;
$('login-close').onclick = () => loginDialog.close();
loginDialog.addEventListener('close', () => {
  if (loginDialog.open || login.setup) return; // this comes a moment late: another sign-in has begun since
  cancelLogin(); showLoginList();
});
loginDialog.addEventListener('click', event => { if (event.target === loginDialog) loginDialog.close(); }); // the backdrop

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
  else if (dialog.returnValue !== 'expired') api(chats.get(request.chatId)?.device).reply(request.chatId, request.id, value).catch(err => error(err.message));
  showDialog();
});
function closeDialogs() { for (const d of dialogs.splice(0)) d.resolve?.(null); if (dialog.open) dialog.close('expired'); }

// The desktop app without Pi: a chat here could not start, so this offers to install it (piinstall.cjs), with the
// screens the phone has for that (welcome.js). Resolves what to say in the chat, or null when Pi is here. A server's chats work without it.
// With a server added you may well not want it, so then the app starting up only says so.
let askingForPi, saidNoPi = false;
function askForPi() {
  return askingForPi ??= pi.piStatus().then(({ found, node }) => {
    const quietly = !saidNoPi && pkgServers().length;
    if (!found) saidNoPi = true;
    if (!found && !quietly && !textureWelcome.screen) offerPi(node);
    return found ? null : quietly ? 'Pi isn’t installed on this computer. Start another chat here to install it.' : 'Pi isn’t installed on this computer.';
  }, () => null).finally(() => { askingForPi = null; });
}
function offerPi(node) {
  const leave = () => textureWelcome.close();
  textureWelcome.welcome({ computer: true, node, onRun: () => installPi(true), onConnect: () => { leave(); editDevice(null); }, onSkip: leave });
}
async function installPi(tapped) {
  askedForModel = true; // it does so itself, once Pi is there
  textureWelcome.install({ computer: true, lift: tapped });
  try {
    await pi.installPi();
    textureWelcome.finish(() => setUpModel({ installed: true }));
  } catch (err) {
    textureWelcome.failed({ message: cleanError(err), onRetry: () => installPi(), onSkip: () => textureWelcome.close(), onConnect: () => { textureWelcome.close(); editDevice(null); } });
  }
}

// The desktop app without a model to talk to: signing in to a provider, as the last of the first screens. After
// installing Pi, or when a chat here starts without one (askForModel): once each time the app runs, and not when you
// have a server, whose models are its own.
let askedForModel = false;
async function askForModel(chat) {
  if (askedForModel || chat.device !== 'local' || !pi.piStatus || window.$$smokeDataDir || pkgServers().length) return;
  askedForModel = true;
  const models = await rpc('get_available_models', undefined, chat).then(data => data.models, () => null);
  if (models?.length === 0 && !textureWelcome.screen && !document.querySelector('dialog[open]')) setUpModel({ connect: true });
}
function setUpModel({ installed, connect } = {}) {
  const pick = $('login-pick'), flow = $('login-flow'), place = $('login-back').closest('.login-head');
  login.setup = true;
  textureWelcome.signIn({ installed, parts: [pick, flow], onBack: loginBack, onSkip: () => textureWelcome.close(),
    onConnect: connect && (() => { textureWelcome.close(); editDevice(null); }),
    onLeave: () => { cancelLogin(); login.setup = false; place.after(pick, flow); showLoginList(); } });
  return openLogin('login', '', 'local');
}

pi.onEvent(onEvent);
function onEvent(event) {
  window.scheduleEvent?.(event); // scheduled.js
  if (event.type === 'texture_schedule') return;
  if (event.type === 'texture_workspace' && !event.device) {
    // Main has stopped every chat's Pi; start over with one chat in the new folder.
    closeDialogs();
    // Opening a chat of another folder: the chat you were reading stays on screen until that one is ready to show.
    const keep = openingElsewhere && active;
    if (keep) leaving = { el: active.el, title: $('chat-title').textContent };
    for (const chat of chats.values()) if (chat !== keep) chat.el.remove();
    chats.clear(); active = undefined;
    for (const request of pending.values()) request.reject(Error('Folder changed'));
    pending.clear();
    const was = { cwd: $('cwd').title, folder: $('cwd').textContent };
    $('cwd').textContent = event.folder ?? event.cwd; $('cwd').title = event.cwd;
    piCommands = []; promptPicker.clearCache(); hideMenu();
    // The list stays while it reloads, its folders regrouped around the new one.
    for (const s of sessions) {
      if (s.device === 'local') { if (s.cwd) s.here = s.cwd === event.cwd; continue; }
      if (s.here !== false) Object.assign(s, { here: false, cwd: was.cwd, folder: was.folder }); // a server's chat of the folder left
      else if (s.cwd === event.cwd) s.here = true;
    }
    unread.clear();
    prompt.value = ''; attachments = []; renderAttachments();
    const show = !openingElsewhere; // new chats go where the project is, so that is looked up first
    Promise.all([loadOwner(), pi.projectOwner ? loadDevices() : null]).finally(() => startFolder(show));
    renderHistory();
    refreshHistory();
    return;
  }
  if (event.type === 'texture_resync') return void resync(event.device);
  if (event.type === 'texture_handoff') return setHandoff(event.text);
  if (event.type === 'texture_browser') {
    lastBrowserState = event;
    if (event.open) {
      for (const id of browserViewBuffers) {
        const buf = plugins.getBuffer(id);
        if (buf && !buf.open) { plugins.openBuffer(id); break; }
      }
    }
    return plugins.emit('browser:state', event);
  }
  if (event.type === 'texture_menu') return menuAction(event.action);
  if (event.type === 'texture_window') return window.showMaximized?.(event.maximized);
  if (event.type === 'texture_devices') return void loadDevices();
  if (event.type === 'texture_login') return loginEvent(event);
  if (event.type === 'texture_setup') return textureWelcome.progress(event);
  if (event.device && !event.chatId) return; // a server's own notices (its folder changing) are main's business
  // Events carry the chat they belong to; the smoke test's synthetic events go to the chat in front.
  const chat = event.chat ?? (event.chatId ? chats.get(event.chatId) : active);
  if (!chat) return;
  if (chat.hold && !event.chat && event.type !== 'response') return void chat.hold.push(event); // see branchMoved
  switch (event.type) {
    case 'texture_offline':
      chat.ready = chat.busy = chat.opening = false;
      setMonitors(chat);
      chat.resolveReady(false);
      controls();
      if (chat === active) $('status').textContent = 'Disconnected';
      if (chat.device === 'local' && pi.piStatus) askForPi().then(missing => error(missing ?? event.message, chat));
      else error(event.message, chat);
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
        if (chat === active) focusPrompt();
        controls();
        refreshStats(chat);
        if (noModel(event.data.model)) askForModel(chat);
        if (!piCommands.length) rpc('get_commands', undefined, chat).then(data => { piCommands = (data?.commands ?? []).filter(c => c.name !== 'texture-branch'); }).catch(() => {});
      }
      if ((event.command === 'prompt' && (!event.success || event.data?.disposition === 'handled')) || event.command === 'abort') {
        chat.busy = !!event.busy; controls();
      }
      break;
    case 'agent_start': chat.busy = true; chat.runStarted = Date.now(); showWaiting(chat); controls(); refreshHistory(); break;
    case 'texture_monitors':
      setMonitors(chat, event);
      if (chat === active) controls(); else if (!chat.opening && !keepsPi(chat)) closeChat(chat); // its last one ended
      refreshHistory();
      break;
    case 'texture_branch': branchMoved(chat, event); break;
    case 'texture_branches': loadBranches(chat); break;
    case 'texture_queue': chat.queue = event.queue; if (chat === active) controls(); break;
    case 'agent_settled':
      if (event.queued) { dropWaiting(chat); endWork(chat); refreshStats(chat); break; } // a queued message goes next
      chat.busy = false;
      dropWaiting(chat); endWork(chat);
      finishedPing(chat);
      promptPicker.deleteCache('files'); promptPicker.deleteCache('fork');
      if (chat !== active) {
        if (chat.sessionFile) unread.add(chat.sessionFile);
        if (!keepsPi(chat)) closeChat(chat);
      } else refreshStats(chat);
      controls(); refreshHistory();
      break;
    case 'message_start':
      if (event.message.role === 'user') {
        endWork(chat, event.at);
        const waiting = chat.waiting?.line; // stays after your message
        const body = item('You', 'user', chat);
        if (waiting) { chat.el.append(waiting); placeTodos(chat); }
        if (event.at === undefined) loadBranchesSoon(chat);
        const said = textOf(event.message.content);
        richCode(body, said, { breaks: true }); // Markdown, keeping your line breaks
        linkify(body);
        messageActions(body.parentElement, said, 'Start a new chat from here, with this message to edit');
        chat.title ||= said.replace(/\s+/g, ' ').trim().slice(0, 120);
        const images = Array.isArray(event.message.content) ? event.message.content.filter(b => b.type === 'image' && /^image\/(?:png|jpeg|gif|webp)$/.test(b.mimeType)) : [];
        if (images.length) {
          const row = document.createElement('div');
          row.className = 'message-images';
          for (const image of images) {
            const img = document.createElement('img');
            img.src = 'data:' + image.mimeType + ';base64,' + image.data; img.alt = 'Attached image';
            img.tabIndex = 0; img.title = 'Show full size';
            img.onclick = () => showImage(img.src);
            img.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); showImage(img.src); } };
            row.append(img);
          }
          body.append(row);
        }
      }
      if (event.message.customType === 'texture-monitor') monitorEvents(chat, event.message.details, event.at);
      if (event.message.role === 'assistant') chat.partial = { blocks: [], node: null };
      break;
    case 'message_update': {
      const delta = event.assistantMessageEvent;
      // A widget being written shows as a card saying so (the call's arguments arrive as Pi parses them).
      if (delta.type === 'toolcall_start' || delta.type === 'toolcall_delta') {
        const block = delta.partial?.content?.[delta.contentIndex];
        if (block?.name !== 'show_widget') break;
        dropWaiting(chat);
        const partial = chat.partial ??= { blocks: [], node: null };
        partial.widgetAt ??= 0;
        if (Date.now() - partial.widgetAt > 250 || delta.type === 'toolcall_start') { partial.widgetAt = Date.now(); widgetProgress(chat, block); }
        break;
      }
      if (delta.type !== 'text_delta' && delta.type !== 'text_end') break;
      const partial = chat.partial ??= { blocks: [], node: null };
      if (!partial.node) { dropWaiting(chat); partial.node = item('Pi', 'assistant', chat); }
      if (chat === active) follow();
      partial.blocks[delta.contentIndex] = delta.type === 'text_end' ? delta.content : (partial.blocks[delta.contentIndex] ?? '') + delta.delta;
      partial.text = partial.blocks.filter(Boolean).join('\n\n');
      partial.timer ??= setTimeout(() => { partial.timer = null; if (chat.partial === partial) renderPartial(partial); }, 100);
      break;
    }
    case 'message_end': {
      if (event.message.role !== 'assistant') break;
      const text = textOf(event.message.content);
      if (chat === active) follow();
      // Text on the way to tool calls is a note among the steps; a reply without them is the answer.
      // A reply whose only calls are show_widget is an answer: its text shows, then its widgets.
      const calls = Array.isArray(event.message.content) ? event.message.content.filter(b => b.type === 'toolCall') : [];
      const widgets = calls.filter(call => call.name === 'show_widget');
      const onTheWay = calls.length > widgets.length;
      // Widgets of a reply that was stopped or failed part-way are not drawn (their code may be cut off).
      const drawWidgets = () => {
        const complete = event.message.stopReason === 'toolUse';
        for (const call of widgets) {
          if (complete) { endWork(chat, event.at); widgetCard(chat, call); }
          else { chat.widgets?.get(call.id)?.el.remove(); chat.widgets?.delete(call.id); }
        }
      };
      clearTimeout(chat.partial?.timer);
      // Its cost counts towards the block it belongs to: the one its tool calls go into, or the one it ends.
      addCost(onTheWay ? workBlock(chat) : chat.work, event.message);
      if (onTheWay) {
        if (text.trim()) { if (chat.partial?.node) rich(chat.partial.node, text); workNote(chat, chat.partial?.node, text, event.at); }
        else chat.partial?.node?.parentElement.remove();
        chat.partial = null;
        drawWidgets();
        if (event.message.errorMessage && event.message.stopReason !== 'aborted') error(event.message.errorMessage, chat);
        break;
      }
      if (text.trim() || event.message.errorMessage) endWork(chat, event.at);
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
      // The answer's text goes above its widgets, even when a widget's card appeared first while it was written.
      if (node && widgets.length) {
        let after = node.parentElement;
        for (const call of widgets) { const card = chat.widgets?.get(call.id); if (card) { after.after(card.el); after = card.el; } }
      }
      chat.partial = null;
      drawWidgets();
      if (event.message.errorMessage && event.message.stopReason !== 'aborted') error(event.message.errorMessage, chat);
      break;
    }
    case 'tool_execution_start':
      if (event.parentToolCallId) break; // a tool's own nested calls
      if (event.toolName === 'show_widget') break; // drawn from the reply (see message_end), not a step
      workStep(chat, { name: event.toolName, args: event.args, id: event.toolCallId, at: event.at });
      break;
    case 'tool_execution_update': workUpdate(chat, event.toolCallId, event.partialResult); break;
    case 'tool_execution_end':
      readTodos(chat, event.toolName, event.result);
      if (event.toolName === 'schedule_task' && !event.isError) scheduleCard(chat, event.result?.details, event.at === undefined);
      if (event.isError && chat.widgets?.has(event.toolCallId)) { widgetFailed(chat, event.toolCallId, event.result); break; }
      workStepEnd(chat, event.toolCallId, event.result, event.isError, event.at);
      break;
    case 'extension_error': error(event.error, chat); break;
    case 'extension_ui_request':
      if (event.method === 'input' && event.title === 'texture:call_buffer') {
        answerCallBuffer(chat, event);
        break;
      }
      if (['select', 'confirm', 'input', 'editor'].includes(event.method)) {
        dialogs.push({ ...event, deadline: event.timeout ? Date.now() + event.timeout : undefined });
        showDialog();
      } else if (event.method === 'notify') piNotice(event.message, event.notifyType, chat);
      else if (event.method === 'set_editor_text') { if (chat === active) prompt.value = event.text ?? ''; else chat.draft = event.text ?? ''; }
      break;
  }
}
