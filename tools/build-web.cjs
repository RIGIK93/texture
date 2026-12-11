// Writes Texture's web client to www/ for the Android app (Capacitor copies it into the APK). The page is the same one
// the server serves, except that it connects to whichever server you enter rather than to where it came from.
const { mkdirSync, rmSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');
const web = require('../web-files.cjs');

const out = join(__dirname, '..', 'www');
rmSync(out, { recursive: true, force: true });
for (const path of web.files) {
  mkdirSync(dirname(join(out, path)), { recursive: true });
  writeFileSync(join(out, path), web.read(path));
}
writeFileSync(join(out, 'index.html'), web.indexHTML({ remote: true }));
console.log('Wrote ' + (web.files.length + 1) + ' files to www/');
