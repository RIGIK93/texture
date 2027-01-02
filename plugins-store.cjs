// Reads external plugin folders from <dataDir>/plugins/<id>/ for Texture's plugin loader.
// Validates manifests strictly and rejects symlinked plugin assets (no path traversal or symlink escape).
const { join, resolve, sep, basename } = require('node:path');
const { homedir, tmpdir } = require('node:os');
const { constants } = require('node:fs');
const { cp, mkdir, mkdtemp, open, readdir, realpath, rm, stat, symlink, lstat, unlink } = require('node:fs/promises');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { API_VERSION, isKnownCapability } = require('./plugins.js');

const runFile = promisify(execFile);

function parseGitHubSource(raw) {
  const text = raw.trim().replace(/\/+$/, '');
  const https = /^https:\/\/github\.com\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?(?:\/tree\/([^/]+)(?:\/(.+))?)?$/i.exec(text);
  if (https) {
    return {
      repoUrl: `https://github.com/${https[1]}/${https[2]}.git`,
      ref: https[3] || null,
      subdir: https[4] || '',
    };
  }
  const ssh = /^git@github\.com:([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?$/i.exec(text);
  if (ssh) {
    return {
      repoUrl: `git@github.com:${ssh[1]}/${ssh[2]}.git`,
      ref: null,
      subdir: '',
    };
  }
  return null;
}

const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const SUB_ID_PATTERN = /^[a-z0-9][a-z0-9._:-]{0,95}$/i;
const METHOD_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/;
const MAIN_LIMIT = 2 * 1024 * 1024;
const STYLE_LIMIT = 512 * 1024;
const VALID_PLATFORMS = new Set(['desktop', 'web']);
const VALID_PLACEMENTS = new Set(['main', 'side', 'window', 'either']);
const ALLOWED_MANIFEST_KEYS = new Set([
  'id', 'name', 'version', 'description', 'apiVersion', 'main', 'style',
  'platforms', 'capabilities', 'sandbox', 'buffers', 'actions',
]);

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function inside(dir, rel) {
  if (typeof rel !== 'string' || !rel || rel.includes('\0') || rel.startsWith('/') || rel.startsWith('\\')) return null;
  const root = resolve(dir);
  const full = resolve(root, rel);
  return full.startsWith(root + sep) ? full : null;
}

// Resolves a relative file inside a plugin directory, rejecting symlinks and escapes via realpath.
async function insideReal(dir, rel) {
  const full = inside(dir, rel);
  if (!full) return null;
  const realRoot = await realpath(dir).catch(() => null);
  if (!realRoot) return null;
  const linkInfo = await lstat(full).catch(() => null);
  if (!linkInfo) throw Error(`File not found: ${rel}`);
  if (linkInfo.isSymbolicLink()) throw Error(`Symlinked plugin asset is not allowed: "${rel}"`);
  if (!linkInfo.isFile()) throw Error(`Not a regular file: "${rel}"`);
  // Verify no intermediate directory component between dir and full is a symlink escaping realRoot.
  const realFull = await realpath(full).catch(() => null);
  if (!realFull || !realFull.startsWith(realRoot + sep)) {
    throw Error(`Plugin asset escapes plugin folder: "${rel}"`);
  }
  return realFull;
}

async function readCapped(path, limit) {
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const handle = await open(path, flags);
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw Error('Not a regular file');
    if (info.size > limit) throw Error(`File exceeds ${Math.round(limit / 1024)} KB limit`);
    return await handle.readFile({ encoding: 'utf8' });
  } finally {
    await handle.close();
  }
}

function validateStringArray(value, label) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
    throw Error(`${label} must be an array of strings`);
  }
  return value.map(item => item.trim()).filter(Boolean);
}

function normalizeBuffers(raw) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw Error('manifest "buffers" must be an array');
  const seen = new Set();
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (!isPlainObject(entry)) throw Error(`buffers[${i}] must be an object`);
    if (typeof entry.id !== 'string' || !SUB_ID_PATTERN.test(entry.id.trim())) {
      throw Error(`buffers[${i}] requires a valid string "id"`);
    }
    const id = entry.id.trim();
    if (seen.has(id)) throw Error(`Duplicate buffer id "${id}" in manifest`);
    seen.add(id);
    if (typeof entry.title !== 'string' || !entry.title.trim()) {
      throw Error(`buffers[${i}] ("${id}") requires a non-empty string "title"`);
    }
    const placement = entry.placement === undefined ? 'side' : entry.placement;
    if (typeof placement !== 'string' || !VALID_PLACEMENTS.has(placement)) {
      throw Error(`buffers[${i}] ("${id}") has invalid placement "${String(placement)}"`);
    }
    if (entry.priority !== undefined && (typeof entry.priority !== 'number' || !Number.isFinite(entry.priority))) {
      throw Error(`buffers[${i}] ("${id}") "priority" must be a finite number`);
    }
    let match = undefined;
    if (entry.match !== undefined) {
      if (!isPlainObject(entry.match)) throw Error(`buffers[${i}] ("${id}") "match" must be an object`);
      match = {};
      if (entry.match.extensions !== undefined) match.extensions = validateStringArray(entry.match.extensions, `buffers[${i}].match.extensions`);
      if (entry.match.types !== undefined) match.types = validateStringArray(entry.match.types, `buffers[${i}].match.types`);
    }
    let methods = undefined;
    if (entry.methods !== undefined) {
      if (!isPlainObject(entry.methods)) throw Error(`buffers[${i}] ("${id}") "methods" must be an object`);
      methods = {};
      for (const [name, spec] of Object.entries(entry.methods)) {
        if (!METHOD_PATTERN.test(name)) throw Error(`buffers[${i}].methods has invalid method name "${name}"`);
        if (!isPlainObject(spec)) throw Error(`buffers[${i}].methods["${name}"] must be an object`);
        if (spec.description !== undefined && typeof spec.description !== 'string') {
          throw Error(`buffers[${i}].methods["${name}"].description must be a string`);
        }
        if (spec.input !== undefined && !isPlainObject(spec.input)) {
          throw Error(`buffers[${i}].methods["${name}"].input must be an object`);
        }
        methods[name] = {
          description: spec.description ?? '',
          input: spec.input ?? {},
        };
      }
    }
    out.push({
      id,
      title: entry.title.trim().slice(0, 80),
      description: typeof entry.description === 'string' ? entry.description.trim().slice(0, 200) : '',
      keywords: validateStringArray(entry.keywords, `buffers[${i}].keywords`),
      aliases: validateStringArray(entry.aliases, `buffers[${i}].aliases`),
      accepts: validateStringArray(entry.accepts, `buffers[${i}].accepts`),
      placement,
      priority: entry.priority ?? 0,
      ...(match ? { match } : {}),
      ...(methods ? { methods } : {}),
    });
  }
  return out;
}

function normalizeActions(raw) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw Error('manifest "actions" must be an array');
  const seen = new Set();
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (!isPlainObject(entry)) throw Error(`actions[${i}] must be an object`);
    if (typeof entry.id !== 'string' || !SUB_ID_PATTERN.test(entry.id.trim())) {
      throw Error(`actions[${i}] requires a valid string "id"`);
    }
    const id = entry.id.trim();
    if (seen.has(id)) throw Error(`Duplicate action id "${id}" in manifest`);
    seen.add(id);
    if (typeof entry.title !== 'string' || !entry.title.trim()) {
      throw Error(`actions[${i}] ("${id}") requires a non-empty string "title"`);
    }
    if (entry.buffer !== undefined && (typeof entry.buffer !== 'string' || !entry.buffer.trim())) {
      throw Error(`actions[${i}] ("${id}") "buffer" must be a non-empty string`);
    }
    out.push({
      id,
      title: entry.title.trim().slice(0, 80),
      description: typeof entry.description === 'string' ? entry.description.trim().slice(0, 200) : '',
      keywords: validateStringArray(entry.keywords, `actions[${i}].keywords`),
      aliases: validateStringArray(entry.aliases, `actions[${i}].aliases`),
      accepts: validateStringArray(entry.accepts, `actions[${i}].accepts`),
      ...(entry.buffer ? { buffer: entry.buffer.trim() } : {}),
    });
  }
  return out;
}

function normalizeManifest(raw, folderName) {
  if (!isPlainObject(raw)) throw Error('manifest.json must be a JSON object');
  for (const key of Object.keys(raw)) {
    if (!ALLOWED_MANIFEST_KEYS.has(key)) {
      throw Error(`Unknown manifest field "${key}"`);
    }
  }
  if (raw.apiVersion !== undefined) {
    if (!Number.isInteger(raw.apiVersion) || raw.apiVersion !== API_VERSION) {
      throw Error(`Unsupported plugin apiVersion "${String(raw.apiVersion)}" (expected ${API_VERSION})`);
    }
  }
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : folderName;
  if (!ID_PATTERN.test(id)) throw Error(`Invalid plugin id "${id}"`);
  if (typeof raw.name !== 'string' || !raw.name.trim()) throw Error('manifest.json requires a non-empty "name"');
  if (typeof raw.main !== 'string' || !raw.main.trim()) throw Error('manifest.json requires a "main" script path');
  if (raw.style !== undefined && raw.style !== null && (typeof raw.style !== 'string' || !raw.style.trim())) {
    throw Error('manifest "style" must be a non-empty string path');
  }
  const platforms = raw.platforms === undefined
    ? ['desktop', 'web']
    : validateStringArray(raw.platforms, 'manifest "platforms"');
  for (const p of platforms) {
    if (!VALID_PLATFORMS.has(p)) throw Error(`Invalid platform "${p}" (expected "desktop" or "web")`);
  }
  let capabilities = [];
  if (raw.capabilities !== undefined) {
    if (!Array.isArray(raw.capabilities)) throw Error('manifest "capabilities" must be an array of strings');
    const seen = new Set();
    for (const entry of raw.capabilities) {
      if (typeof entry !== 'string') throw Error('manifest "capabilities" must contain only strings');
      const cap = entry.trim();
      if (!isKnownCapability(cap)) throw Error(`Unknown capability "${cap}"`);
      if (!seen.has(cap)) {
        seen.add(cap);
        capabilities.push(cap);
      }
    }
  }
  return {
    id,
    name: raw.name.trim().slice(0, 80),
    version: typeof raw.version === 'string' ? raw.version.trim().slice(0, 40) : '0.0.0',
    apiVersion: raw.apiVersion ?? API_VERSION,
    description: typeof raw.description === 'string' ? raw.description.trim().slice(0, 200) : '',
    main: raw.main.trim(),
    style: typeof raw.style === 'string' && raw.style.trim() ? raw.style.trim() : null,
    platforms: platforms.length ? platforms : ['desktop', 'web'],
    capabilities,
    // Sandboxed iframe + postMessage bridge is the default for safety and strict CSP compatibility.
    sandbox: raw.sandbox !== false,
    buffers: normalizeBuffers(raw.buffers),
    actions: normalizeActions(raw.actions),
  };
}

function createPluginStore({ dataDir }) {
  const dir = join(dataDir, 'plugins');

  async function list({ platform = null } = {}) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return { dir, plugins: [], errors: [] };
    }
    const plugins = [];
    const errors = [];
    const seen = new Set();

    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const folder = join(dir, entry.name);
      // Local dev installs symlink the plugin folder itself; individual files inside must never be symlinks.
      if (!entry.isDirectory()) {
        if (!entry.isSymbolicLink()) continue;
        const targetInfo = await stat(folder).catch(() => null);
        if (!targetInfo?.isDirectory()) continue;
      }
      try {
        const manifestPath = await insideReal(folder, 'manifest.json');
        if (!manifestPath) throw Error('Invalid manifest path');
        const manifestText = await readCapped(manifestPath, 128 * 1024);
        const manifest = normalizeManifest(JSON.parse(manifestText), entry.name);
        if (seen.has(manifest.id)) throw Error(`Duplicate plugin id "${manifest.id}"`);
        if (platform && !manifest.platforms.includes(platform)) continue;

        const mainPath = await insideReal(folder, manifest.main);
        if (!mainPath) throw Error(`Invalid main path "${manifest.main}"`);
        const code = await readCapped(mainPath, MAIN_LIMIT);

        let css = '';
        if (manifest.style) {
          const stylePath = await insideReal(folder, manifest.style);
          if (!stylePath) throw Error(`Invalid style path "${manifest.style}"`);
          css = await readCapped(stylePath, STYLE_LIMIT);
        }

        seen.add(manifest.id);
        plugins.push({ ...manifest, folder, code, css });
      } catch (err) {
        errors.push({ folder: entry.name, message: err.message ?? String(err) });
      }
    }

    plugins.sort((a, b) => a.name.localeCompare(b.name));
    return { dir, plugins, errors };
  }

  async function installFromDir(target, { copy = false, fallbackName = null } = {}) {
    const info = await stat(target).catch(() => null);
    if (!info?.isDirectory()) throw Error(`Folder not found: ${target}`);
    const manifestPath = await insideReal(target, 'manifest.json');
    if (!manifestPath) throw Error('Invalid manifest path');
    const manifestText = await readCapped(manifestPath, 128 * 1024);
    const manifest = normalizeManifest(JSON.parse(manifestText), fallbackName || basename(target));
    const mainPath = await insideReal(target, manifest.main);
    if (!mainPath) throw Error(`Invalid main path "${manifest.main}"`);
    if (manifest.style) {
      const stylePath = await insideReal(target, manifest.style);
      if (!stylePath) throw Error(`Invalid style path "${manifest.style}"`);
    }
    await mkdir(dir, { recursive: true });
    const dest = join(dir, manifest.id);
    const existing = await lstat(dest).catch(() => null);
    if (existing) throw Error(`Plugin "${manifest.id}" is already installed.`);
    if (copy) await cp(target, dest, { recursive: true, filter: p => !p.split(sep).includes('.git') });
    else await symlink(target, dest, 'dir');

    return {
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      capabilities: manifest.capabilities,
      path: dest,
      target,
    };
  }

  async function install(sourcePath) {
    if (typeof sourcePath !== 'string' || !sourcePath.trim()) throw Error('Enter a GitHub URL or choose a plugin folder.');
    const gh = parseGitHubSource(sourcePath);
    if (gh) {
      const temp = await mkdtemp(join(tmpdir(), 'texture-plugin-'));
      try {
        const args = ['clone', '--depth', '1'];
        if (gh.ref) args.push('--branch', gh.ref);
        args.push(gh.repoUrl, temp);
        await runFile('git', args, { timeout: 60_000 });
        const target = gh.subdir ? inside(temp, gh.subdir) : temp;
        if (!target) throw Error(`Invalid subdirectory "${gh.subdir}"`);
        const realTemp = await realpath(temp);
        const realTarget = await realpath(target).catch(() => null);
        if (!realTarget || (realTarget !== realTemp && !realTarget.startsWith(realTemp + sep))) {
          throw Error(`Subdirectory escapes repository: "${gh.subdir}"`);
        }
        return await installFromDir(realTarget, {
          copy: true,
          fallbackName: gh.subdir ? basename(gh.subdir) : basename(gh.repoUrl, '.git'),
        });
      } finally {
        await rm(temp, { recursive: true, force: true }).catch(() => {});
      }
    }
    const raw = sourcePath.trim().replace(/^~(?=\/|$)/, homedir());
    return installFromDir(resolve(raw), { copy: false });
  }

  async function remove(id) {
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw Error(`Invalid plugin id "${id}"`);
    const dest = join(dir, id);
    const existing = await lstat(dest).catch(() => null);
    if (!existing) throw Error(`Plugin "${id}" is not installed.`);
    if (existing.isSymbolicLink()) await unlink(dest);
    else await rm(dest, { recursive: true, force: true });
    return { id, removed: true };
  }

  return { dir, list, install, remove };
}

module.exports = { createPluginStore, normalizeManifest, inside, insideReal, parseGitHubSource };
