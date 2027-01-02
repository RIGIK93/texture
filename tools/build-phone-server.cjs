// Packs Texture's server into the Android app, for running it on the phone itself (RuntimePlugin.java). It is the
// same set of files the Dockerfile copies, plus ws (its one runtime library) and the few files it serves from the
// other packages: the web client's (web-files.cjs), the widget libraries and maps (widgetFiles in backend.cjs) and
// PDF.js (files.cjs).
// All plain JavaScript, so it runs inside the phone's Ubuntu as it is. Pi itself is not in it: the app installs that
// from npm on the phone.
const { execFileSync } = require('node:child_process');
const { mkdirSync, readFileSync } = require('node:fs');
const { join, relative } = require('node:path');

const root = join(__dirname, '..');
const out = join(root, 'android', 'app', 'src', 'main', 'assets', 'texture-server.tgz');

// The Dockerfile's COPY lines name the server's files: take them from there, so the two can't drift apart.
const files = ['package.json', 'phone-agents.md']; // phone-agents.md: what Pi is told about the phone (RuntimePlugin.java)
for (const line of readFileSync(join(root, 'Dockerfile'), 'utf8').split('\n')) {
  const m = /^COPY (?!--)(.+) \S+$/.exec(line.trim());
  if (m && /\b(server|backend)\.cjs\b|^pi\//.test(m[1])) files.push(...m[1].split(/\s+/));
}
if (!files.includes('server.cjs') || !files.includes('pi/visualize.mjs')) throw Error('The Dockerfile changed: could not find the server files in it');

const served = require('../web-files.cjs').files.filter(p => p.startsWith('node_modules/'));
const backend = readFileSync(join(root, 'backend.cjs'), 'utf8');
const widgets = /const widgetFiles = \{([^}]*)\}/.exec(backend)?.[1], maps = /const widgetMaps = new Set\(\[([^\]]*)\]/.exec(backend)?.[1];
if (!widgets || !maps) throw Error('backend.cjs changed: could not find widgetFiles and widgetMaps in it');
const fromBackend = [...widgets.matchAll(/:\s*'([^']+)'/g), ...maps.matchAll(/'([^']+)'/g)].map(m => 'node_modules/' + m[1]);
const pdfjs = 'node_modules/pdfjs-dist/'; // PDF previews (libraries in files.cjs), with the licenses
const viewers = [...require('../files.cjs').libraries.pdfjs, ...['LICENSE', 'wasm/LICENSE_JBIG2', 'wasm/LICENSE_PDFJS_JBIG2', 'wasm/LICENSE_OPENJPEG', 'wasm/LICENSE_PDFJS_OPENJPEG', 'standard_fonts/LICENSE_FOXIT'].map(p => pdfjs + p)];
const outer = [...new Set(['node_modules/ws', ...served, ...fromBackend, ...viewers])];

mkdirSync(join(out, '..'), { recursive: true });
execFileSync('tar', ['-czf', out, '--owner=0', '--group=0', '--sort=name', '--mtime=2026-01-01', ...files, ...outer], { cwd: root });
console.log('Packed the phone server (' + files.length + ' files, ' + outer.length + ' library files) into ' + relative(root, out));
