// Moving a project between the laptop and the server, for chats handed from one to the other.
//
// Each side lists its files with a hash of each (a manifest). The laptop keeps the list as it was at the last
// handoff (the base). Comparing all three says what changed where: a file changed on one side only is taken from
// that side; a file changed on both is a conflict for you to settle. Files git ignores (node_modules, builds) are
// left out; .git itself goes along, so commits and branches move with the project. What would be overwritten or
// deleted is kept in a backup folder first.
const { execFile } = require('node:child_process');
const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');
const { chmod, copyFile, mkdir, readdir, readFile, rm, rmdir, stat, writeFile } = require('node:fs/promises');
const { dirname, join, sep } = require('node:path');
const { gunzipSync, gzipSync } = require('node:zlib');

const skipDirs = new Set(['node_modules', '.venv', '__pycache__', '.cache']);
const fileLimit = 50_000, sizeLimit = 100 * 1024 * 1024;

function git(cwd, args) {
  return new Promise(resolve => execFile('git', args, { cwd, maxBuffer: 256 * 1024 * 1024, windowsHide: true }, (error, stdout) => resolve(error ? null : stdout)));
}
async function walk(root, dir = '', out = [], skip = skipDirs) {
  let entries;
  try { entries = await readdir(join(root, dir), { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    if (out.length > fileLimit) break;
    const path = dir ? dir + '/' + entry.name : entry.name;
    if (entry.isDirectory()) { if (!skip.has(entry.name)) await walk(root, path, out, skip); }
    else if (entry.isFile()) out.push(path);
  }
  return out;
}
// The project's files, as paths with / separators: git's tracked and untracked-but-not-ignored files plus .git
// itself in a repository, otherwise everything but dependency and cache folders.
async function listFiles(root) {
  const listed = await git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
  if (listed == null) return walk(root);
  const files = new Set(listed.split('\0').filter(Boolean));
  for (const path of await walk(join(root, '.git'), '', [], new Set())) {
    if (!/(?:^|\/)[^/]*\.lock$/.test(path)) files.add('.git/' + path);
  }
  return [...files];
}

const hashes = new Map(); // path -> { size, mtimeMs, hash }: a file is hashed again only when it changes
function hashFile(path) {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(path).on('data', d => h.update(d)).on('end', () => resolve(h.digest('base64url'))).on('error', reject);
  });
}
async function manifest(root) {
  const out = {};
  const files = await listFiles(root);
  if (files.length > fileLimit) throw Error('This folder has more than ' + fileLimit + ' files; Texture does not move folders that big.');
  await Promise.all(files.map(async rel => {
    const full = join(root, ...rel.split('/'));
    const info = await stat(full).catch(() => null);
    if (!info?.isFile()) return;
    if (info.size > sizeLimit) throw Error(rel + ' is over 100 MB; Texture does not move files that big. Add it to .gitignore to leave it out.');
    const known = hashes.get(full);
    const hash = known && known.size === info.size && known.mtimeMs === info.mtimeMs ? known.hash : await hashFile(full);
    hashes.set(full, { size: info.size, mtimeMs: info.mtimeMs, hash });
    out[rel] = { hash, size: info.size, exec: !!(info.mode & 0o111) };
  }));
  return out;
}

// What moving from one side (from) to the other (to) needs, given the base from the last handoff (or null).
//   copy:      paths to send
//   remove:    paths to delete on the receiving side
//   conflicts: paths changed on both sides since the base (or, with no base, different on both)
function plan(from, to, base) {
  const copy = [], remove = [], conflicts = [];
  const same = (a, b) => a?.hash === b?.hash; // both missing counts as the same
  for (const path of new Set([...Object.keys(from), ...Object.keys(to), ...Object.keys(base ?? {})])) {
    const f = from[path], t = to[path], b = base?.[path];
    if (same(f, t)) continue;
    if (!base) { if (!t) copy.push(path); else if (f) conflicts.push(path); continue; } // first move: only adds
    const fromChanged = !same(f, b), toChanged = !same(t, b);
    if (fromChanged && !toChanged) (f ? copy : remove).push(path);
    else if (fromChanged && toChanged) conflicts.push(path);
    // Changed only on the receiving side: it stays as it is there.
  }
  return { copy, remove, conflicts };
}

// Reading and writing files in batches small enough for one message.
async function readBatch(root, paths) {
  const files = [];
  for (const rel of paths) {
    const full = join(root, ...rel.split('/'));
    const info = await stat(full);
    files.push({ path: rel, exec: !!(info.mode & 0o111), data: gzipSync(await readFile(full)).toString('base64') });
  }
  return files;
}
function batches(paths, sizes, limit = 8 * 1024 * 1024) {
  const out = [];
  let current = [], total = 0;
  for (const path of paths) {
    const size = sizes[path] ?? 0;
    if (current.length && total + size > limit) { out.push(current); current = []; total = 0; }
    current.push(path); total += size;
  }
  if (current.length) out.push(current);
  return out;
}
const safeRel = rel => typeof rel === 'string' && rel.length < 4096 && !rel.startsWith('/') && !rel.includes('\0')
  && rel.split('/').every(part => part && part !== '.' && part !== '..');
// Writes files and deletions into root, first copying what they replace into backup (a folder per handoff).
async function applyBatch(root, backup, { files = [], remove = [] }) {
  for (const rel of [...files.map(f => f.path), ...remove]) if (!safeRel(rel)) throw Error('Invalid path: ' + rel);
  const keep = async rel => {
    const full = join(root, ...rel.split('/'));
    if (!(await stat(full).catch(() => null))?.isFile()) return;
    const copy = join(backup, ...rel.split('/'));
    await mkdir(dirname(copy), { recursive: true });
    await copyFile(full, copy);
  };
  for (const file of files) {
    await keep(file.path);
    const full = join(root, ...file.path.split('/'));
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, gunzipSync(Buffer.from(file.data, 'base64')));
    await chmod(full, file.exec ? 0o755 : 0o644).catch(() => {});
  }
  for (const rel of remove) {
    await keep(rel);
    await rm(join(root, ...rel.split('/')), { force: true });
    // Folders left empty go too.
    for (let dir = dirname(join(root, ...rel.split('/'))); dir.startsWith(root + sep); dir = dirname(dir)) {
      if (await rmdir(dir).then(() => false, () => true)) break;
    }
  }
}
// Old backups go after two weeks.
async function pruneBackups(dir) {
  for (const name of await readdir(dir).catch(() => [])) {
    const info = await stat(join(dir, name)).catch(() => null);
    if (info && Date.now() - info.mtimeMs > 14 * 86_400_000) await rm(join(dir, name), { recursive: true, force: true });
  }
}

// A session file moved to another folder: Pi keys sessions by folder, so the paths in it are rewritten too.
function moveSessionText(text, fromDir, toDir) {
  const escaped = s => JSON.stringify(s).slice(1, -1);
  return text.split(escaped(fromDir)).join(escaped(toDir));
}

module.exports = { manifest, plan, readBatch, batches, applyBatch, pruneBackups, safeRel, moveSessionText, writeFile, mkdir };
