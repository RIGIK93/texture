// Tests for plugins.js: buffer lifecycle, Rex-style open() routing, overrides, structured methods, actions, events, error isolation, and promptPicker bridge.
const assert = require('node:assert/strict');
const { create, extensionOf } = require('../plugins.js');

(async () => {
  const errors = [];
  const events = [];
  const mounted = [];
  const unmounted = [];
  const fallbackCalls = [];
  const chatSent = [];

  const host = create({
    onError: (err, context) => errors.push({ context, message: err.message }),
    mountHost: (def, info) => {
      if (def.selfMounted) return null;
      const handle = { container: { id: def.id }, placement: info.placement };
      mounted.push({ id: def.id, placement: info.placement });
      return handle;
    },
    unmountHost: (def) => unmounted.push(def.id),
    fallbackOpen: (item, opts) => {
      fallbackCalls.push({ item, opts });
      return { fallback: true, item };
    },
    sendToChat: (item) => {
      chatSent.push(item);
      return { sent: true };
    },
  });

  // extensionOf helper
  assert.equal(extensionOf('data/cities.CSV'), 'csv');
  assert.equal(extensionOf('docs/readme.md?v=1'), 'md');
  assert.equal(extensionOf('.gitignore'), '');
  assert.equal(extensionOf('Makefile'), '');

  // Events + unsubscribe
  const offOpen = host.on('buffer:open', e => events.push(['open', e.id, e.placement]));
  const offClose = host.on('buffer:close', e => events.push(['close', e.id]));

  // Register a CSV viewer buffer with match, priority, getContext, onContext, cleanup, and a Pi-callable method.
  let csvCurrent = null;
  let csvCleaned = false;
  const unregisterCsv = host.registerBuffer({
    id: 'csv-viewer',
    title: 'CSV Viewer',
    description: 'Inspect CSV and TSV files',
    keywords: ['table', 'spreadsheet', 'data'],
    placement: 'side',
    accepts: ['file'],
    match: item => item.type === 'file' && /^(csv|tsv)$/.test(extensionOf(item.path)),
    priority: 10,
    mount: () => () => { csvCleaned = true; },
    getContext: () => csvCurrent,
    onContext: item => { csvCurrent = item; },
    methods: {
      selected_file: {
        description: 'Return metadata for the open CSV file',
        call: () => csvCurrent ? { path: csvCurrent.path, device: csvCurrent.device ?? 'local' } : null,
      },
    },
  });

  // Lower-priority generic text viewer that also matches csv.
  host.registerBuffer({
    id: 'raw-viewer',
    title: 'Raw Viewer',
    placement: 'side',
    accepts: ['file'],
    match: item => item.type === 'file' && extensionOf(item.path) === 'csv',
    priority: 1,
  });

  // Buggy matcher must not break host.open().
  host.registerBuffer({
    id: 'broken-matcher',
    title: 'Broken',
    placement: 'side',
    match: () => { throw Error('boom in match'); },
    priority: 999,
  });

  // Rex-style open() picks highest-priority matching buffer (csv-viewer).
  const csvItem = { type: 'file', path: 'data/cities.csv', device: 'laptop' };
  const opened = host.open(csvItem);
  assert.deepEqual(opened, { id: 'csv-viewer', placement: 'side', context: csvItem });
  assert.ok(errors.some(e => e.context === 'buffer.match:broken-matcher'));
  assert.deepEqual(mounted, [{ id: 'csv-viewer', placement: 'side' }]);
  assert.deepEqual(events, [['open', 'csv-viewer', 'side']]);

  // listBuffers() + callBuffer() expose structured RPC metadata and results.
  const listed = host.listBuffers({ openOnly: true });
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, 'csv-viewer');
  assert.deepEqual(listed[0].context, csvItem);
  assert.equal(listed[0].methods[0].name, 'selected_file');
  assert.deepEqual(await host.callBuffer('csv-viewer', 'selected_file'), { path: 'data/cities.csv', device: 'laptop' });

  // Re-opening with a new file reuses the instance and updates context without remounting.
  const secondCsv = { type: 'file', path: 'data/big.csv' };
  host.open(secondCsv, { target: 'window' });
  assert.equal(mounted.length, 1);
  assert.equal(host.getBuffer('csv-viewer').placement, 'window');
  assert.deepEqual(host.getBuffer('csv-viewer').context, secondCsv);

  // User override forces raw-viewer over csv-viewer.
  host.setOpenOverride('.csv', 'raw-viewer');
  assert.equal(host.matchBuffers(csvItem)[0].id, 'raw-viewer');
  host.clearOpenOverride('csv');
  assert.equal(host.matchBuffers(csvItem)[0].id, 'csv-viewer');

  // Unmatched item delegates cleanly to fallbackOpen().
  const pdfItem = { type: 'file', path: 'docs/report.pdf' };
  assert.deepEqual(host.open(pdfItem, { target: 'main' }), { fallback: true, item: pdfItem });
  assert.equal(fallbackCalls.length, 1);

  // Actions + actionsFor() + sendContext().
  let attached = null;
  const unregisterAction = host.registerAction({
    id: 'chat:attach',
    title: 'Attach to chat',
    description: 'Send item to active prompt',
    keywords: ['send', 'include'],
    accepts: ['file', 'selection', 'text'],
    run: item => { attached = item; host.sendContext(item); },
  });
  const forCsv = host.actionsFor(csvItem);
  assert.ok(forCsv.some(a => a.kind === 'action' && a.id === 'chat:attach'));
  assert.ok(forCsv.some(a => a.kind === 'buffer' && a.id === 'csv-viewer'));
  assert.ok(forCsv.some(a => a.kind === 'buffer' && a.id === 'raw-viewer'));
  await host.runAction('chat:attach', csvItem);
  assert.deepEqual(attached, csvItem);
  assert.deepEqual(chatSent, [csvItem]);

  // Error isolation on action run and event listener.
  host.registerAction({ id: 'bad:action', title: 'Bad', run: () => { throw Error('action failed'); } });
  assert.equal(await host.runAction('bad:action'), null);
  assert.ok(errors.some(e => e.context === 'action.run:bad:action'));
  // runAction enforces accepts when an item is passed.
  await assert.rejects(() => host.runAction('chat:attach', { type: 'url', url: 'https://example.com' }), /does not accept item type "url"/);

  // promptPicker integration registers buffer and action sources.
  const registeredSources = new Map();
  const fakePicker = {
    registerCommandSource: (id, fn) => {
      registeredSources.set(id, fn);
      return () => registeredSources.delete(id);
    },
  };
  const detach = host.attachPromptPicker(fakePicker);
  assert.ok(registeredSources.has('plugins:buffers'));
  assert.ok(registeredSources.has('plugins:actions'));
  assert.ok(registeredSources.get('plugins:buffers')().some(c => c.name === 'csv-viewer'));
  assert.ok(registeredSources.get('plugins:actions')().some(c => c.name === 'chat-attach'));
  assert.equal(host.runSlashCommand('csv-viewer'), true);
  assert.equal(host.runSlashCommand('chat-attach', 'hello'), true);
  assert.deepEqual(attached, { type: 'text', text: 'hello' });
  assert.equal(host.runSlashCommand('nonexistent'), false);
  detach();
  assert.equal(registeredSources.size, 0);

  // runSlashCommand routes /<buffer> and /<action> and infers resource type from accepts.
  let scheduledFolder = null;
  host.registerBuffer({
    id: 'scheduled',
    title: 'Scheduled',
    placement: 'main',
    accepts: ['folder'],
    onContext: item => { if (item?.type === 'folder') scheduledFolder = item.path; },
  });
  host.registerAction({
    id: 'scheduled:for-folder',
    title: 'Schedule check on folder',
    accepts: ['folder'],
    run: item => host.openBuffer('scheduled', { context: item }),
  });
  assert.equal(host.runSlashCommand('scheduled-for-folder', '~/code'), true);
  assert.equal(scheduledFolder, '~/code');
  scheduledFolder = null;
  assert.equal(host.runSlashCommand('scheduled', '/tmp/proj'), true);
  assert.equal(scheduledFolder, '/tmp/proj');
  assert.equal(host.runSlashCommand('does-not-exist'), false);

  // Scoped plugin lifecycle: registerPlugin / unloadPlugin / listPlugins / matcherFromManifest / buildSandboxHTML.
  let pluginEventFired = 0;
  host.registerPlugin({ id: 'demo', name: 'Demo Plugin', version: '0.2.0' }, scoped => {
    scoped.registerBuffer({ id: 'view', title: 'Demo View', placement: 'side' });
    scoped.registerAction({ id: 'ping', title: 'Ping', run: () => 'pong' });
    scoped.on('demo:evt', () => { pluginEventFired++; });
  });
  assert.ok(host.getBuffer('demo:view'));
  assert.equal(host.listPlugins().length, 1);
  host.emit('demo:evt');
  assert.equal(pluginEventFired, 1);
  host.openBuffer('demo:view');
  assert.equal(host.unloadPlugin('demo'), true);
  assert.equal(host.getBuffer('demo:view'), null);
  host.emit('demo:evt');
  assert.equal(pluginEventFired, 1); // listener cleanly removed on unload

  const csvMatcher = host.matcherFromManifest({ extensions: ['.csv', 'tsv'] });
  assert.equal(csvMatcher({ type: 'file', path: 'a/b.CSV' }), true);
  assert.equal(csvMatcher({ type: 'file', path: 'a/b.pdf' }), false);
  const html = host.buildSandboxHTML(
    { id: 'demo', code: 'console.log(1)', css: 'body{color:red}', capabilities: ['browser-view'] },
    { bufferId: 'demo:view', themeCss: ':root{--paper:#111}' }
  );
  assert.ok(html.includes('id="texture-theme"') && html.includes(':root{--paper:#111}'));
  assert.ok(html.includes('<script data-texture-lib="lucide"></script>'));
  assert.ok(html.includes('window.texturePlugin') && html.includes('storage:') && html.includes('methods: {}'));
  assert.ok(html.includes('apiVersion: 1'));
  assert.ok(html.includes('onEvent:') && html.includes('"browser-view"'));
  assert.ok(html.includes("data.kind === 'call'") && html.includes("data.kind === 'theme'") && html.includes("data.kind === 'event'"));
  assert.ok(html.includes('console.log(1)') && html.includes('body{color:red}'));
  // Truthful ready handshake: __ready() runs in a trailing <script> AFTER the plugin code executes.
  assert.ok(html.indexOf('console.log(1)') < html.indexOf('<script>window.texturePlugin.__ready();</script>'));

  // Capability registry, request/event gating, event namespacing, and action scoping.
  assert.equal(host.API_VERSION, 1);
  assert.equal(host.isKnownCapability('browser-view'), true);
  assert.equal(host.isKnownCapability('chat-context'), true);
  assert.equal(host.isKnownCapability('chats-read'), true);
  assert.equal(host.isKnownCapability('chats-write'), true);
  assert.equal(host.isKnownCapability('host-open'), true);
  assert.equal(host.isKnownCapability('host-actions'), true);
  assert.equal(host.isKnownCapability('nonexistent'), false);
  assert.equal(host.requiredCapabilityForRequest('browser.open'), 'browser-view');
  assert.equal(host.requiredCapabilityForRequest('browser.go'), 'browser-view');
  assert.equal(host.requiredCapabilityForRequest('browser.place'), 'browser-view');
  assert.equal(host.requiredCapabilityForRequest('browser.close'), 'browser-view');
  assert.equal(host.requiredCapabilityForRequest('browser.openExternal'), 'browser-view');
  assert.equal(host.requiredCapabilityForRequest('chats.list'), 'chats-read');
  assert.equal(host.requiredCapabilityForRequest('chats.active'), 'chats-read');
  assert.equal(host.requiredCapabilityForRequest('chats.open'), 'chats-read');
  assert.equal(host.requiredCapabilityForRequest('chats.openArtifact'), 'chats-read');
  assert.equal(host.requiredCapabilityForRequest('chats.rename'), 'chats-write');
  assert.equal(host.requiredCapabilityForRequest('storage.get'), null);
  assert.equal(host.requiredCapabilityForEvent('browser:state'), 'browser-view');
  assert.equal(host.requiredCapabilityForEvent('chat:active'), 'chats-read');
  assert.equal(host.requiredCapabilityForEvent('other:event'), null);
  assert.doesNotThrow(() => host.assertCapability({ id: 'ok', capabilities: ['browser-view'] }, 'browser-view'));
  assert.throws(() => host.assertCapability({ id: 'nope', capabilities: [] }, 'browser-view'), /browser-view/);
  assert.throws(() => host.assertCapability({ id: 'nope' }, 'browser-view'), /browser-view/);
  assert.equal(host.canEmitEvent({ pluginId: 'demo' }, 'demo:updated'), true);
  assert.equal(host.canEmitEvent({ pluginId: 'demo' }, 'demo2:updated'), false);
  assert.equal(host.canEmitEvent({ pluginId: 'demo' }, 'buffer:open'), false);
  assert.equal(host.canEmitEvent({ pluginId: 'demo' }, 'browser:state'), false);
  assert.equal(host.canRunAction({ pluginId: 'demo', capabilities: [] }, 'demo:ping'), true);
  assert.equal(host.canRunAction({ pluginId: 'demo', capabilities: [] }, 'chat:attach'), false);
  assert.equal(host.canRunAction({ pluginId: 'demo', capabilities: ['host-actions'] }, 'chat:attach'), true);

  // Setup failure: partial registrations are rolled back, plugin is marked disabled with error, plugin:error emitted.
  const pluginErrors = [];
  const offPluginErr = host.on('plugin:error', e => pluginErrors.push(e));
  let partialDisposed = false;
  host.registerPlugin({ id: 'broken', name: 'Broken Plugin', version: '0.1.0' }, scoped => {
    scoped.registerBuffer({ id: 'half', title: 'Half Buffer', placement: 'side' });
    scoped.on('broken:evt', () => {});
    scoped.on('test:partial', () => {});
    throw Error('boom during setup');
  });
  const brokenInfo = host.listPlugins().find(p => p.id === 'broken');
  assert.equal(brokenInfo.enabled, false);
  assert.equal(brokenInfo.error, 'boom during setup');
  assert.equal(host.getBuffer('broken:half'), null);
  assert.equal(pluginErrors.length, 1);
  assert.equal(pluginErrors[0].id, 'broken');
  // Re-registering/unloading clears the error entry.
  assert.equal(host.setPluginEnabled('broken', false), false);
  assert.equal(host.listPlugins().find(p => p.id === 'broken').error, null);
  offPluginErr();
  // Clean up via unregister returned by registerPlugin
  host.registerPlugin({ id: 'broken-dispose', name: 'Broken Dispose', version: '0.1.0' }, () => {
    return () => { partialDisposed = true; };
  });
  assert.equal(host.unloadPlugin('broken-dispose'), true);
  assert.equal(partialDisposed, true);

  // Buffer & action slash aliases: normalized, deduplicated, exposed in picker and runnable via runSlashCommand.
  let aliasContext = null;
  const offAliasBuf = host.registerBuffer({
    id: 'notes:pad',
    title: 'Notes',
    placement: 'side',
    accepts: ['text'],
    aliases: ['/notes', 'pad', 'bad alias', 'notes'],
    onContext: item => { aliasContext = item; },
  });
  let aliasActionArg = null;
  const offAliasAct = host.registerAction({
    id: 'notes:quick',
    title: 'Quick note',
    accepts: ['text'],
    aliases: ['/qn', 'qn'],
    run: item => { aliasActionArg = item; },
  });
  assert.deepEqual(host.getBuffer('notes:pad').aliases, ['notes', 'pad']);
  const aliasPickerSources = new Map();
  const detachAliasPicker = host.attachPromptPicker({
    registerCommandSource: (id, fn) => {
      aliasPickerSources.set(id, fn);
      return () => aliasPickerSources.delete(id);
    },
  });
  const bufCmds = aliasPickerSources.get('plugins:buffers')().map(c => c.name);
  assert.ok(bufCmds.includes('notes-pad') && bufCmds.includes('notes') && bufCmds.includes('pad'));
  assert.ok(!bufCmds.includes('bad alias'));
  const actCmds = aliasPickerSources.get('plugins:actions')().map(c => c.name);
  assert.ok(actCmds.includes('notes-quick') && actCmds.includes('qn'));
  assert.equal(host.runSlashCommand('notes', 'buy milk'), true);
  assert.deepEqual(aliasContext, { type: 'text', text: 'buy milk' });
  assert.equal(host.runSlashCommand('qn', 'call sam'), true);
  assert.deepEqual(aliasActionArg, { type: 'text', text: 'call sam' });
  detachAliasPicker();
  offAliasBuf();
  offAliasAct();

  // selfMounted buffers bypass mountHost while keeping full lifecycle and event-bus isolation.
  const mountedBefore = mounted.length;
  let selfMountedState = null;
  let selfMountedCleaned = false;
  host.registerPlugin({ id: 'browser', name: 'Browser', version: '1.0.0', sandbox: false }, scoped => {
    scoped.on('browser:state', s => { selfMountedState = s; });
    scoped.registerBuffer({
      id: 'pane',
      title: 'Browser',
      aliases: ['browser', 'web'],
      source: 'texture',
      placement: 'side',
      selfMounted: true,
      accepts: ['url'],
      match: item => item.type === 'url' && /^https?:\/\//i.test(item.url),
      mount: () => () => { selfMountedCleaned = true; },
    });
  });
  host.open({ type: 'url', url: 'http://localhost:3000' });
  assert.equal(mounted.length, mountedBefore);
  assert.equal(host.getBuffer('browser:pane').open, true);
  assert.deepEqual(host.getBuffer('browser:pane').aliases, ['browser', 'web']);
  host.emit('browser:state', { open: true, url: 'http://localhost:3000' });
  assert.deepEqual(selfMountedState, { open: true, url: 'http://localhost:3000' });
  assert.equal(host.unloadPlugin('browser'), true);
  assert.equal(selfMountedCleaned, true);
  host.emit('browser:state', { open: false });
  assert.deepEqual(selfMountedState, { open: true, url: 'http://localhost:3000' });

  // Close + unregister cleans up properly.
  assert.equal(host.closeBuffer('csv-viewer'), true);
  assert.equal(csvCleaned, true);
  assert.deepEqual(unmounted, ['demo:view', 'notes:pad', 'browser:pane', 'csv-viewer']);
  assert.equal(host.closeBuffer('csv-viewer'), false);

  unregisterCsv();
  unregisterAction();
  offOpen();
  offClose();
  assert.equal(host.getBuffer('csv-viewer'), null);
  assert.equal(host.actionsFor('file').some(a => a.id === 'chat:attach'), false);

  console.log('plugins-test: all assertions passed');
})();
