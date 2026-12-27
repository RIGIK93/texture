// Connectors: the MCP servers Pi can use, as a group in the Packages list (renderInstalled in renderer.js draws it).
// They live in Pi's own mcp.json on the device the Packages tab shows; mcp.mjs reads and changes it with Pi's code.
// Their switches are staged and saved with the packages' ones. Each card says how its server is doing, which means
// connecting to it: asked when the tab opens (again after 5 minutes, or straight away after a change).
let connectors = null, connectorStates = {}, connectorsLoad = 0, statesChecked = 0, statesFor = '';
const connectorPath = name => 'mcp:' + name;
async function loadConnectors({ force = false } = {}) {
  const device = pkgDevice, load = ++connectorsLoad;
  try {
    const list = await pkgCall('connectors');
    if (load !== connectorsLoad || device !== pkgDevice) return;
    connectors = list;
  } catch (err) {
    if (load !== connectorsLoad || device !== pkgDevice) return;
    connectors = { supported: false, servers: [], errors: [], problem: cleanError(err) };
  }
  // A staged switch for one that is gone, or that already is that way, is dropped.
  const now = new Map(connectors.servers.map(s => [connectorPath(s.name), s.enabled]));
  for (const [path, change] of pkgChanges) if (change.type === 'connectors' && (!now.has(path) || now.get(path) === change.enabled)) pkgChanges.delete(path);
  const on = device + '\n' + connectors.servers.filter(s => s.enabled).map(s => s.name).join('\n');
  const stale = force || on !== statesFor || Date.now() - statesChecked > 5 * 60_000;
  if (stale) connectorStates = {};
  drawConnectors();
  if (!stale || !connectors.servers.some(s => s.enabled)) return;
  statesFor = on; statesChecked = Date.now();
  let states;
  try { ({ states } = await pkgCall('connectorStates')); }
  catch (err) { states = Object.fromEntries(connectors.servers.map(s => [s.name, { state: 'failed', tools: [], error: cleanError(err) }])); }
  if (load !== connectorsLoad || device !== pkgDevice) return;
  connectorStates = states;
  drawConnectors();
}
// In the list, and in the catalog when it is showing connectors.
function drawConnectors() { renderInstalled(); if (catalogKind === 'connectors' && $('catalog-dialog').open) renderConnectorCatalog(); if (pagePackage?.connector) renderConnectorActions(pagePackage.connector); }
function resetConnectors() { connectors = null; connectorStates = {}; statesFor = ''; connectorsLoad++; }
const connectorGroups = () => (connectors?.servers ?? []).map(server => ({
  key: connectorPath(server.name), connector: server, title: server.name,
  resources: [{ type: 'connectors', name: server.name, resource: { path: connectorPath(server.name), enabled: server.enabled, origin: 'connector' } }],
}));

const connectorPlace = () => pkgDevice === 'local' ? pi.hub ? 'this phone' : pi.remote ? 'the server' : 'this computer' : deviceOf(pkgDevice).name;
// How one is doing: [dot colour, words]. Only what Pi has now counts, not a switch still to be saved.
function connectorState(server) {
  if (!server.enabled) return ['off', 'Off'];
  const found = connectorStates[server.name];
  if (!found) return ['wait', 'Connecting…'];
  if (found.state === 'connected') return ['on', plural(found.tools.length, 'tool')];
  if (found.state === 'needs-key') return ['ask', found.rejected ? 'Wrong key' : 'Needs a key']; // it takes no sign-in
  if (found.state === 'needs-auth') return ['ask', 'Needs sign-in'];
  if (found.state === 'unchecked') return ['on', 'Uses a provider’s sign-in'];
  return ['bad', 'Could not connect'];
}
function connectorError(text = '') {
  const missing = /^spawn (.+) ENOENT/.exec(text);
  return missing ? '“' + missing[1] + '” is not installed on ' + connectorPlace() + '.' : text;
}
// What it asks for: a sign-in, or a key where it takes none.
const connectorAsk = (server, className) => connectorStates[server.name]?.state === 'needs-key'
  ? button('Enter key', className, () => openConnectorKey(server)) : button('Sign in', className, () => signInConnector(server));
pkgIcons.edit = '<path d="M21.2 6.8a2.8 2.8 0 0 0-4-4L3.8 16.2 2 22l5.8-1.8z"/>';
function connectorCard(group) {
  const { connector: server, key } = group, [dot, words] = connectorState(server), found = connectorStates[server.name];
  const { resource } = group.resources[0];
  const card = loginEl('article', { className: 'pkg-card connector' + (pkgOpen.has(key) ? ' open' : '') + (pkgChanges.has(resource.path) ? ' changed' : '') });
  const body = loginEl('div', { className: 'pkg-body', hidden: !pkgOpen.has(key) });
  const expand = button('', 'pkg-expand', () => {
    const opening = body.hidden;
    body.hidden = !opening; card.classList.toggle('open', opening); expand.setAttribute('aria-expanded', String(opening));
    opening ? pkgOpen.add(key) : pkgOpen.delete(key);
  });
  expand.setAttribute('aria-expanded', String(!body.hidden)); expand.dataset.focusKey = 'open:' + key;
  expand.replaceChildren(window.lucide.createElement(window.lucide.icons.ChevronRight, { 'aria-hidden': 'true' }));
  expand.append(loginEl('span', { className: 'pkg-title' }, loginEl('strong', { textContent: server.name }),
    loginEl('span', { className: 'pkg-meta' }, loginEl('span', { className: 'connector-dot ' + dot }), words)));
  const box = switchInput(isOn(resource), server.name, 'all:' + key);
  box.onchange = () => stage([{ type: 'connectors', resource, enabled: box.checked }]);
  const head = loginEl('div', { className: 'pkg-head' }, expand,
    dot === 'ask' ? connectorAsk(server, 'pkg-button connector-signin') : null,
    iconButton('edit', 'Edit ' + server.name, () => editConnector(server)), iconButton('remove', 'Remove ' + server.name, () => removeConnector(server)), box);
  body.append(loginEl('p', { className: 'connector-where', textContent: server.where }));
  if (found?.error && dot === 'bad') body.append(loginEl('p', { className: 'connector-error', textContent: connectorError(found.error) }));
  if (found?.tools.length) body.append(loginEl('p', { className: 'connector-tools' }, ...found.tools.map(tool => loginEl('span', { textContent: tool }))));
  const actions = [
    dot === 'bad' && button('Try again', 'pkg-button', () => loadConnectors({ force: true })),
    server.signedIn && button('Sign out', 'pkg-button', () => signOutConnector(server)),
  ].filter(Boolean);
  if (actions.length) body.append(loginEl('div', { className: 'connector-actions' }, ...actions));
  card.append(head, body);
  return card;
}
// The group for the list: a heading with Add, then a card for each. Null when a filter leaves nothing of it.
function connectorSection(filter) {
  if (!connectors || !['all', 'off', 'connectors'].includes(pkgKind)) return null;
  const shown = connectorGroups().filter(g => (pkgKind !== 'off' || !isOn(g.resources[0].resource))
    && (!filter || (g.title + ' ' + (connectorStates[g.title]?.tools ?? []).join(' ')).toLowerCase().includes(filter)));
  if (!shown.length && (filter || pkgKind === 'off')) return null;
  const add = button('Add', 'pkg-button', () => openConnectorDialog());
  add.id = 'connector-add'; add.dataset.focusKey = 'connector-add';
  add.setAttribute('aria-label', 'Add a connector');
  const line = text => loginEl('p', { className: 'pkg-empty', textContent: text });
  const browse = button('Browse', 'pkg-button', () => openCatalog('', 'connectors'));
  browse.id = 'connector-browse'; browse.dataset.focusKey = 'connector-browse';
  browse.setAttribute('aria-label', 'Browse connectors');
  return loginEl('section', { id: 'connector-list', className: 'connector-list' },
    loginEl('div', { className: 'connector-head' }, loginEl('h2', { className: 'pkg-section-title', textContent: 'Connectors' }), connectors.supported ? loginEl('span', { className: 'connector-head-actions' }, browse, add) : null),
    ...connectors.errors.map(text => loginEl('p', { className: 'connector-error', textContent: text })),
    ...(shown.length ? shown.map(connectorCard) : [line(connectors.problem ?? (connectors.supported
      ? 'Let Pi use other services, such as GitHub or Notion.' : 'Connectors need a newer Pi on ' + connectorPlace() + '.'))]));
}

function signInConnector(server) {
  login.mode = 'login'; login.device = pkgDevice; login.setup = false;
  $('login-device').textContent = pkgServers().length || pkgDevice !== 'local' ? 'on ' + connectorPlace() : '';
  if (!loginDialog.open) loginDialog.showModal();
  startLogin({ id: connectorPath(server.name), name: server.name, connector: server.name, oauth: 'Sign in' }, 'oauth');
}
function connectorSignedIn(name) {
  packageStatus('Signed in to ' + name + '. Chats you start next can use it.');
  loadConnectors({ force: true });
}
function signOutConnector(server) {
  if (!confirm('Sign out of ' + server.name + '?')) return;
  return packageTask('Signing out of ' + server.name + '…', async () => {
    await pkgCall('connectorLogout', server.name);
    packageStatus('Signed out of ' + server.name + '.');
    loadConnectors({ force: true });
  });
}
function removeConnector(server) {
  if (!confirm('Remove ' + server.name + '? Pi forgets its address, keys and sign-in.')) return;
  return packageTask('Removing ' + server.name + '…', async () => {
    await pkgCall('removeConnector', server.name);
    packageStatus('Removed ' + server.name + '. Chats you start next go without it.');
    loadConnectors({ force: true });
  });
}
// Edit: its entry in mcp.json as JSON. Its keys never come here: marks stand in for them, and are put back on saving.
let connectorEditing = null; // { name, device, revision }
const editNote = (text = '') => { $('connector-edit-note').textContent = text; };
async function editConnector({ name }) {
  const device = pkgDevice;
  try {
    const { config, revision } = await pkgCallOn(device, 'connectorConfig', name);
    if (device !== pkgDevice) return;
    connectorEditing = { name, device, revision };
    const text = JSON.stringify(config, null, 2);
    $('connector-edit-title').textContent = 'Edit ' + name;
    $('connector-edit-place').textContent = pkgServers().length ? 'on ' + connectorPlace() : '';
    $('connector-json').value = text;
    $('connector-saved-hint').hidden = !text.includes('<saved-');
    $('connector-edit-save').disabled = false; editNote();
    $('connector-edit-dialog').showModal();
    $('connector-json').setSelectionRange(0, 0);
  } catch (err) { packageStatus(cleanError(err), true); }
}
// What was typed, as the connector's entry. A whole mcp.json (as instructions often give) with one connector will do.
function editedConfig(text) {
  let config = JSON.parse(text);
  const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
  if (isObject(config?.mcpServers)) {
    const entries = Object.values(config.mcpServers);
    if (entries.length !== 1) throw Error('Only one connector goes here.');
    [config] = entries;
  }
  if (!isObject(config)) throw Error('Write it as { … }.');
  return config;
}
$('connector-edit-cancel').onclick = () => $('connector-edit-dialog').close();
$('connector-edit-dialog').addEventListener('close', () => { $('connector-json').value = ''; connectorEditing = null; });
$('connector-edit-form').onsubmit = async event => {
  event.preventDefault();
  if (!connectorEditing || $('connector-edit-save').disabled) return;
  const { name, device, revision } = connectorEditing;
  let config;
  try { config = editedConfig($('connector-json').value); }
  catch (err) { $('connector-json').focus(); return editNote(err instanceof SyntaxError ? 'This is not valid JSON: ' + err.message : err.message); }
  $('connector-edit-save').disabled = true; editNote('Saving…');
  try {
    await pkgCallOn(device, 'editConnector', { name, config, revision });
    $('connector-edit-dialog').close();
    packageStatus('Saved ' + name + '. Chats you start next use it.');
    if (device === pkgDevice) loadConnectors({ force: true });
  } catch (err) { editNote(cleanError(err)); }
  finally { $('connector-edit-save').disabled = false; }
};
// /mcp: the list, showing the connectors of the device this chat runs on.
function showConnectors(device = 'local') {
  showView('packages');
  if (device !== pkgDevice && (device === 'local' || pkgServers().some(d => d.id === device))) switchPkgDevice(device);
  $('installed-filter').value = '';
  pkgKind = 'connectors';
  renderInstalled();
}

// Adding one: an address (with a key if it takes one; a sign-in is asked for afterwards), or a command that runs here.
const connectorDialog = $('connector-dialog');
const isAddress = text => /^https?:\/\//i.test(text);
// A command line as its parts: spaces separate, quotes keep together. Nothing in it is run by a shell.
function commandParts(line) {
  const parts = [];
  let part = null, quote = null;
  for (const ch of line) {
    if (quote) { if (ch === quote) quote = null; else part += ch; }
    else if (ch === '"' || ch === "'") { quote = ch; part ??= ''; }
    else if (/\s/.test(ch)) { if (part !== null) parts.push(part); part = null; }
    else part = (part ?? '') + ch;
  }
  if (quote) throw Error('A quote in the command is not closed.');
  if (part !== null) parts.push(part);
  return parts;
}
// A name to start from: mcp.sentry.dev → sentry, npx -y @scope/server-files → files.
function connectorNameFor(text) {
  let name = '';
  if (isAddress(text)) {
    try {
      const host = new URL(text).hostname, labels = host.split('.');
      name = /^[\d.]+$|:/.test(host) || labels.length < 2 ? host : labels.at(-2);
    } catch {}
  } else {
    const parts = text.split(/\s+/).filter(p => p && !p.startsWith('-'));
    name = (parts[1] ?? parts[0] ?? '').replace(/(.)@[^/@]*$/, '$1').split(/[\\/]/).pop().replace(/\.\w+$/, '')
      .replace(/^(?:mcp-server|server|mcp)-|-(?:mcp-server|mcp|server)$/g, '');
  }
  return name.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}
let connectorNamed = false; // you typed a name, so it no longer follows the address
let connectorKeying = null; // the connector a new key is being entered for
let connectorAdding = null; // the catalog's entry being added: { item, targets }; null when you type an address
function connectorFields() {
  if (connectorAdding || connectorKeying) return;
  const text = $('connector-where').value.trim(), web = isAddress(text);
  $('connector-key').parentElement.hidden = !web;
  $('connector-env').parentElement.hidden = !text || web;
  $('connector-warning').hidden = !text || web;
  if (!connectorNamed) $('connector-name').value = connectorNameFor(text);
}
function connectorNote(text = '', field) { $('connector-note').textContent = text; field?.focus(); }
// What it needs, each as a labelled field.
function askConnectorFields(fields) {
  $('connector-asks').replaceChildren(...fields.map((field, n) => {
    const input = loginEl('input', { id: 'connector-ask-' + n, type: field.secret ? 'password' : 'text', autocomplete: 'off', spellcheck: false, value: field.answer ?? '' });
    input.setAttribute('autocapitalize', 'off'); input.setAttribute('aria-required', String(field.required));
    const label = loginEl('label', {}, field.label + (field.required ? '' : ' (optional)'), input);
    if (!field.link) return label;
    return loginEl('div', { className: 'connector-asks' }, label, loginButton('Get one', () => pi.openExternal(field.link).catch(err => connectorNote(cleanError(err))), 'pkg-button'));
  }));
}
// A key for one already added, that takes no sign-in: the same window, with only the key, and the header it goes in.
function openConnectorKey(server) {
  const { header, rejected } = connectorStates[server.name];
  const pick = connectorPicks.find(p => p.fields && itemKey(p) === connectorKey(server.where))?.fields[0];
  $('connector-form').reset(); connectorNote();
  connectorAdding = null; connectorKeying = { name: server.name, device: pkgDevice };
  $('connector-heading').textContent = (rejected ? 'New key for ' : 'Key for ') + server.name;
  $('connector-place').textContent = pkgServers().length ? 'on ' + connectorPlace() : '';
  $('connector-about').hidden = false; $('connector-about').textContent = server.where;
  for (const id of ['connector-where', 'connector-name', 'connector-key', 'connector-env']) $(id).parentElement.hidden = true;
  $('connector-warning').hidden = true;
  askConnectorFields([{ label: pick?.label ?? 'API key', secret: true, required: true, link: pick?.link }, { label: 'Header it is sent in', required: true, answer: header }]);
  $('connector-save').textContent = 'Save'; $('connector-save').disabled = false;
  connectorDialog.showModal();
  $('connector-ask-0').focus();
}
async function saveConnectorKey({ name, device }) {
  const key = $('connector-ask-0').value.trim(), header = $('connector-ask-1').value.trim();
  if (!key) return connectorNote('Enter the key.', $('connector-ask-0'));
  if (!/^[\w-]{1,100}$/.test(header)) return connectorNote('Use letters, digits, - and _ in the header.', $('connector-ask-1'));
  $('connector-save').disabled = true; connectorNote('Saving…');
  try {
    await pkgCallOn(device, 'connectorKey', { name, header, key: key.replace(/^Bearer\s+/i, '') });
    connectorDialog.close();
    packageStatus('Saved the key for ' + name + '. Chats you start next use it.');
    if (device === pkgDevice) loadConnectors({ force: true });
  } catch (err) { connectorNote(cleanError(err)); }
  finally { $('connector-save').disabled = false; }
}
// From the catalog the address or command is known, so it is shown, and what it needs is asked for by name.
function openConnectorDialog(item = null, targets = [pkgDevice]) {
  $('connector-form').reset(); connectorNamed = false; connectorNote();
  connectorAdding = item && { item, targets };
  const on = targets.length === 1 && targets[0] === pkgDevice ? connectorPlace() : listNames(targets.map(deviceLabel));
  $('connector-heading').textContent = 'Add ' + (item?.title ?? 'connector');
  $('connector-place').textContent = pkgServers().length ? 'on ' + on : '';
  $('connector-warning').textContent = 'This runs a program on ' + on + ', with your permissions. Add ones you trust.';
  $('connector-about').hidden = !item;
  $('connector-about').textContent = item ? item.url ?? [item.command, ...item.args.map(arg => arg.replace(/^\{field:(\d+)\}$/, (_, n) => '<' + item.fields[n].name + '>'))].join(' ') : '';
  $('connector-where').parentElement.hidden = !!item;
  $('connector-name').parentElement.hidden = false;
  $('connector-save').textContent = 'Add';
  askConnectorFields(item?.fields ?? []);
  if (item) {
    for (const id of ['connector-key', 'connector-env']) $(id).parentElement.hidden = true;
    $('connector-warning').hidden = item.kind !== 'stdio';
    $('connector-name').value = freeConnectorName(item.name, targets);
  } else connectorFields();
  $('connector-save').disabled = false;
  connectorDialog.showModal();
}
$('connector-where').oninput = () => { connectorNote(); connectorFields(); };
$('connector-name').oninput = () => { connectorNamed = !!$('connector-name').value; };
$('connector-cancel').onclick = () => connectorDialog.close();
connectorDialog.addEventListener('close', () => { $('connector-form').reset(); $('connector-asks').replaceChildren(); connectorAdding = connectorKeying = null; }); // no key stays behind in its field
// What addConnector takes, from a catalog entry and the answers to its fields. An optional one left empty is left out.
function connectorFrom(item, name, answers) {
  const fill = (field, answer) => (field.value ?? '{value}').replace('{value}', () => /^Bearer /i.test(field.value ?? '') ? answer.replace(/^Bearer\s+/i, '') : answer);
  const given = kind => Object.fromEntries(item.fields.map((field, n) => [field, answers[n]]).filter(([field, answer]) => field.kind === kind && answer).map(([field, answer]) => [field.name, fill(field, answer)]));
  if (item.kind === 'http') {
    const parts = given('variable');
    return { name, url: item.url.replace(/\{(\w+)\}/g, (_, key) => encodeURIComponent(parts[key] ?? '')), headers: { ...item.headers, ...given('header') } };
  }
  return { name, command: item.command, args: item.args.map(arg => arg.replace(/^\{field:(\d+)\}$/, (_, n) => answers[n])), env: { ...item.env, ...given('env') } };
}
$('connector-form').onsubmit = async event => {
  event.preventDefault();
  if (connectorKeying) return saveConnectorKey(connectorKeying);
  const adding = connectorAdding, text = $('connector-where').value.trim(), name = $('connector-name').value.trim();
  let fields = { name };
  if (!adding && !text) return $('connector-where').focus();
  if (!/^[\w-]+$/.test(name)) return connectorNote('Use letters, digits, - and _ in the name.', $('connector-name'));
  if (adding) {
    const answers = adding.item.fields.map((field, n) => $('connector-ask-' + n).value.trim());
    const missing = adding.item.fields.findIndex((field, n) => field.required && !answers[n]);
    if (missing >= 0) return connectorNote('This one is needed: ' + adding.item.fields[missing].label, $('connector-ask-' + missing));
    fields = connectorFrom(adding.item, name, answers);
  } else if (isAddress(text)) {
    const key = $('connector-key').value.trim().replace(/^Bearer\s+/i, '');
    Object.assign(fields, { url: text, headers: key ? { Authorization: 'Bearer ' + key } : {} });
  } else {
    try { const [command, ...args] = commandParts(text); Object.assign(fields, { command, args }); } catch (err) { return connectorNote(err.message, $('connector-where')); }
    fields.env = {};
    for (const line of $('connector-env').value.split('\n').map(l => l.trim()).filter(Boolean)) {
      const at = line.indexOf('=');
      if (at < 1) return connectorNote('Write each key as NAME=value.', $('connector-env'));
      fields.env[line.slice(0, at).trim()] = line.slice(at + 1).trim();
    }
  }
  $('connector-save').disabled = true;
  connectorNote('Adding…');
  try {
    const said = await sendConnector(fields, adding?.targets);
    connectorDialog.close();
    packageStatus(...said);
  } catch (err) { connectorNote(cleanError(err)); }
  finally { $('connector-save').disabled = false; }
};
// Adds it on each device, and gives packageStatus's words. Throws when none took it.
async function sendConnector(fields, targets = [pkgDevice]) {
  const results = await Promise.allSettled(targets.map(id => pkgCallOn(id, 'addConnector', fields)));
  const done = targets.filter((id, i) => results[i].status === 'fulfilled');
  const failed = targets.map((id, i) => [deviceLabel(id), results[i].reason]).filter(([, reason]) => reason);
  if (!done.length) throw failed.length === 1 ? failed[0][1] : Error(failed.map(([on, err]) => on + ': ' + cleanError(err)).join(' '));
  if (done.includes(pkgDevice)) await loadConnectorsSoon();
  const elsewhere = targets.length > 1 || targets[0] !== pkgDevice;
  if (elsewhere) loadOtherConnectors();
  return ['Added ' + fields.name + (elsewhere ? ' on ' + listNames(done.map(deviceLabel)) : '') + '. Chats you start next can use it.'
    + failed.map(([on, err]) => ' Not on ' + on + ': ' + cleanError(err)).join(''), failed.length > 0];
}
// The list has the new one before this returns; how each is doing follows.
async function loadConnectorsSoon() {
  const list = await pkgCall('connectors').catch(() => null);
  if (list) connectors = list;
  loadConnectors({ force: true });
}

// The catalog's Connectors side: picks (connector-picks.js), or those that match your search, with the official MCP
// Registry's under them, more of those as you near the end. Anyone can publish there, so each names who did, as the registry checked it.
let registrySearch = { query: null, items: [], next: null, state: 'idle', dry: 0 }, registryLoad = 0;
function searchConnectors(query) {
  if (query !== registrySearch.query || registrySearch.state === 'failed') {
    registryLoad++;
    registrySearch = { query, items: [], next: null, state: 'idle', dry: 0 };
    $('catalog-list').scrollTop = 0;
    return loadRegistry();
  }
  renderConnectorCatalog();
}
async function loadRegistry() {
  const search = registrySearch, load = ++registryLoad;
  search.state = 'loading';
  renderConnectorCatalog();
  try {
    const page = await pi.connectorCatalog(search.query, search.next);
    if (load !== registryLoad) return;
    const known = new Set(search.items.map(it => it.id));
    const fresh = page.items.filter(it => !known.has(it.id));
    search.items.push(...fresh);
    search.next = page.next; search.state = 'idle';
    search.dry = fresh.length ? 0 : search.dry + 1; // pages with nothing new: after a few, the next waits for a click
  } catch (err) {
    if (load !== registryLoad) return;
    search.state = 'failed'; search.problem = cleanError(err);
  }
  renderConnectorCatalog();
}
const registryObserver = new IntersectionObserver(entries => {
  if (entries.some(entry => entry.isIntersecting) && catalogKind === 'connectors' && registrySearch.next && registrySearch.state === 'idle' && $('catalog-list').clientHeight) loadRegistry();
}, { root: $('catalog-list'), rootMargin: '0px 0px 800px 0px' });

// The same connector, whatever name it was added under: by its address, or its program without the version.
const connectorKey = where => where.replace(/\?.*$/, '').replace(/\/$/, '').replace(/(\S)@[^/@\s]*$/, '$1');
const itemKey = item => connectorKey(item.url ?? item.command + ' ' + item.args.find(arg => arg !== '-y'));
const addedAs = (item, list) => list?.servers.find(server => connectorKey(server.where) === itemKey(item));
const otherConnectors = new Map(); // device id → its list, for the menu that adds on another device
async function loadOtherConnectors() {
  await Promise.allSettled(pkgTargets().filter(d => d.status === 'online' && d.id !== pkgDevice).map(async d => { otherConnectors.set(d.id, await pkgCallOn(d.id, 'connectors')); }));
  if (catalogKind === 'connectors' && $('catalog-dialog').open) renderConnectorCatalog();
}
const connectorsOf = id => id === pkgDevice ? connectors : otherConnectors.get(id);
function freeConnectorName(name, targets) {
  const taken = new Set(targets.flatMap(id => (connectorsOf(id)?.servers ?? []).map(server => server.name)));
  let free = name;
  for (let n = 2; taken.has(free); n++) free = name + '-' + n;
  return free;
}
// One that needs nothing and runs nothing here is added straight away; the rest ask first.
async function addFromCatalog(item, targets = [pkgDevice]) {
  if (item.kind === 'stdio' || item.fields?.length) return openConnectorDialog({ ...item, fields: item.fields ?? [] }, targets);
  const name = freeConnectorName(item.name, targets);
  return packageTask('Adding ' + item.title + '…', async () => packageStatus(...await sendConnector(connectorFrom({ ...item, fields: [] }, name, []), targets)));
}
function connectorAddButton(item, added) {
  const targets = pkgServers().length ? pkgTargets().filter(d => d.status === 'online' && !addedAs(item, connectorsOf(d.id))).map(d => d.id) : [];
  if (added && !targets.length) return null;
  const menu = anchor => $('install-menu')?.anchor === anchor ? closeInstallMenu() : openInstallMenu(anchor, item.title, () => {},
    { on: id => !!addedAs(item, connectorsOf(id)), add: ids => addFromCatalog(item, ids), verb: 'Add', done: 'Added' });
  const opener = (text, className) => {
    const b = button(text, 'pkg-button install install-more ' + className, null);
    b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false');
    b.onclick = () => menu(b);
    return b;
  };
  if (added) return opener('Add on…', 'install-elsewhere');
  const main = button('Add', 'pkg-button install', () => addFromCatalog(item));
  main.setAttribute('aria-label', 'Add ' + item.title);
  if (!pkgServers().length) return main;
  main.title = 'Add on ' + deviceLabel(pkgDevice);
  const more = opener('', '');
  more.replaceChildren(window.lucide.createElement(window.lucide.icons.ChevronDown, { 'aria-hidden': 'true' }));
  more.title = 'Add on another device, or on all'; more.setAttribute('aria-label', more.title);
  return loginEl('span', { className: 'install-split' }, main, more);
}
Object.assign(catalogIcons, {
  web: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  program: '<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>',
});
const connectorHost = item => new URL(item.url.replace(/[{}]/g, '')).hostname;
// A connector's page, in the package page's frame: what it is, where it runs, what it can do and its README.
async function openConnectorPage(item) {
  const target = { connector: item, name: item.title, inCatalog: true };
  showPage(target);
  $('package-name').textContent = item.title;
  $('package-meta').textContent = [item.publisher ? 'By ' + item.publisher : 'Run by the service itself', item.kind === 'http' ? connectorHost(item) : 'Runs on ' + connectorPlace()].join(' · ');
  $('package-description').textContent = item.description;
  renderConnectorActions(item);
  $('package-back').focus();
  const readme = $('package-readme'), npm = item.command === 'npx' && item.args.find(arg => arg !== '-y').replace(/(.)@[^/@]*$/, '$1');
  readme.dataset.base = '';
  const none = () => { readme.classList.add('empty'); readme.textContent = item.site ? 'No README. Its website may say more.' : 'No README.'; };
  if (!item.repo && !npm) return none();
  readme.classList.add('empty'); readme.textContent = 'Loading the README…';
  try {
    let found = item.repo ? await pi.connectorReadme({ repo: item.repo, folder: item.folder }) : null;
    if (!found?.readme.trim() && npm) found = { readme: (await pi.packageReadme({ name: npm })).readme, base: '' };
    if (pagePackage !== target) return;
    if (!found?.readme?.trim()) return none();
    readme.dataset.base = found.base;
    readme.classList.remove('empty'); richCode(readme, found.readme);
  } catch (err) { if (pagePackage === target) readme.textContent = 'Could not load the README. ' + cleanError(err); }
}
// Its state, Sign in, Add and links, drawn again whenever the connectors change.
function renderConnectorActions(item) {
  const added = addedAs(item, connectors), actions = connectorAddedNow(added);
  const add = connectors?.supported ? connectorAddButton(item, !!added) : null;
  if (add) { if (!added) (add.matches('button') ? [add] : [...add.children]).forEach(b => b.classList.add('primary')); actions.push(add); }
  const link = (text, url) => button(text, 'pkg-button', () => pi.openExternal(url).catch(err => packageStatus(cleanError(err), true)));
  const repo = item.repo && 'https://github.com/' + item.repo;
  if (item.site && item.site.replace(/(?:\.git)?\/?$/, '') !== repo) actions.push(link('Website', item.site));
  if (repo) actions.push(link('Repository', repo));
  if (added) actions.push(button('Remove', 'pkg-button danger', () => removeConnector(added)));
  $('package-actions').replaceChildren(...actions);
}
function connectorAddedNow(added) {
  if (!added) return [];
  const [dot, words] = connectorState(added), asks = dot === 'ask'; // then Sign in, next to it, says the rest
  return [loginEl('span', { className: 'connector-now' }, loginEl('span', { className: 'connector-dot ' + dot }), asks ? (connectorStates[added.name].rejected ? words : 'Added') : 'Added · ' + words),
    ...(asks ? [connectorAsk(added, 'pkg-button primary')] : [])];
}
const focusConnector = item => ([...document.querySelectorAll('.connector-pick')].find(c => c.dataset.key === (item.id ?? item.url))?.querySelector('.catalog-name') ?? $('catalog-query')).focus({ preventScroll: true });
function connectorPickCard(item) {
  const added = addedAs(item, connectors);
  const icon = loginEl('span', { className: 'provider-icon' + (item.mark ? '' : ' initial') });
  icon.setAttribute('aria-hidden', 'true');
  if (item.mark) icon.innerHTML = '<svg viewBox="0 0 24 24"><path d="' + item.mark + '"/></svg>'; // fixed paths from connector-picks.js
  else icon.textContent = (item.title.match(/[\p{L}\p{N}]/u)?.[0] ?? '?').toUpperCase();
  const open = () => openConnectorPage(item);
  const name = button(item.title, 'catalog-name', open);
  name.title = 'About ' + item.title;
  const line = (kind, text) => { const p = catalogLine(kind, loginEl('span', { textContent: text })); p.title = text; return p; };
  const card = loginEl('li', { className: 'catalog-card connector-pick' },
    loginEl('div', { className: 'catalog-card-head' }, icon, name),
    item.publisher ? line('author', 'By ' + item.publisher) : null,
    item.kind === 'http' ? line('web', connectorHost(item)) : line('program', 'Runs on ' + connectorPlace()),
    loginEl('p', { className: 'catalog-description', textContent: item.description }));
  card.dataset.key = item.id ?? item.url;
  // The whole card opens its page, as a package's does; its name is the button you reach by keyboard.
  card.onclick = event => { if (!event.target.closest('button')) open(); };
  const foot = loginEl('div', { className: 'catalog-card-foot' });
  foot.append(...connectorAddedNow(added));
  const add = connectors?.supported ? connectorAddButton(item, !!added) : null;
  if (add) foot.append(add);
  if (foot.childNodes.length) card.append(foot);
  return card;
}
function renderConnectorCatalog() {
  const list = $('catalog-list'), scroll = list.scrollTop, { query, items, state, next, dry, problem } = registrySearch;
  const at = document.activeElement?.closest('#catalog-list .connector-pick'), focused = at && [at.dataset.key, document.activeElement.className];
  if (query === null) return;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const picks = connectorPicks.filter(pick => words.every(word => (pick.title + ' ' + pick.name + ' ' + pick.description).toLowerCase().includes(word)));
  const known = new Set(connectorPicks.map(itemKey)), found = items.filter(item => !known.has(itemKey(item)));
  const heading = text => loginEl('li', { className: 'catalog-heading', textContent: text });
  const cards = picks.map(connectorPickCard);
  if (cards.length && !query) cards.unshift(heading('Picks, run by the services themselves'));
  if (found.length) cards.push(heading('From the MCP Registry. Anyone can publish there, so add ones you trust.'), ...found.map(connectorPickCard));
  if (query && !cards.length && state === 'idle' && !next) cards.push(loginEl('li', { className: 'catalog-empty', textContent: 'No connectors match “' + query + '”. You can add one by its address with Add in the Packages list.' }));
  if (state !== 'idle' || next) cards.push(loginEl('li', { className: 'catalog-more' }, ...(state === 'failed' ? [problem + ' ', button('Try again', 'pkg-button', loadRegistry)]
    : state === 'loading' ? [items.length || !query ? 'Loading more…' : 'Searching the MCP Registry…'] : dry > 4 ? [button('Look further', 'pkg-button', loadRegistry)] : [])));
  $('catalog-count').textContent = connectors && !connectors.supported ? connectors.problem ?? 'Connectors need a newer Pi on ' + connectorPlace() + '.'
    : state === 'loading' && !cards.some(c => c.dataset.key) ? 'Searching…' : (picks.length + found.length) + (next ? '+' : '') + (query ? ' for “' + query + '”' : ' connectors');
  list.replaceChildren(...cards);
  list.scrollTop = scroll;
  if (focused) {
    const card = [...list.querySelectorAll('.connector-pick')].find(c => c.dataset.key === focused[0]);
    (card && [...card.querySelectorAll('button')].find(b => b.className === focused[1]) || card?.querySelector('.catalog-card-foot button'))?.focus({ preventScroll: true });
  }
  registryObserver.disconnect();
  const end = list.querySelector('.catalog-more');
  if (end && next && state === 'idle' && dry <= 4) registryObserver.observe(end);
}
