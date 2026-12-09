// Lists and toggles the user's Pi resources with Pi's own package manager, the same way `pi config` does.
// Run as Node (ELECTRON_RUN_AS_NODE): packages.mjs <pi package dir> list | toggle <json {type, path, enabled}>
import { pathToFileURL } from 'node:url';
import { dirname, join, relative } from 'node:path';
import { homedir } from 'node:os';

const [piDir, command, input] = process.argv.slice(2);
const { DefaultPackageManager, SettingsManager } = await import(pathToFileURL(join(piDir, 'dist', 'index.js')).href);
const agentDir = process.env.PI_CODING_AGENT_DIR || join(homedir(), '.pi', 'agent');
const cwd = homedir();
const types = ['extensions', 'skills', 'prompts'];

// Only personal (user) settings: project settings need project trust, which Texture leaves to Pi.
const settingsManager = SettingsManager.create(cwd, agentDir, { projectTrusted: false });
const manager = new DefaultPackageManager({ cwd, agentDir, settingsManager });
const resolved = await manager.resolve(async () => 'skip');
const user = resource => resource.metadata.scope === 'user';

async function list() {
  return {
    agentDir,
    packages: manager.listConfiguredPackages().filter(pkg => pkg.scope === 'user')
      .map(({ source, filtered, installedPath }) => ({ source, filtered, installedPath })),
    resources: Object.fromEntries(types.map(type => [type, resolved[type].filter(user).map(({ path, enabled, metadata }) => ({
      path, enabled, origin: metadata.origin, source: metadata.source, baseDir: metadata.baseDir,
    }))])),
    failures: (resolved.installFailures ?? []).filter(user).map(({ source, message }) => ({ source, message })),
  };
}

// Writes a +pattern or -pattern for one resource, replacing any earlier one for it.
function setPattern(current, pattern, enabled) {
  const updated = (current ?? []).filter(entry => (/^[!+-]/.test(entry) ? entry.slice(1) : entry) !== pattern);
  updated.push((enabled ? '+' : '-') + pattern);
  return updated;
}

async function toggle({ type, path, enabled }) {
  if (!types.includes(type) || typeof enabled !== 'boolean') throw Error('Invalid resource');
  const item = resolved[type].find(resource => resource.path === path && user(resource));
  if (!item) throw Error('Resource not found: ' + path);
  const settings = settingsManager.getGlobalSettings();
  if (item.metadata.origin === 'top-level') {
    const pattern = item.metadata.source === 'builtin' ? item.path : relative(item.metadata.baseDir ?? agentDir, item.path);
    const updated = setPattern(settings[type], pattern, enabled);
    ({ extensions: () => settingsManager.setExtensionPaths(updated), skills: () => settingsManager.setSkillPaths(updated), prompts: () => settingsManager.setPromptTemplatePaths(updated) })[type]();
  } else {
    const packages = [...(settings.packages ?? [])];
    const index = packages.findIndex(pkg => (typeof pkg === 'string' ? pkg : pkg.source) === item.metadata.source);
    if (index < 0) throw Error('Package not found: ' + item.metadata.source);
    const pkg = typeof packages[index] === 'string' ? { source: packages[index] } : { ...packages[index] };
    pkg[type] = setPattern(pkg[type], relative(item.metadata.baseDir ?? dirname(item.path), item.path), enabled);
    packages[index] = pkg;
    settingsManager.setPackages(packages);
  }
  await settingsManager.flush();
  const errors = settingsManager.drainErrors();
  if (errors.length) throw errors[0].error;
  return { ok: true };
}

try {
  const result = command === 'list' ? await list() : command === 'toggle' ? await toggle(JSON.parse(input)) : null;
  if (!result) throw Error('Unknown command');
  process.stdout.write(JSON.stringify(result));
} catch (error) {
  process.stdout.write(JSON.stringify({ error: error.message }));
}
