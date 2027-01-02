// Tests for plugins-store.cjs: manifest validation, path traversal protection, error isolation, and platform filtering.
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createPluginStore, inside, insideReal, normalizeManifest, parseGitHubSource } = require('../plugins-store.cjs');

(async () => {
  // Path containment check prevents traversal.
  assert.ok(inside('/tmp/plug', 'index.js'));
  assert.ok(inside('/tmp/plug', 'sub/ui.css'));
  assert.equal(inside('/tmp/plug', '../secret.js'), null);
  assert.equal(inside('/tmp/plug', '/etc/passwd'), null);
  assert.equal(inside('/tmp/plug', 'a/../../etc/passwd'), null);

  // Missing plugins directory returns empty cleanly.
  const emptyDir = mkdtempSync(join(tmpdir(), 'texture-plugins-empty-'));
  try {
    const store = createPluginStore({ dataDir: emptyDir });
    const res = await store.list();
    assert.deepEqual(res.plugins, []);
    assert.deepEqual(res.errors, []);
  } finally {
    rmSync(emptyDir, { recursive: true, force: true });
  }

  // Valid, web-only, traversal, and broken plugins in one directory.
  const dataDir = mkdtempSync(join(tmpdir(), 'texture-plugins-'));
  try {
    const root = join(dataDir, 'plugins');
    mkdirSync(join(root, 'scratchpad'), { recursive: true });
    writeFileSync(join(root, 'scratchpad', 'manifest.json'), JSON.stringify({
      id: 'scratchpad',
      name: 'Scratchpad',
      version: '1.0.0',
      main: 'index.js',
      style: 'style.css',
      buffers: [{
        id: 'pad',
        title: 'Scratchpad',
        placement: 'side',
        aliases: ['pad'],
        methods: { get_notes: { description: 'List notes', input: {} } },
      }],
    }));
    writeFileSync(join(root, 'scratchpad', 'index.js'), 'document.getElementById("root").textContent = "hi";');
    writeFileSync(join(root, 'scratchpad', 'style.css'), '#root { padding: 8px; }');

    mkdirSync(join(root, 'desktop-only'), { recursive: true });
    writeFileSync(join(root, 'desktop-only', 'manifest.json'), JSON.stringify({
      id: 'desktop-only',
      name: 'Desktop Only',
      main: 'index.js',
      platforms: ['desktop'],
    }));
    writeFileSync(join(root, 'desktop-only', 'index.js'), '');

    mkdirSync(join(root, 'evil'), { recursive: true });
    writeFileSync(join(root, 'evil', 'manifest.json'), JSON.stringify({
      id: 'evil',
      name: 'Evil',
      main: '../../etc/passwd',
    }));

    mkdirSync(join(root, 'broken-json'), { recursive: true });
    writeFileSync(join(root, 'broken-json', 'manifest.json'), '{not json');

    // Symlinked main asset escaping the plugin folder must be rejected.
    const secretFile = join(dataDir, 'secret.txt');
    writeFileSync(secretFile, 'TOP SECRET');
    mkdirSync(join(root, 'symlink-main'), { recursive: true });
    writeFileSync(join(root, 'symlink-main', 'manifest.json'), JSON.stringify({
      id: 'symlink-main',
      name: 'Symlink Main',
      main: 'index.js',
    }));
    symlinkSync(secretFile, join(root, 'symlink-main', 'index.js'));

    // Symlinked subdirectory escaping the plugin folder must be rejected.
    const outsideDir = mkdtempSync(join(tmpdir(), 'texture-outside-'));
    writeFileSync(join(outsideDir, 'escape.js'), 'console.log("pwn")');
    mkdirSync(join(root, 'symlink-dir'), { recursive: true });
    writeFileSync(join(root, 'symlink-dir', 'manifest.json'), JSON.stringify({
      id: 'symlink-dir',
      name: 'Symlink Dir',
      main: 'sub/escape.js',
    }));
    symlinkSync(outsideDir, join(root, 'symlink-dir', 'sub'));

    const store = createPluginStore({ dataDir });

    const desktop = await store.list({ platform: 'desktop' });
    assert.deepEqual(desktop.plugins.map(p => p.id), ['desktop-only', 'scratchpad']);
    assert.equal(desktop.plugins[1].sandbox, true);
    assert.equal(desktop.plugins[1].apiVersion, 1);
    assert.deepEqual(desktop.plugins[1].buffers[0].aliases, ['pad']);
    assert.ok(desktop.plugins[1].buffers[0].methods.get_notes);
    assert.ok(desktop.plugins[1].css.includes('padding: 8px'));
    assert.equal(desktop.errors.length, 4);
    assert.ok(desktop.errors.some(e => e.folder === 'evil' && /Invalid main path/.test(e.message)));
    assert.ok(desktop.errors.some(e => e.folder === 'broken-json'));
    assert.ok(desktop.errors.some(e => e.folder === 'symlink-main' && /Symlinked plugin asset/.test(e.message)));
    assert.ok(desktop.errors.some(e => e.folder === 'symlink-dir' && /escapes plugin folder/.test(e.message)));

    // Symlinked dev plugin folder itself is still supported when its internal files are regular files.
    const devDir = mkdtempSync(join(tmpdir(), 'texture-dev-plugin-'));
    writeFileSync(join(devDir, 'manifest.json'), JSON.stringify({ id: 'dev-linked', name: 'Dev Linked', main: 'index.js' }));
    writeFileSync(join(devDir, 'index.js'), '');
    await store.install(devDir);
    const afterInstall = await store.list({ platform: 'desktop' });
    assert.ok(afterInstall.plugins.some(p => p.id === 'dev-linked'));
    await store.remove('dev-linked');
    rmSync(devDir, { recursive: true, force: true });
    rmSync(outsideDir, { recursive: true, force: true });

    const web = await store.list({ platform: 'web' });
    assert.deepEqual(web.plugins.map(p => p.id), ['scratchpad']);

    // Direct insideReal check rejects symlinks.
    await assert.rejects(() => insideReal(join(root, 'symlink-main'), 'index.js'), /Symlinked/);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }

  // normalizeManifest defaults sandbox to true, apiVersion to 1, and capabilities to [].
  const m = normalizeManifest({ name: 'Demo', main: 'index.js' }, 'demo-folder');
  assert.equal(m.id, 'demo-folder');
  assert.equal(m.apiVersion, 1);
  assert.equal(m.sandbox, true);
  assert.deepEqual(m.capabilities, []);

  // normalizeManifest validates, trims, and deduplicates known capabilities, and rejects unknown ones.
  const capManifest = normalizeManifest({
    name: 'Browser Demo',
    main: 'index.js',
    apiVersion: 1,
    capabilities: [' browser-view ', 'browser-view', 'chat-context'],
  }, 'browser-demo');
  assert.deepEqual(capManifest.capabilities, ['browser-view', 'chat-context']);
  assert.throws(() => normalizeManifest({ name: 'Bad Cap', main: 'index.js', capabilities: ['bad cap!'] }, 'bad'), /Unknown capability/);
  assert.throws(() => normalizeManifest({ name: 'Unknown Cap', main: 'index.js', capabilities: ['fs-root'] }, 'bad'), /Unknown capability/);

  // Strict manifest validation: apiVersion, unknown keys, duplicate buffer/action IDs, bad placement/match/methods.
  assert.throws(() => normalizeManifest({ name: 'V2', main: 'index.js', apiVersion: 2 }, 'v2'), /Unsupported plugin apiVersion/);
  assert.throws(() => normalizeManifest({ name: 'V1str', main: 'index.js', apiVersion: '1' }, 'v1'), /Unsupported plugin apiVersion/);
  assert.throws(() => normalizeManifest({ name: 'Typo', main: 'index.js', capabilties: ['browser-view'] }, 'typo'), /Unknown manifest field "capabilties"/);
  assert.throws(() => normalizeManifest({
    name: 'DupBuf', main: 'index.js',
    buffers: [{ id: 'a', title: 'A' }, { id: 'a', title: 'A2' }],
  }, 'dup'), /Duplicate buffer id "a"/);
  assert.throws(() => normalizeManifest({
    name: 'DupAct', main: 'index.js',
    actions: [{ id: 'x', title: 'X' }, { id: 'x', title: 'X2' }],
  }, 'dup'), /Duplicate action id "x"/);
  assert.throws(() => normalizeManifest({
    name: 'BadPlace', main: 'index.js',
    buffers: [{ id: 'a', title: 'A', placement: 'floating' }],
  }, 'bp'), /invalid placement/);
  assert.throws(() => normalizeManifest({
    name: 'BadMethod', main: 'index.js',
    buffers: [{ id: 'a', title: 'A', methods: { 'bad-name': {} } }],
  }, 'bm'), /invalid method name/);

  // parseGitHubSource supports repo URLs, branch/subdir URLs, and SSH URLs.
  assert.deepEqual(parseGitHubSource('https://github.com/BardofSprites/texture-plugins'), {
    repoUrl: 'https://github.com/BardofSprites/texture-plugins.git', ref: null, subdir: '',
  });
  assert.deepEqual(parseGitHubSource('https://github.com/BardofSprites/texture-plugins/tree/main/plugins/browser'), {
    repoUrl: 'https://github.com/BardofSprites/texture-plugins.git', ref: 'main', subdir: 'plugins/browser',
  });
  assert.deepEqual(parseGitHubSource('git@github.com:BardofSprites/texture-plugins.git'), {
    repoUrl: 'git@github.com:BardofSprites/texture-plugins.git', ref: null, subdir: '',
  });
  assert.equal(parseGitHubSource('~/Repositories/texture-plugins/plugins/browser'), null);

  console.log('plugins-store-test: all assertions passed');
})();
