// The files of Texture's web client: the desktop interface plus web.js, which stands in for Electron's preload,
// and welcome.js, its first screens.
// The server serves them; tools/build-web.cjs writes them out for the Android app.
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');

const root = __dirname;
const katexFonts = join(root, 'node_modules/katex/dist/fonts');
const files = [
  'icons.js', 'message-queue.js', 'todo-list.js', 'monitors.js', 'branches.js', 'prompt-picker.js', 'plugins.js', 'renderer.js', 'connector-picks.js', 'connectors.js', 'starter-set.js', 'reply-limit.js', 'schedule-times.js', 'scheduled.js', 'file-cards.js', 'bookmarks.js', 'provider-icons.js', 'style.css', 'welcome.js', 'web.js', 'icon.png', 'icon.svg',
  'node_modules/dompurify/dist/purify.min.js', 'node_modules/marked/lib/marked.umd.js',
  'node_modules/katex/dist/katex.min.js', 'node_modules/katex/dist/katex.min.css', 'node_modules/katex/dist/contrib/auto-render.min.js',
  'node_modules/lucide/dist/umd/lucide.min.js',
  ...readdirSync(katexFonts).map(name => 'node_modules/katex/dist/fonts/' + name),
];
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' };
const typeOf = path => types[/\.[^.]+$/.exec(path)?.[0]] ?? 'application/octet-stream';

// The page, with a policy for where it may connect and frame previews from, and web.js before the interface.
// remote: the Android app, whose page is local and whose server is anywhere the user enters.
function indexHTML({ remote = false } = {}) {
  const csp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src data: blob:; base-uri 'none'; form-action 'none'; "
    + (remote ? 'connect-src https: wss: http: ws:; frame-src https: http:' : "connect-src 'self'; frame-src 'self'");
  let html = readFileSync(join(root, 'index.html'), 'utf8');
  html = html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/, '<meta http-equiv="Content-Security-Policy" content="' + csp + '">');
  html = html.replace('<meta name="viewport" content="width=device-width, initial-scale=1">', '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">');
  html = html.replace('<script defer src="renderer.js"></script>', '<script defer src="web.js"></script>\n  <script defer src="renderer.js"></script>');
  if (!html.includes('web.js')) throw Error('index.html changed: could not add web.js');
  return html;
}

module.exports = { files, typeOf, indexHTML, read: path => readFileSync(join(root, path)) };
