// Minimal buffer, interop, and Rex-style routing host for Texture (Phase 2, Step 1).
// Zero build step and zero dependencies: runs identically in Electron, server.cjs, Android WebView, and Node tests.
// Built-in views and third-party plugins share the exact same public contract (no privileged backdoors).
(() => {
  'use strict';

  const API_VERSION = 1;
  const DEFAULT_PLACEMENTS = new Set(['main', 'side', 'window', 'either']);
  const CAPABILITIES = Object.freeze({
    'browser-view': 'Open, navigate, and embed Texture’s browser view and external links.',
    'chat-context': 'Add files, folders, or text snippets to the active prompt composer.',
    'chats-read': 'List saved chats, see the active chat and its generated artifacts, and open them.',
    'chats-write': 'Rename open or saved chats.',
    'host-open': 'Ask Texture to open files, URLs, or matching buffers.',
    'host-actions': 'Run actions registered by Texture or other plugins.',
  });
  const REQUEST_CAPABILITIES = Object.freeze({
    'browser.open': 'browser-view',
    'browser.go': 'browser-view',
    'browser.place': 'browser-view',
    'browser.close': 'browser-view',
    'browser.openExternal': 'browser-view',
    'chats.list': 'chats-read',
    'chats.active': 'chats-read',
    'chats.open': 'chats-read',
    'chats.openArtifact': 'chats-read',
    'chats.rename': 'chats-write',
  });
  const EVENT_CAPABILITIES = Object.freeze({
    'browser:state': 'browser-view',
    'chat:active': 'chats-read',
  });

  function isKnownCapability(cap) {
    return typeof cap === 'string' && Object.hasOwn(CAPABILITIES, cap);
  }

  function requiredCapabilityForRequest(kind) {
    return Object.hasOwn(REQUEST_CAPABILITIES, kind) ? REQUEST_CAPABILITIES[kind] : null;
  }

  function requiredCapabilityForEvent(event) {
    return Object.hasOwn(EVENT_CAPABILITIES, event) ? EVENT_CAPABILITIES[event] : null;
  }

  function assertCapability(meta, capability) {
    if (!capability) return;
    const granted = Array.isArray(meta?.capabilities) ? meta.capabilities : [];
    if (!granted.includes(capability)) {
      throw Error(`Plugin "${meta?.id ?? meta?.pluginId ?? 'unknown'}" does not have the "${capability}" capability.`);
    }
  }

  function canEmitEvent(meta, event) {
    const id = meta?.pluginId ?? meta?.id;
    return typeof id === 'string' && !!id && typeof event === 'string' && event.startsWith(id + ':');
  }

  function canRunAction(meta, actionId) {
    const id = meta?.pluginId ?? meta?.id;
    if (typeof id === 'string' && id && typeof actionId === 'string' && actionId.startsWith(id + ':')) return true;
    const granted = Array.isArray(meta?.capabilities) ? meta.capabilities : [];
    return granted.includes('host-actions');
  }

  function normalizeItem(item) {
    if (!item || typeof item !== 'object' || typeof item.type !== 'string' || !item.type) {
      throw Error('Resource item must be an object with a string "type".');
    }
    return item;
  }

  function extensionOf(path) {
    if (typeof path !== 'string') return '';
    const clean = path.split(/[?#]/)[0];
    const slash = clean.lastIndexOf('/');
    const base = slash === -1 ? clean : clean.slice(slash + 1);
    const dot = base.lastIndexOf('.');
    return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
  }

  function create(options = {}) {
    const {
      onError = (err, context) => console.error('[plugins]', context, err),
      mountHost = null,      // optional: (bufferDef, { placement, context, host }) => { container, cleanup? }
      unmountHost = null,    // optional: (bufferDef, instance) => void
      fallbackOpen = null,   // optional: (item, opts) => result
      sendToChat = null,     // optional: (item) => result
      isPluginDisabled = null, // optional: (pluginId) => boolean
    } = options;

    const buffers = new Map();       // id -> normalized buffer definition
    const openInstances = new Map(); // id -> { id, placement, context, cleanup, handle }
    const actions = new Map();       // id -> normalized action definition
    const listeners = new Map();     // event -> Set<fn>
    const openOverrides = new Map(); // resource type or lowercase extension -> bufferId
    const loadedPlugins = new Map(); // pluginId -> { meta, disposers: [] }
    const pluginRegistry = new Map(); // pluginId -> { meta, setupFn }
    const pluginErrors = new Map(); // pluginId -> error message
    const disabledPlugins = new Set(); // pluginId
    const pickerUnsubscribers = [];

    const safe = (label, fn, fallback = undefined) => {
      try {
        return fn();
      } catch (err) {
        onError(err, label);
        return fallback;
      }
    };

    const safeAsync = async (label, fn, fallback = undefined) => {
      try {
        return await fn();
      } catch (err) {
        onError(err, label);
        return fallback;
      }
    };

    function normalizeAliases(value) {
      if (!Array.isArray(value)) return [];
      const out = [];
      for (const raw of value) {
        if (typeof raw !== 'string') continue;
        const clean = raw.trim().replace(/^\/+/, '');
        if (clean && !/\s/.test(clean) && !out.includes(clean)) out.push(clean);
      }
      return out;
    }

    function emit(event, payload) {
      const set = listeners.get(event);
      if (!set || !set.size) return;
      for (const fn of [...set]) safe('event:' + event, () => fn(payload));
    }

    function on(event, fn) {
      if (typeof event !== 'string' || typeof fn !== 'function') {
        throw Error('on(event, fn) requires a string event and function listener.');
      }
      let set = listeners.get(event);
      if (!set) { set = new Set(); listeners.set(event, set); }
      set.add(fn);
      return () => {
        set.delete(fn);
        if (!set.size) listeners.delete(event);
      };
    }

    function registerBuffer(def) {
      if (!def || typeof def.id !== 'string' || !def.id.trim()) {
        throw Error('Buffer definition requires a non-empty string "id".');
      }
      if (typeof def.title !== 'string' || !def.title.trim()) {
        throw Error(`Buffer "${def.id}" requires a non-empty string "title".`);
      }
      const placement = DEFAULT_PLACEMENTS.has(def.placement) ? def.placement : 'main';
      const entry = {
        id: def.id,
        title: def.title,
        description: def.description ?? `Open ${def.title}`,
        keywords: Array.isArray(def.keywords) ? def.keywords : [],
        source: def.source ?? (def.id.includes(':') ? 'plugin' : 'texture'),
        aliases: normalizeAliases(def.aliases),
        placement,
        selfMounted: !!def.selfMounted,
        accepts: Array.isArray(def.accepts) ? [...def.accepts] : [],
        match: typeof def.match === 'function' ? def.match : null,
        priority: Number.isFinite(def.priority) ? def.priority : 0,
        mount: typeof def.mount === 'function' ? def.mount : null,
        getContext: typeof def.getContext === 'function' ? def.getContext : () => null,
        onContext: typeof def.onContext === 'function' ? def.onContext : null,
        methods: def.methods && typeof def.methods === 'object' ? { ...def.methods } : {},
      };
      buffers.set(entry.id, entry);
      emit('buffer:register', { id: entry.id, title: entry.title });
      return () => {
        if (openInstances.has(entry.id)) closeBuffer(entry.id);
        if (buffers.get(entry.id) === entry) {
          buffers.delete(entry.id);
          emit('buffer:unregister', { id: entry.id });
        }
      };
    }

    function resolvePlacement(def, requested) {
      if (requested && requested !== 'auto' && DEFAULT_PLACEMENTS.has(requested)) return requested;
      return def.placement === 'either' ? 'side' : def.placement;
    }

    function openBuffer(id, opts = {}) {
      const def = buffers.get(id);
      if (!def) throw Error(`Unknown buffer "${id}".`);
      const placement = resolvePlacement(def, opts.placement);
      const context = opts.context !== undefined ? opts.context : undefined;
      let instance = openInstances.get(id);

      if (!instance) {
        let handle = null;
        let container = null;
        let cleanup = null;
        if (mountHost) {
          handle = safe(`mountHost:${id}`, () => mountHost(def, { placement, context, host }));
          container = handle?.container ?? handle ?? null;
        }
        if (def.mount) {
          const ret = safe(`buffer.mount:${id}`, () => def.mount(container, { context, placement, host }));
          if (typeof ret === 'function') cleanup = ret;
        }
        instance = { id, placement, context: context ?? null, handle, cleanup };
        openInstances.set(id, instance);
      } else {
        instance.placement = placement;
        if (context !== undefined) instance.context = context;
      }

      if (context !== undefined && def.onContext) {
        safe(`buffer.onContext:${id}`, () => def.onContext(context, host));
      }

      emit('buffer:open', { id, placement, context: instance.context });
      return { id, placement, context: instance.context };
    }

    function closeBuffer(id) {
      const instance = openInstances.get(id);
      if (!instance) return false;
      const def = buffers.get(id);
      openInstances.delete(id);
      if (instance.cleanup) safe(`buffer.unmount:${id}`, () => instance.cleanup());
      if (unmountHost && def) safe(`unmountHost:${id}`, () => unmountHost(def, instance.handle));
      emit('buffer:close', { id });
      return true;
    }

    function getBuffer(id) {
      const def = buffers.get(id);
      if (!def) return null;
      const instance = openInstances.get(id);
      return {
        id: def.id,
        title: def.title,
        description: def.description,
        placement: instance?.placement ?? def.placement,
        open: !!instance,
        accepts: [...def.accepts],
        aliases: [...def.aliases],
        context: instance ? safe(`buffer.getContext:${id}`, () => def.getContext(), null) : null,
        methods: Object.entries(def.methods).map(([name, m]) => ({
          name,
          description: m?.description ?? '',
          input: m?.input ?? {},
        })),
      };
    }

    function listBuffers({ openOnly = false } = {}) {
      const ids = openOnly ? [...openInstances.keys()] : [...buffers.keys()];
      return ids.map(id => getBuffer(id)).filter(Boolean);
    }

    // Invokes a structured method advertised by a buffer (used by Pi RPC tools like call_buffer).
    async function callBuffer(id, method, args = {}) {
      const def = buffers.get(id);
      if (!def) throw Error(`Unknown buffer "${id}".`);
      const spec = def.methods[method];
      if (!spec || typeof spec.call !== 'function') {
        throw Error(`Buffer "${id}" does not expose method "${method}".`);
      }
      return await spec.call(args, host);
    }

    function setOpenOverride(key, bufferId) {
      const normalized = String(key ?? '').replace(/^\./, '').toLowerCase();
      if (!normalized) throw Error('Override key must be a non-empty type or extension.');
      openOverrides.set(normalized, bufferId);
    }

    function clearOpenOverride(key) {
      openOverrides.delete(String(key ?? '').replace(/^\./, '').toLowerCase());
    }

    // Returns all buffers matching a resource item, ordered by override then priority descending.
    function matchBuffers(item) {
      normalizeItem(item);
      const ext = item.type === 'file' ? extensionOf(item.path) : '';
      const overrideId = (ext && openOverrides.get(ext)) || openOverrides.get(item.type.toLowerCase()) || null;
      const matches = [];
      for (const def of buffers.values()) {
        if (!def.match) continue;
        const ok = safe(`buffer.match:${def.id}`, () => !!def.match(item), false);
        if (!ok) continue;
        matches.push({ def, overridden: def.id === overrideId });
      }
      matches.sort((a, b) => {
        if (a.overridden !== b.overridden) return a.overridden ? -1 : 1;
        return b.def.priority - a.def.priority || a.def.title.localeCompare(b.def.title);
      });
      return matches.map(m => m.def);
    }

    // Rex-style seamless routing: source buffers just call host.open(item) without knowing what viewers exist.
    function open(item, opts = {}) {
      normalizeItem(item);
      const target = opts.target ?? 'auto';
      const [winner] = matchBuffers(item);
      if (winner) {
        return openBuffer(winner.id, { placement: target === 'auto' ? undefined : target, context: item });
      }
      if (fallbackOpen) {
        return safe(`fallbackOpen:${item.type}`, () => fallbackOpen(item, { ...opts, target }), null);
      }
      return null;
    }

    function registerAction(def) {
      if (!def || typeof def.id !== 'string' || !def.id.trim()) {
        throw Error('Action definition requires a non-empty string "id".');
      }
      if (typeof def.title !== 'string' || !def.title.trim()) {
        throw Error(`Action "${def.id}" requires a non-empty string "title".`);
      }
      if (typeof def.run !== 'function') {
        throw Error(`Action "${def.id}" requires a "run" function.`);
      }
      const entry = {
        id: def.id,
        title: def.title,
        description: def.description ?? '',
        keywords: Array.isArray(def.keywords) ? def.keywords : [],
        source: def.source ?? (def.id.includes(':') ? 'plugin' : 'texture'),
        aliases: normalizeAliases(def.aliases),
        accepts: Array.isArray(def.accepts) ? [...def.accepts] : [],
        run: def.run,
      };
      actions.set(entry.id, entry);
      emit('action:register', { id: entry.id, title: entry.title });
      return () => {
        if (actions.get(entry.id) === entry) {
          actions.delete(entry.id);
          emit('action:unregister', { id: entry.id });
        }
      };
    }

    async function runAction(id, item) {
      const entry = actions.get(id);
      if (!entry) throw Error(`Unknown action "${id}".`);
      if (item !== undefined) {
        normalizeItem(item);
        if (entry.accepts.length && !entry.accepts.includes('*') && !entry.accepts.includes(item.type)) {
          throw Error(`Action "${id}" does not accept item type "${item.type}".`);
        }
      }
      return await safeAsync(`action.run:${id}`, () => entry.run(item, host), null);
    }

    // Lists actions accepting a resource item/type, plus matching buffers when passed a full item.
    function actionsFor(itemOrType) {
      const isObj = itemOrType && typeof itemOrType === 'object';
      const type = isObj ? normalizeItem(itemOrType).type : String(itemOrType ?? '');
      const list = [];
      for (const entry of actions.values()) {
        if (!entry.accepts.length || entry.accepts.includes(type) || entry.accepts.includes('*')) {
          list.push({
            kind: 'action',
            id: entry.id,
            title: entry.title,
            description: entry.description,
            source: entry.source,
            run: item => runAction(entry.id, item ?? (isObj ? itemOrType : undefined)),
          });
        }
      }
      if (isObj) {
        for (const def of matchBuffers(itemOrType)) {
          list.push({
            kind: 'buffer',
            id: def.id,
            title: `Open with ${def.title}`,
            description: def.description,
            source: def.source,
            run: item => openBuffer(def.id, { context: item ?? itemOrType }),
          });
        }
      }
      return list;
    }

    function sendContext(item, targetId) {
      normalizeItem(item);
      if (targetId) {
        return openBuffer(targetId, { context: item });
      }
      if (sendToChat) {
        return safe(`sendToChat:${item.type}`, () => sendToChat(item), null);
      }
      emit('context:send', item);
      return null;
    }

    // Bridges buffers and actions directly into Phase 1's "/" fuzzy/semantic prompt picker.
    function attachPromptPicker(picker) {
      detachPromptPicker();
      if (!picker?.registerCommandSource) return () => {};
      const commandEntries = (entry, baseKeywords) => {
        const canonical = entry.id.replace(/:/g, '-');
        return [...new Set([canonical, ...entry.aliases])].map(name => ({
          name,
          description: entry.description || entry.title || `Open ${entry.id}`,
          keywords: name === canonical ? [...baseKeywords, ...(entry.keywords ?? [])] : [canonical, ...baseKeywords, ...(entry.keywords ?? [])],
          source: entry.source,
        }));
      };
      pickerUnsubscribers.push(
        picker.registerCommandSource('plugins:buffers', () =>
          [...buffers.values()].flatMap(b => commandEntries(b, ['open', 'buffer']).map(c => ({ ...c, description: b.description || `Open ${b.title}` })))
        ),
        picker.registerCommandSource('plugins:actions', () =>
          [...actions.values()].flatMap(a => commandEntries(a, []).map(c => ({ ...c, description: a.description || a.title })))
        ),
      );
      return detachPromptPicker;
    }

    function detachPromptPicker() {
      while (pickerUnsubscribers.length) pickerUnsubscribers.pop()();
    }

    function itemFromArgs(accepts, args) {
      if (!args) return undefined;
      if (accepts.length === 1) {
        const only = accepts[0];
        if (only === 'folder' || only === 'file') return { type: only, path: args };
        if (only === 'url') return { type: 'url', url: args };
      }
      return { type: 'text', text: args };
    }

    // Executes a "/" command registered by attachPromptPicker (returns true if handled).
    function runSlashCommand(name, args = '') {
      const slug = String(name ?? '').trim();
      if (!slug) return false;
      const matches = entry => entry.id.replace(/:/g, '-') === slug || entry.aliases.includes(slug);
      for (const b of buffers.values()) {
        if (matches(b)) {
          const item = itemFromArgs(b.accepts, args);
          openBuffer(b.id, item ? { context: item } : undefined);
          return true;
        }
      }
      for (const a of actions.values()) {
        if (matches(a)) {
          runAction(a.id, itemFromArgs(a.accepts, args)).catch(err => onError(err, `runSlashCommand:${a.id}`));
          return true;
        }
      }
      return false;
    }

    // Creates a scoped host that tracks every registration made by a plugin so unloadPlugin() cleans up completely.
    function scopedHost(pluginId) {
      const record = loadedPlugins.get(pluginId);
      const track = dispose => { if (record && typeof dispose === 'function') record.disposers.push(dispose); return dispose; };
      return {
        ...host,
        registerBuffer: def => track(registerBuffer({
          ...def,
          id: def.id.includes(':') ? def.id : `${pluginId}:${def.id}`,
          source: def.source ?? 'plugin',
        })),
        registerAction: def => track(registerAction({
          ...def,
          id: def.id.includes(':') ? def.id : `${pluginId}:${def.id}`,
          source: def.source ?? 'plugin',
        })),
        on: (event, fn) => track(on(event, fn)),
      };
    }

    function unloadPlugin(pluginId) {
      const record = loadedPlugins.get(pluginId);
      if (!record) return false;
      loadedPlugins.delete(pluginId);
      while (record.disposers.length) {
        const dispose = record.disposers.pop();
        safe(`plugin.dispose:${pluginId}`, dispose);
      }
      emit('plugin:unload', { id: pluginId });
      return true;
    }

    function isDisabled(pluginId) {
      return disabledPlugins.has(pluginId) || (typeof isPluginDisabled === 'function' && !!isPluginDisabled(pluginId));
    }

    function activatePlugin(pluginId) {
      const entry = pluginRegistry.get(pluginId);
      if (!entry || loadedPlugins.has(pluginId)) return false;
      pluginErrors.delete(pluginId);
      const record = { meta: { ...entry.meta }, disposers: [] };
      loadedPlugins.set(pluginId, record);
      const scoped = scopedHost(pluginId);
      if (typeof entry.setupFn === 'function') {
        try {
          const cleanup = entry.setupFn(scoped);
          if (typeof cleanup === 'function') record.disposers.push(cleanup);
        } catch (err) {
          const message = err?.message ?? String(err);
          onError(err, `plugin.setup:${pluginId}`);
          loadedPlugins.delete(pluginId);
          while (record.disposers.length) {
            const dispose = record.disposers.pop();
            safe(`plugin.dispose:${pluginId}`, dispose);
          }
          pluginErrors.set(pluginId, message);
          emit('plugin:error', { id: pluginId, name: entry.meta.name ?? pluginId, error: message });
          return false;
        }
      }
      emit('plugin:load', { id: pluginId, name: entry.meta.name ?? pluginId });
      return true;
    }

    function setPluginEnabled(pluginId, enabled) {
      if (enabled) {
        disabledPlugins.delete(pluginId);
        return activatePlugin(pluginId);
      }
      disabledPlugins.add(pluginId);
      pluginErrors.delete(pluginId);
      return unloadPlugin(pluginId);
    }

    function registerPlugin(meta, setupFn) {
      if (!meta || typeof meta.id !== 'string' || !meta.id.trim()) {
        throw Error('Plugin metadata requires a non-empty string "id".');
      }
      if (loadedPlugins.has(meta.id)) unloadPlugin(meta.id);
      pluginErrors.delete(meta.id);
      pluginRegistry.set(meta.id, { meta: { ...meta }, setupFn });
      if (!isDisabled(meta.id)) activatePlugin(meta.id);
      return () => {
        pluginRegistry.delete(meta.id);
        pluginErrors.delete(meta.id);
        return unloadPlugin(meta.id);
      };
    }

    function listPlugins() {
      return [...pluginRegistry.values()].map(r => ({
        id: r.meta.id,
        name: r.meta.name ?? r.meta.id,
        version: r.meta.version ?? '0.0.0',
        apiVersion: r.meta.apiVersion ?? API_VERSION,
        description: r.meta.description ?? '',
        capabilities: Array.isArray(r.meta.capabilities) ? [...r.meta.capabilities] : [],
        grantedCapabilities: Array.isArray(r.meta.grantedCapabilities)
          ? [...r.meta.grantedCapabilities]
          : (Array.isArray(r.meta.capabilities) ? [...r.meta.capabilities] : []),
        sandbox: r.meta.sandbox !== false,
        enabled: loadedPlugins.has(r.meta.id),
        error: pluginErrors.get(r.meta.id) ?? null,
      }));
    }

    // Compiles a manifest matcher rule (extensions / types) into a match(item) function for sandboxed plugins.
    function matcherFromManifest(spec) {
      const exts = Array.isArray(spec?.extensions) ? new Set(spec.extensions.map(e => String(e).replace(/^\./, '').toLowerCase())) : null;
      const types = Array.isArray(spec?.types) ? new Set(spec.types.map(t => String(t).toLowerCase())) : null;
      if (!exts?.size && !types?.size) return null;
      return item => {
        if (!item) return false;
        if (types?.size && !types.has(item.type?.toLowerCase())) return false;
        if (exts?.size) return item.type === 'file' && exts.has(extensionOf(item.path));
        return true;
      };
    }

    // Builds the isolated HTML document run inside <iframe sandbox="allow-scripts"> for sandbox: true plugins.
    function buildSandboxHTML(plugin, { bufferId = '', context = null, themeCss = '', capabilities = null } = {}) {
      const caps = Array.isArray(capabilities)
        ? capabilities
        : (Array.isArray(plugin.capabilities) ? plugin.capabilities : []);
      const initJson = JSON.stringify({ pluginId: plugin.id, bufferId, context, capabilities: caps }).replace(/</g, '\\u003c');
      const safeTheme = String(themeCss ?? '').replace(/<\/style/gi, '<\\/style');
      const safeCss = String(plugin.css ?? '').replace(/<\/style/gi, '<\\/style');
      const safeCode = String(plugin.code ?? '').replace(/<\/script/gi, '<\\/script');
      const bridge = `(() => {
  const init = ${initJson};
  const listeners = new Set();
  const eventListeners = new Map();
  const pending = new Map();
  let nextRequest = 0;
  let readySent = false;
  const send = (kind, payload) => parent.postMessage({ texturePlugin: init.pluginId, bufferId: init.bufferId, kind, payload }, '*');
  const request = (kind, payload) => new Promise((resolve, reject) => {
    const id = ++nextRequest;
    pending.set(id, { resolve, reject });
    send('request', { id, kind, payload });
  });
  window.texturePlugin = {
    apiVersion: ${API_VERSION},
    pluginId: init.pluginId,
    bufferId: init.bufferId,
    context: init.context,
    capabilities: Array.isArray(init.capabilities) ? [...init.capabilities] : [],
    methods: {},
    request,
    emit: (event, payload) => send('emit', { event, payload }),
    open: (item, opts) => send('open', { item, opts }),
    sendContext: (item, targetId) => send('sendContext', { item, targetId }),
    runAction: (id, item) => send('runAction', { id, item }),
    storage: {
      get: key => request('storage.get', { key }),
      set: (key, value) => request('storage.set', { key, value }),
      remove: key => request('storage.remove', { key }),
    },
    onEvent: (event, fn) => {
      if (typeof event !== 'string' || typeof fn !== 'function') throw Error('onEvent(event, fn) requires a string event and function.');
      let set = eventListeners.get(event);
      if (!set) { set = new Set(); eventListeners.set(event, set); send('subscribe', { event }); }
      set.add(fn);
      return () => {
        const current = eventListeners.get(event);
        if (!current) return;
        current.delete(fn);
        if (!current.size) { eventListeners.delete(event); send('unsubscribe', { event }); }
      };
    },
    onContext: (fn) => { listeners.add(fn); if (init.context) fn(init.context); return () => listeners.delete(fn); },
    __ready: () => { if (!readySent) { readySent = true; send('ready', {}); } },
  };
  addEventListener('message', (ev) => {
    const data = ev.data;
    if (!data || data.textureHost !== true) return;
    if (data.kind === 'context') {
      window.texturePlugin.context = data.payload;
      for (const fn of listeners) { try { fn(data.payload); } catch (e) { console.error(e); } }
    } else if (data.kind === 'event') {
      const evt = data.payload ?? {};
      const set = eventListeners.get(evt.event);
      if (set) {
        for (const fn of [...set]) { try { fn(evt.payload); } catch (e) { console.error(e); } }
      }
    } else if (data.kind === 'theme') {
      const style = document.getElementById('texture-theme');
      if (style && typeof data.payload?.css === 'string') style.textContent = data.payload.css;
    } else if (data.kind === 'call') {
      const call = data.payload ?? {};
      const methods = window.texturePlugin.methods || {};
      const spec = methods[call.method];
      const run = typeof spec === 'function' ? spec : spec?.call;
      if (typeof run !== 'function') {
        send('error', { id: call.id, error: 'Unknown plugin method: ' + call.method });
        return;
      }
      Promise.resolve()
        .then(() => typeof spec === 'function' ? spec(call.args ?? {}) : spec.call(call.args ?? {}))
        .then(result => send('result', { id: call.id, result }))
        .catch(err => send('error', { id: call.id, error: String(err?.message ?? err) }));
    } else if (data.kind === 'result' || data.kind === 'error') {
      const waiting = pending.get(data.payload?.id);
      if (!waiting) return;
      pending.delete(data.payload.id);
      if (data.kind === 'result') waiting.resolve(data.payload.result);
      else waiting.reject(Error(data.payload.error || 'Plugin request failed'));
    }
  });
})();`;
      return `<!doctype html><html><head><meta charset="utf-8"><style id="texture-theme">${safeTheme}</style><style>body{margin:0;background:var(--paper,transparent);color:var(--text,inherit);font:13px/1.45 system-ui,sans-serif;}${safeCss}</style></head><body><div id="root"></div><script data-texture-lib="lucide"></script><script>${bridge}</script><script>${safeCode}</script><script>window.texturePlugin.__ready();</script></body></html>`;
    }

    const host = {
      registerBuffer,
      openBuffer,
      closeBuffer,
      getBuffer,
      listBuffers,
      callBuffer,
      matchBuffers,
      open,
      setOpenOverride,
      clearOpenOverride,
      registerAction,
      runAction,
      actionsFor,
      sendContext,
      on,
      emit,
      attachPromptPicker,
      detachPromptPicker,
      runSlashCommand,
      registerPlugin,
      unloadPlugin,
      setPluginEnabled,
      listPlugins,
      matcherFromManifest,
      buildSandboxHTML,
      API_VERSION,
      CAPABILITIES,
      isKnownCapability,
      requiredCapabilityForRequest,
      requiredCapabilityForEvent,
      assertCapability,
      canEmitEvent,
      canRunAction,
    };

    return host;
  }

  const api = {
    create,
    extensionOf,
    API_VERSION,
    CAPABILITIES,
    isKnownCapability,
    requiredCapabilityForRequest,
    requiredCapabilityForEvent,
    assertCapability,
    canEmitEvent,
    canRunAction,
  };
  if (typeof window !== 'undefined') window.TexturePlugins = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})();
