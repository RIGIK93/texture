(async () => {
  let netResult;
  addEventListener('message', event => { if (event.data?.smokeNet) netResult = event.data.smokeNet; });
  const until = async (condition, label) => {
    for (let i = 0; i < 320; i++) { // up to 16s: each new chat starts its own Pi
      if (await condition()) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw Error((typeof label === 'function' ? label() : label) + ': ' + document.querySelector('#transcript').textContent);
  };
  await until(() => document.querySelector('#status').dataset.state === 'ready', 'Pi RPC get_state never became ready');
  // Idle, the status shows the session's cost; hovering shows the session details.
  await until(() => /^\$\d+\.\d{2}/.test(document.querySelector('#status').textContent), 'Status does not show the session cost: ' + document.querySelector('#status').textContent);
  document.querySelector('#status').dispatchEvent(new MouseEvent('mouseenter'));
  const sessionCard = document.querySelector('#session-card').textContent;
  if (document.querySelector('#session-card').hidden || !sessionCard.includes('Cost$') || !sessionCard.includes('Messages') || !sessionCard.includes('Tokens')) throw Error('Hovering the cost did not show session info: ' + sessionCard);
  // Moving onto the card keeps it open; leaving both hides it.
  document.querySelector('#status').dispatchEvent(new MouseEvent('mouseleave'));
  document.querySelector('#session-card').dispatchEvent(new MouseEvent('mouseenter'));
  await new Promise(resolve => setTimeout(resolve, 350));
  if (document.querySelector('#session-card').hidden) throw Error('Session info closed while the pointer was on it');
  document.querySelector('#session-card').dispatchEvent(new MouseEvent('mouseleave'));
  await until(() => document.querySelector('#session-card').hidden, 'Session info did not hide');
  const searchBox = document.querySelector('.side-top .chat-search').getBoundingClientRect(), sideBox = document.querySelector('#sidebar').getBoundingClientRect();
  if (searchBox.width < 100 || searchBox.left < sideBox.left) throw Error('Search field is not in the sidebar top row: ' + JSON.stringify(searchBox));
  // The sidebar collapses (button or Ctrl+B) and keeps a width between its limits.
  const sidebar = document.querySelector('#sidebar');
  // The test shares the app's saved settings, so put yours back afterwards.
  const savedSide = { width: localStorage.getItem('sideWidth'), collapsed: localStorage.getItem('sideCollapsed') };
  setSideCollapsed(false);
  setSideWidth(300);
  document.querySelector('#collapse').click();
  if (sidebar.offsetWidth || document.querySelector('#expand').hidden) throw Error('Sidebar did not collapse');
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true }));
  if (!sidebar.offsetWidth || !document.querySelector('#expand').hidden) throw Error('Ctrl+B did not show the sidebar');
  const handle = document.querySelector('#side-resize');
  handle.focus();
  handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  if (sidebar.offsetWidth !== 316) throw Error('Sidebar did not widen: ' + sidebar.offsetWidth);
  setSideWidth(9999);
  if (sidebar.offsetWidth !== 520) throw Error('Sidebar width is not capped: ' + sidebar.offsetWidth);
  handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  if (sidebar.offsetWidth !== 280 || localStorage.getItem('sideWidth') !== '280') throw Error('Double-click did not reset the width');
  if (savedSide.width) setSideWidth(Number(savedSide.width)); else localStorage.removeItem('sideWidth');
  setSideCollapsed(!!savedSide.collapsed);
  // Typing while nothing is focused moves the focus to the message box; shortcuts and Tab do not.
  document.activeElement?.blur();
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true }));
  if (document.activeElement === document.querySelector('#prompt')) throw Error('A shortcut moved the focus to the message box');
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }));
  if (document.activeElement !== document.querySelector('#prompt')) throw Error('Typing did not focus the message box');
  // Usage: the fixture chat's 0.10 + 0.25 plus its subagent run's 0.05, with the fork's copied reply counted once.
  document.querySelector('#usage-nav').click();
  if (document.querySelector('#usage').hidden || document.querySelector('#chat-title').textContent !== 'Usage') throw Error('Usage tab did not open');
  const seen = q => document.querySelector('.bar ' + q).checkVisibility({ visibilityProperty: true });
  if (['.device-wrap', '#find-toggle'].some(seen) || !seen('#usage-controls')) throw Error('The Usage tab\'s top bar should show its period and Refresh, not the chat\'s device or search');
  await until(() => document.querySelector('#usage-total').textContent === '$0.4000', 'Usage total is wrong: ' + document.querySelector('#usage-total').textContent + ' ' + document.querySelector('#usage-status').textContent);
  const usageText = document.querySelector('#usage-tables').textContent;
  if (!/Fixture chat[^$]*\$0\.4000/.test(usageText) || !document.querySelector('#usage-tables th[title="x/y"]') || usageText.includes('texture-smoke-other')) throw Error('Usage tables are wrong (a fork copy adds nothing new): ' + usageText);
  const unpriced = document.querySelector('#usage-unpriced');
  if (unpriced.hidden || !unpriced.getAttribute('aria-label').startsWith('2 replies have no known cost')) throw Error('Unpriced reply not reported: ' + unpriced.getAttribute('aria-label'));
  // Its text shows in a bubble while the pointer is on the mark, and goes when it leaves.
  unpriced.dispatchEvent(new MouseEvent('mouseenter'));
  if (document.querySelector('#usage-hint').hidden || !document.querySelector('#usage-hint').textContent.startsWith('2 replies')) throw Error('Hovering the warning did not show its bubble');
  unpriced.dispatchEvent(new MouseEvent('mouseleave'));
  if (!document.querySelector('#usage-hint').hidden) throw Error('The warning bubble stayed after the pointer left');
  if (!document.querySelector('#usage-unreachable').hidden) throw Error('Usage warns of unreachable devices with none to reach');
  const bars = document.querySelectorAll('#usage-chart .usage-bar');
  if (bars.length !== 30 || ![...bars].some(b => b.dataset.label.includes('$0.4000'))) throw Error('Usage chart is wrong: ' + bars.length);
  if (![...bars].some(b => b.dataset.label.endsWith('· 5 replies'))) throw Error('Usage counted the fork copy twice: ' + [...bars].map(b => b.dataset.label).filter(l => !l.includes('· 0 replies')).join(', '));
  document.querySelector('#usage-ranges [data-range="all"]').click();
  if (document.querySelector('#usage-total').textContent !== '$0.4000') throw Error('All-time usage is wrong');
  // Packages: install a local fixture package, switch one of its prompts off, see the catalog, then remove it.
  window.confirm = () => true;
  const packageText = () => document.querySelector('#packages').textContent;
  const status = () => document.querySelector('#packages-status').textContent;
  document.querySelector('#packages-nav').click();
  if (document.querySelector('#chat-title').textContent !== 'Packages') throw Error('Top bar does not say Packages');
  if (document.querySelector('#packages').hidden || !document.querySelector('#scroll').hidden || !document.querySelector('#composer').parentElement.hidden) throw Error('Packages tab did not replace the chat');
  await until(() => packageText().includes('Nothing installed yet'), 'Packages tab did not list an empty install: ' + status());
  // Texture's own widget extension is listed as built in, and its switch saves like the others.
  const builtIn = () => document.querySelector('#installed-list .pkg-card.built-in');
  const widgetSwitch = () => builtIn()?.querySelector('.pkg-resource input');
  if (!builtIn() || builtIn().querySelector('.pkg-resource-name')?.textContent !== 'Widgets · show_widget' || !widgetSwitch().checked) throw Error('Packages does not list the built-in widgets as on: ' + builtIn()?.textContent);
  widgetSwitch().click();
  document.querySelector('#pkg-save').click();
  await until(() => status().startsWith('Saved 1 change') && widgetSwitch() && !widgetSwitch().checked, 'Turning widgets off did not save: ' + status());
  if ((await pi.packages()).resources.extensions.find(r => r.origin === 'texture')?.enabled !== false) throw Error('The backend still loads widgets');
  if (![...builtIn().parentElement.querySelectorAll('.pkg-resource-name')].some(n => n.textContent === 'Browser · browser')) throw Error('The browser has no switch of its own');
  if (![...builtIn().parentElement.querySelectorAll('.pkg-resource-name')].some(n => n.textContent === 'Scheduling · schedule_task' && n.closest('.pkg-resource').querySelector('input').checked)) throw Error('Scheduling has no switch of its own');
  if (![...builtIn().parentElement.querySelectorAll('.pkg-resource-name')].some(n => n.textContent === 'Monitor · monitor')) throw Error('Monitor has no switch of its own');
  widgetSwitch().click();
  document.querySelector('#pkg-save').click();
  await until(() => status().startsWith('Saved 1 change') && widgetSwitch()?.checked, 'Turning widgets back on did not save: ' + status());
  // Browse catalog opens a floating window with popular packages; Esc closes it.
  document.querySelector('#browse-catalog').click();
  const catalogText = () => document.querySelector('#catalog-dialog').textContent;
  if (!document.querySelector('#catalog-dialog').open) throw Error('Browse catalog did not open the catalog window');
  await until(() => catalogText().includes('pi-smoke-catalog') && catalogText().includes('Catalog fixture for popular') && catalogText().includes('Showing 1 package'), 'Catalog did not show popular packages: ' + catalogText());
  if (!catalogText().includes('By smoke')) throw Error('Catalog card does not name its author');
  document.querySelector('#catalog-installed-only').click();
  if (!catalogText().includes('None of these packages are installed')) throw Error('Show installed only did not filter the catalog');
  document.querySelector('#catalog-installed-only').click();
  document.querySelector('#catalog-close').click();
  if (document.querySelector('#catalog-dialog').open) throw Error('The catalog window did not close');
  document.querySelector('#source-toggle').click();
  if (document.querySelector('#source-install').hidden) throw Error('Install from source did not open');
  document.querySelector('#source').value = await $$smokePackageDir();
  document.querySelector('#source-install').requestSubmit();
  await until(() => status().startsWith('Installed'), 'Installing from a path failed: ' + status());
  const pkgCard = () => document.querySelector('#installed-list .pkg-card');
  const names = [...pkgCard().querySelectorAll('.pkg-resource-name')].map(n => n.textContent).join(',');
  if (names !== 'extensions/hello.js,greet,/review' || !pkgCard().querySelector('.pkg-title strong').textContent.endsWith('smoke-package')) throw Error('Installed package resources are wrong: ' + names + ' · ' + pkgCard().textContent);
  // Updates: the smoke backend reports v9.9.9 for the fixture; its card says so and Update runs (stubbed: no npm).
  await until(() => pkgCard().querySelector('.pkg-update')?.textContent === ' → 9.9.9' && pkgCard().querySelector('.pkg-icon.update'), 'Package update was not shown: ' + pkgCard().textContent);
  if (!/Update all\s*1/.test(document.querySelector('#update-all').textContent)) throw Error('Update all did not count the update: ' + document.querySelector('#update-all').textContent);
  pkgCard().querySelector('.pkg-icon.update').click();
  await until(() => status().startsWith('Updated'), 'Updating a package failed: ' + status());
  const row = name => [...pkgCard().querySelectorAll('.pkg-resource')].find(r => r.querySelector('.pkg-resource-name').textContent === name);
  // Switches are staged until Save; Discard puts them back.
  row('greet').querySelector('input').click();
  if (document.querySelector('#pkg-savebar').hidden || !row('greet').classList.contains('changed')) throw Error('Turning a skill off did not stage a change');
  document.querySelector('#pkg-discard').click();
  if (!document.querySelector('#pkg-savebar').hidden || !row('greet').querySelector('input').checked) throw Error('Discard did not drop the staged change');
  row('/review').querySelector('input').click();
  if (!document.querySelector('#pkg-pending').textContent.startsWith('1 unsaved change')) throw Error('Save bar does not count the change: ' + document.querySelector('#pkg-pending').textContent);
  document.querySelector('#pkg-save').click();
  await until(() => status().startsWith('Saved 1 change'), 'Saving the switches failed: ' + status());
  if (!row('/review').classList.contains('off') || row('/review').querySelector('input').checked || !document.querySelector('#pkg-savebar').hidden) throw Error('Pi still loads the prompt that was turned off');
  document.querySelector('#installed-filter').value = 'gre';
  document.querySelector('#installed-filter').dispatchEvent(new Event('input'));
  if ([...pkgCard().querySelectorAll('.pkg-resource-name')].map(n => n.textContent).join(',') !== 'greet') throw Error('Installed filter did not narrow the list');
  document.querySelector('#installed-filter').value = '';
  document.querySelector('#installed-filter').dispatchEvent(new Event('input'));
  // Each package has a page with its README: an installed one's from its folder, a catalog one's from npm.
  if (pkgCard().querySelector('.pkg-icon.page')?.getAttribute('aria-label') !== 'Page: README and details') throw Error('Package card has no labelled Page icon');
  pkgCard().querySelector('.pkg-icon.page').click();
  await until(() => document.querySelector('#package-readme').textContent.includes('A package for the smoke test.'), 'Installed package page did not show its README: ' + document.querySelector('#package-readme').textContent);
  document.querySelector('#package-back').click();
  if (document.querySelector('#packages-home').hidden) throw Error('Back did not return to the list');
  // A catalog package's page opens inside the catalog window, and Back returns to the cards.
  document.querySelector('#browse-catalog').click();
  await until(() => document.querySelector('#catalog-list .catalog-name'), 'Catalog window has no cards');
  document.querySelector('#catalog-list .catalog-name').click();
  if (!document.querySelector('#catalog-dialog').contains(document.querySelector('#package-page'))) throw Error('Catalog package page did not open in the catalog window');
  await until(() => document.querySelector('#package-readme a')?.textContent === 'a link', 'Catalog package page did not show its README: ' + document.querySelector('#package-readme').textContent);
  document.querySelector('#package-back').click();
  if (document.querySelector('#catalog-browse').hidden || !document.querySelector('#catalog-dialog').open) throw Error('Back did not return to the catalog cards');
  document.querySelector('#catalog-dialog').close();
  pkgCard().querySelector('.pkg-icon.remove').click();
  await until(() => status().startsWith('Removed') && packageText().includes('Nothing installed yet'), 'Removing the package failed: ' + status());
  // The catalog's other side: connector picks, and the registry's under them once you search.
  document.querySelector('#browse-catalog').click();
  document.querySelector('#catalog-kinds [data-kind="connectors"]').click();
  const pickOf = title => [...document.querySelectorAll('.connector-pick')].find(c => c.querySelector('.catalog-name').textContent === title);
  const picksText = () => document.querySelector('#catalog-list').textContent;
  const clickIn = (title, label) => [...pickOf(title).querySelectorAll('.catalog-card-foot button')].find(b => b.textContent === label).click();
  await until(() => pickOf('Notion') && [...pickOf('Notion').querySelectorAll('button')].some(b => b.textContent === 'Add'), 'The catalog shows no connector picks');
  // A card opens its page; scrolling (here, a list shorter than the window) brings the registry's after the picks.
  await until(() => pickOf('Smoke'), 'The registry did not load under the picks: ' + picksText());
  pickOf('Smoke').querySelector('.catalog-description').click();
  document.querySelector('#catalog-dialog').dispatchEvent(new Event('close')); // late, from the last time it closed
  if (document.querySelector('#package-page').hidden) throw Error('A late close event shut the open page');
  await until(() => document.querySelector('#package-readme strong')?.textContent === 'does' && document.querySelector('#package-name').textContent === 'Smoke', 'A connector card did not open its page');
  if (!document.querySelector('#package-actions').textContent.includes('Repository')) throw Error('A connector page has no links');
  document.querySelector('#package-back').click();
  if (document.querySelector('#catalog-browse').hidden || document.activeElement.textContent !== 'Smoke') throw Error('Back did not return to the connector, but to ' + document.activeElement.outerHTML.split('\n')[0].slice(0, 200));
  clickIn('Notion', 'Add');
  await until(() => !packageBusy && pickOf('Notion').textContent.endsWith('AddedSign in'), 'A pick was not added straight away: ' + pickOf('Notion').textContent);
  clickIn('GitHub', 'Add');
  if (!document.querySelector('#connector-dialog').open || document.querySelector('#connector-ask-0')?.type !== 'password' || !document.querySelector('#connector-where').closest('label').hidden) throw Error('GitHub did not ask for its token');
  document.querySelector('#connector-form').requestSubmit();
  if (!document.querySelector('#connector-note').textContent.includes('GitHub access token')) throw Error('A needed key could be left out');
  document.querySelector('#connector-cancel').click();
  document.querySelector('#catalog-query').value = 'smoke';
  document.querySelector('#catalog-search').requestSubmit();
  await until(() => pickOf('Smoke') && pickOf('files') === undefined && pickOf('smoke-files'), 'The registry was not searched: ' + picksText());
  if (picksText().includes('smoke-docker') || picksText().includes('smoke-shell') || !picksText().includes('By someone on GitHub')) throw Error('The registry list is wrong: ' + picksText());
  clickIn('smoke-files', 'Add');
  if (document.querySelector('#connector-about').textContent !== 'npx -y smoke-files@1.2.3' || document.querySelector('#connector-warning').hidden) throw Error('Adding a program does not show what it runs: ' + document.querySelector('#connector-about').textContent);
  document.querySelector('#connector-ask-0').value = 'k$&y';
  document.querySelector('#connector-form').requestSubmit();
  await until(() => !document.querySelector('#connector-dialog').open && pickOf('smoke-files').textContent.includes('Added · 2 tools'), 'The registry connector was not added');
  for (const name of ['notion', 'smoke-files']) await pi.removeConnector(name);
  document.querySelector('#catalog-query').value = '';
  document.querySelector('#catalog-kinds [data-kind="packages"]').click();
  await until(() => document.querySelector('#catalog-list').textContent.includes('pi-smoke-catalog') && !document.querySelector('.connector-pick'), 'The switch did not go back to packages');
  document.querySelector('#catalog-dialog').close();
  loadConnectors({ force: true });
  await until(() => connectors.servers.length === 0, 'Connectors were left behind');
  // Connectors (MCP servers), above the packages: add a program and an address, sign in, turn one off, remove both.
  // (Pretend ones, kept in memory.) /mcp shows just them.
  const connectorBox = () => document.querySelector('#connector-list');
  const connectorOf = name => [...document.querySelectorAll('.pkg-card.connector')].find(c => c.querySelector('strong').textContent === name);
  const connectorMeta = name => connectorOf(name)?.querySelector('.pkg-meta').textContent;
  const addConnector = (where, extra = {}) => {
    document.querySelector('#connector-add').click();
    const type = (id, value) => { const el = document.querySelector(id); el.value = value; el.dispatchEvent(new Event('input')); };
    type('#connector-where', where);
    for (const [id, value] of Object.entries(extra)) type(id, value);
  };
  await until(() => connectorBox()?.textContent.includes('Let Pi use other services'), 'Packages has no Connectors group');
  addConnector('npx -y "@modelcontextprotocol/server-files" .', { '#connector-env': 'oops' });
  if (document.querySelector('#connector-name').value !== 'files' || !document.querySelector('#connector-key').closest('label').hidden || document.querySelector('#connector-warning').hidden) throw Error('The add window did not take a command: ' + document.querySelector('#connector-name').value);
  document.querySelector('#connector-form').requestSubmit();
  if (!document.querySelector('#connector-note').textContent.includes('NAME=value')) throw Error('A badly written key was accepted');
  document.querySelector('#connector-env').value = 'TOKEN=a=b';
  document.querySelector('#connector-form').requestSubmit();
  await until(() => connectorMeta('files') === '2 tools' && !document.querySelector('#connector-dialog').open, 'The added connector did not connect: ' + connectorMeta('files'));
  addConnector('https://mcp.sentry.dev/mcp');
  if (document.querySelector('#connector-name').value !== 'sentry' || document.querySelector('#connector-key').closest('label').hidden || !document.querySelector('#connector-warning').hidden) throw Error('The add window did not take an address');
  document.querySelector('#connector-form').requestSubmit();
  await until(() => connectorMeta('sentry') === 'Needs sign-in', 'A connector that wants a sign-in does not say so: ' + connectorMeta('sentry'));
  connectorOf('sentry').querySelector('.connector-signin').click();
  await until(() => document.querySelector('#login-dialog').open && document.querySelector('.login-paste label')?.textContent.includes('address the browser ended on'), 'Connector sign-in did not start');
  if (!document.querySelector('#login-back').hidden) throw Error('Connector sign-in offers Back to the model providers');
  document.querySelector('.login-paste input').value = 'http://127.0.0.1/callback?code=x';
  document.querySelector('.login-paste form').requestSubmit();
  await until(() => !document.querySelector('#login-dialog').open && connectorMeta('sentry') === '2 tools', 'Connector sign-in did not finish: ' + connectorMeta('sentry'));
  // One that takes no sign-in asks for a key instead, and says when it turns one down.
  addConnector('https://keyed.example.com/mcp', { '#connector-name': 'keyed' });
  document.querySelector('#connector-form').requestSubmit();
  await until(() => connectorMeta('keyed') === 'Needs a key', 'A connector without a sign-in does not ask for a key: ' + connectorMeta('keyed'));
  for (const [key, then] of [['wrong', 'Wrong key'], ['right', '2 tools']]) {
    connectorOf('keyed').querySelector('.connector-signin').click();
    if (!document.querySelector('#connector-dialog').open || document.querySelector('#connector-ask-1').value !== 'Authorization' || !document.querySelector('#connector-name').closest('label').hidden) throw Error('Enter key did not open');
    document.querySelector('#connector-ask-0').value = key;
    document.querySelector('#connector-form').requestSubmit();
    await until(() => connectorMeta('keyed') === then, () => 'After the key ' + key + ': ' + connectorMeta('keyed') + ' ' + document.querySelector('#connector-note').textContent + ' ' + status());
  }
  // Edit shows its JSON without its key, and refuses what is not JSON or not a connector.
  connectorOf('keyed').querySelector('.pkg-icon.edit').click();
  await until(() => document.querySelector('#connector-edit-dialog').open, 'Edit did not open');
  if (!document.querySelector('#connector-json').value.includes('"Authorization": "<saved-1>"') || document.querySelector('#connector-saved-hint').hidden) throw Error('Edit shows the wrong JSON: ' + document.querySelector('#connector-json').value);
  for (const [text, says] of [['{ "url": ', 'not valid JSON'], ['[]', 'Write it as'], ['{ "nothing": 1 }', 'Expected "command" or "url"'], ['{ "mcpServers": { "a": { "url": "https://keyed.example.com/new" } } }', null]]) {
    document.querySelector('#connector-json').value = text;
    document.querySelector('#connector-edit-form').requestSubmit();
    await until(() => says ? document.querySelector('#connector-edit-note').textContent.includes(says) : !document.querySelector('#connector-edit-dialog').open, () => 'Editing as ' + text + ': ' + document.querySelector('#connector-edit-note').textContent);
  }
  await until(() => connectorOf('keyed').textContent.includes('keyed.example.com/new'), 'The edit was not saved');
  await pi.removeConnector('keyed');
  loadConnectors({ force: true });
  await until(() => !connectorOf('keyed'), 'The keyed connector stayed');
  connectorOf('files').querySelector('.pkg-switch').click();
  if (document.querySelector('#pkg-savebar').hidden) throw Error('Turning a connector off did not stage a change');
  document.querySelector('#pkg-save').click();
  await until(() => connectorMeta('files') === 'Off' && document.querySelector('#pkg-savebar').hidden, 'Turning a connector off was not saved: ' + connectorMeta('files'));
  if ((await pi.connectors()).servers.find(c => c.name === 'files').enabled) throw Error('The backend still has the connector on');
  await runBuiltin('mcp', '');
  if (pkgKind !== 'connectors' || document.querySelector('.pkg-card:not(.connector)')) throw Error('/mcp did not show the connectors');
  pkgKind = 'all';
  for (const name of ['files', 'sentry']) {
    await until(() => !packageBusy, 'A connector change did not finish');
    connectorOf(name).querySelector('.pkg-icon.remove').click();
    await until(() => !connectorOf(name), 'Removing a connector failed: ' + status());
  }
  document.querySelector('#new').click();
  await until(() => active.ready, 'New chat did not become ready');
  if (document.querySelector('#usage-controls').checkVisibility() || !document.querySelector('#find-toggle').checkVisibility()) throw Error('Back in a chat, the top bar still shows Usage\'s controls or hides search');
  // Settings (the sidebar's gear) opens as a window over the page; its Themes tab lists the themes, and a click
  // switches to one and remembers it.
  document.querySelector('#settings-nav').click();
  if (!document.querySelector('#settings-dialog').open || document.querySelector('#settings-themes').hidden || document.querySelectorAll('.theme-card').length < 10) throw Error('Settings does not open with the themes');
  const startTheme = document.documentElement.dataset.theme;
  const nord = document.querySelector('.theme-card[data-theme="nord"]');
  nord.click();
  if (document.documentElement.dataset.theme !== 'nord' || localStorage.getItem('theme') !== 'nord' || document.querySelector('.theme-card[data-theme="nord"]').getAttribute('aria-pressed') !== 'true') throw Error('Picking a theme in Settings did not apply it');
  document.querySelector('.theme-card[data-theme="' + startTheme + '"]').click();
  // Shortcuts: click one, press new keys, and they work at once and show in the sidebar; keys already taken move over,
  // and Reset all brings the defaults back. The test shares the app's saved settings, so it puts yours back.
  const savedShortcuts = localStorage.getItem('shortcuts');
  document.querySelector('#settings-tab-chats').click();
  {
    const choice = () => document.querySelector('#chats-list input');
    await until(() => choice() && !choice().disabled && choice().value === '64,000', 'Settings does not show the reply limit');
    choice().value = 'lots'; choice().onchange();
    if (choice().value !== '64,000' || readReplyLimit('64k') !== 64000 || readReplyLimit('1.5k') !== 1500 || readReplyLimit('200 000') !== 200000 || readReplyLimit('5') !== 1000) throw Error('The reply limit reads a number wrong');
    document.querySelector('#chats-list .info-button').click();
    if (!document.querySelector('#chats-list .info-bubble').matches(':popover-open')) throw Error('The reply limit does not say what it is for');
    document.querySelector('#chats-list .info-bubble').hidePopover();
    choice().value = ''; choice().onchange();
    await until(async () => await pi.replyLimit() === 0, 'Settings did not save the reply limit');
    const reset = document.querySelector('#chats-list .chat-setting-reset');
    if (getComputedStyle(reset).visibility !== 'visible') throw Error('A changed reply limit has no reset');
    reset.click();
    await until(async () => await pi.replyLimit() === 64000 && choice().value === '64,000' && getComputedStyle(reset).visibility === 'hidden', 'The reply limit did not go back to its default');
    if (!await pi.setReplyLimit(5).then(() => false, () => true)) throw Error('A reply limit of 5 was accepted');
    await pi.setReplyLimit(64000);
    // Pi's own settings, below it. Here they are saved in a throwaway folder.
    const compaction = () => document.querySelector('#chats-list .pkg-switch'), warming = () => document.querySelector('#chats-list select');
    await until(() => compaction() && !compaction().disabled && !warming().disabled, () => 'Settings does not show Pi\'s chat settings: ' + document.querySelector('#chats-list').textContent);
    const before = await pi.chatSettings();
    if (compaction().checked !== before.compaction || warming().value !== before.cacheWarming) throw Error('Settings shows other chat settings than Pi has');
    compaction().click();
    await until(() => !compaction().disabled, 'Saving a chat setting did not finish');
    warming().value = 'off'; warming().onchange();
    await until(() => !warming().disabled, 'Saving the cache setting did not finish');
    const now = await pi.chatSettings();
    if (now.compaction !== !before.compaction || now.cacheWarming !== 'off') throw Error('Settings did not save Pi\'s chat settings: ' + JSON.stringify(now));
    const usual = warming().parentElement.querySelector('.chat-setting-reset');
    if (getComputedStyle(usual).visibility !== 'visible') throw Error('A changed cache setting has no reset');
    usual.click();
    await until(async () => !warming().disabled && warming().value === before.usual.cacheWarming && getComputedStyle(usual).visibility === 'hidden' && (await pi.chatSettings()).cacheWarming === before.usual.cacheWarming, 'The cache setting did not go back to its default');
    // A server with an older Texture lacks them: no rows. One whose Pi lacks a setting: no row for that one.
    const realCall = pkgCallOn, rows = () => document.querySelectorAll('#chats-list .chat-setting').length;
    try {
      pkgCallOn = async (device, method) => { if (method === 'chatSettings') throw Error('Unknown request: chatSettings'); return 64000; };
      renderChatSettings();
      await until(() => rows() === 1, 'An older server still shows Pi\'s chat settings');
      pkgCallOn = async (device, method) => method === 'chatSettings' ? { compaction: false, inProject: ['compaction'] } : 64000;
      renderChatSettings();
      await until(() => rows() === 2, 'A setting Pi does not have is shown');
      if (!/own setting/.test(document.querySelector('#chats-list').textContent)) throw Error('Settings does not say the project has its own');
    } finally { pkgCallOn = realCall; }
    renderChatSettings();
  }
  document.querySelector('#settings-tab-shortcuts').click();
  if (document.querySelector('#settings-shortcuts').hidden || document.querySelectorAll('.shortcut-row').length < 8) throw Error('The Shortcuts tab does not list the shortcuts');
  document.querySelector('#shortcuts-reset').click();
  const press = init => document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
  const keysOf = id => document.querySelector('.shortcut-row[data-id="' + id + '"] .shortcut-keys');
  keysOf('search').click();
  if (!keysOf('search').classList.contains('recording')) throw Error('Clicking a shortcut did not start recording');
  press({ key: 'Escape', code: 'Escape' });
  if (!document.querySelector('#settings-dialog').open || keysOf('search').classList.contains('recording')) throw Error('Esc while recording should cancel it, not close Settings');
  keysOf('search').click();
  press({ key: 'c', code: 'KeyC', ctrlKey: true });
  if (!document.querySelector('#shortcut-note').classList.contains('error')) throw Error('Ctrl+C was accepted as a shortcut');
  press({ key: 'j', code: 'KeyJ', ctrlKey: true });
  if (JSON.parse(localStorage.getItem('shortcuts') || '{}').search !== 'Mod+J' || !document.querySelector('.search-key').textContent.endsWith('J')) throw Error('The new shortcut for Search chats was not saved or shown');
  keysOf('usage').click();
  press({ key: 'j', code: 'KeyJ', ctrlKey: true });
  if (!keysOf('search').textContent.includes('None') || !document.querySelector('.shortcut-row[data-id="usage"]').classList.contains('changed')) throw Error('Taking keys from another shortcut did not move them');
  document.querySelector('#shortcuts-reset').click();
  if (localStorage.getItem('shortcuts') || !document.querySelector('.search-key').textContent.endsWith('K')) throw Error('Reset all did not bring the default shortcuts back');
  keysOf('search').click();
  press({ key: 'j', code: 'KeyJ', ctrlKey: true });
  document.querySelector('#settings-close').click();
  if (document.querySelector('#settings-dialog').open) throw Error('Settings did not close');
  press({ key: 'j', code: 'KeyJ', ctrlKey: true });
  if (document.activeElement !== document.querySelector('#chat-search')) throw Error('The changed shortcut (Ctrl+J) did not search chats');
  press({ key: ',', code: 'Comma', ctrlKey: true });
  if (!document.querySelector('#settings-dialog').open) throw Error('Ctrl+, did not open Settings');
  document.querySelector('#shortcuts-reset').click();
  if (savedShortcuts) localStorage.setItem('shortcuts', savedShortcuts); else localStorage.removeItem('shortcuts');
  document.querySelector('#settings-dialog').close();
  document.querySelector('#new').click();
  // The in-chat search stays open while used, and ends with a click anywhere else.
  document.querySelector('#find-toggle').click();
  const pointer = target => target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  pointer(document.querySelector('#find-input'));
  if (document.querySelector('#find-bar').hidden) throw Error('A click in the search field closed the search');
  pointer(document.querySelector('#prompt'));
  if (!document.querySelector('#find-bar').hidden) throw Error('Clicking outside the search did not close it');
  // Startup notices from extensions fold into one closed group; an error notice stays on its own.
  for (const [message, notifyType] of [['Loaded: full', 'info'], ['\x1b[2mSession ID: 123\x1b[22m', 'info'], ['Tools ready', 'info']])
    onEvent({ type: 'extension_ui_request', method: 'notify', message, notifyType, chatId: active.id });
  const groups = active.el.querySelectorAll('details.notice-group');
  if (groups.length !== 1 || groups[0].open || groups[0].querySelector('.notice-title').textContent !== '3 Pi notices'
    || groups[0].querySelector('.notice-meta').textContent !== 'Loaded: full' || groups[0].textContent.includes('\x1b')) throw Error('Notices did not fold into one group: ' + active.el.innerHTML);
  if (document.querySelector('#welcome').hidden) throw Error('Notices hid the welcome screen of a new chat');
  onEvent({ type: 'extension_ui_request', method: 'notify', message: 'Broken', notifyType: 'error', chatId: active.id });
  if (active.el.querySelectorAll('details.notice-group').length !== 1 || !active.el.lastElementChild.textContent.includes('Broken') || active.el.lastElementChild.matches('details'))
    throw Error('Error notice was folded away');
  const footer = document.querySelector('#model').textContent;
  if (active.model && (footer !== (active.model.name ?? active.model.id) + ' · ' + active.thinking)) throw Error('Footer does not show the model and thinking level: ' + footer);
  // The thinking level and the model are picked from menus in the footer.
  if (active.model) {
    const levelButton = document.querySelector('#thinking-level');
    levelButton.click();
    await until(() => !document.querySelector('#picker').hidden && document.querySelectorAll('#picker-list li').length > 1, 'Thinking menu did not open');
    const current = document.querySelector('#picker-list li[aria-checked="true"]')?.textContent;
    if (current !== active.thinking + '✓' && current !== active.thinking) throw Error('Thinking menu does not mark the current level: ' + current);
    const other = [...document.querySelectorAll('#picker-list li')].find(li => li.getAttribute('aria-checked') !== 'true' && li.textContent === 'low' || li.textContent === 'high' && li.getAttribute('aria-checked') !== 'true');
    const wanted = other.textContent;
    other.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await until(() => active.thinking === wanted && levelButton.textContent === wanted, 'Picking a thinking level did not set it');
    // It is remembered for this model, to come back when you switch to it again.
    if (JSON.parse(localStorage.getItem('thinkingByModel') || '{}')[thinkingKey(active.model)] !== wanted) throw Error('The thinking level was not remembered for the model');
    document.querySelector('#model-name').click();
    await until(() => !document.querySelector('#picker').hidden && document.querySelector('#picker-list li[aria-checked="true"]'), 'Model menu did not open with the current model marked');
    // A model's provider shows as its logo where there is one, still named for screen readers; Sign in comes last.
    const modelRow = document.querySelector('#picker-list li[aria-checked="true"]');
    if (providerMarkFor(active.model.provider) ? modelRow.querySelector('.picker-mark .sr-only')?.textContent !== active.model.provider : !modelRow.querySelector('.picker-note'))
      throw Error('Model menu shows the provider wrongly: ' + modelRow.innerHTML);
    if (document.querySelector('#picker-list li:last-child')?.textContent !== 'Sign in to a provider…') throw Error('Model menu has no Sign in entry');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    if (!document.querySelector('#picker').hidden) throw Error('Escape did not close the model menu');
  }
  clear(active);
  await until(() => document.querySelector('#history').textContent.includes('Fixture chat'), 'Chat history did not list the saved session');
  const historyOrder = [...document.querySelectorAll('#history button')].map(b => b.textContent);
  if (!(historyOrder.findIndex(t => t.startsWith('Older chat')) > historyOrder.findIndex(t => t.startsWith('Fixture chat'))))
    throw Error('History is not sorted by your last message: ' + historyOrder.join(' | '));
  // Chats of your other folders follow this folder's, under their folder's name.
  const otherFolder = [...document.querySelectorAll('#history .history-folder')].find(label => label.title === '/tmp/texture-smoke-other');
  if (!otherFolder || otherFolder.nextElementSibling?.querySelector('button')?.dataset.path?.endsWith('fixture-copy.jsonl') !== true)
    throw Error('History did not list the other folder’s chat under its name');
  [...document.querySelectorAll('#history button')].find(b => b.textContent.includes('Fixture chat')).click();
  await until(() => document.querySelector('#transcript').textContent.includes('Fixture reply.'), 'Opening a saved chat did not show its messages');
  // The chat is first shown from its file (the path back from the latest entry), then kept when Pi's copy matches.
  const fixtureFile = sessions.find(s => s.name === 'Fixture chat').path;
  const fromFile = await pi.readTranscript(fixtureFile);
  if (fromFile.map(m => m.role).join(',') !== 'user,assistant,toolResult,assistant,user,assistant') throw Error('Reading the chat from its file is wrong: ' + JSON.stringify(fromFile));
  await until(() => !active.opening, 'Fixture chat did not finish opening');
  if (active.el.querySelectorAll('.message.user').length !== 2 || active.el.textContent.split('Fixture reply.').length !== 2) throw Error('Opening the chat showed it twice: ' + active.el.textContent);
  const shown = document.querySelector('#transcript').textContent;
  if (!shown.includes('List the files') || !shown.includes('Worked') || !shown.includes('1 step') || !shown.includes('Ran ')) throw Error('Saved chat was not fully shown: ' + shown);
  // Its tool call folds into one closed "Worked" block, which holds the step; no step is left running.
  const block = active.el.querySelector('.message.work');
  if (!block || block.querySelector('.work-block').open || block.classList.contains('live') || block.querySelector('.work-step.running')) throw Error('The tool call did not fold into a finished block: ' + block?.outerHTML);
  // The step's command and output have a Copy button, as code in the chat has.
  if (block.querySelector('.step-detail')?.parentElement.querySelector(':scope > .code-copy')?.getAttribute('aria-label') !== 'Copy code') throw Error('A step has no Copy button: ' + block.outerHTML);
  await until(() => document.querySelector('#history .active')?.textContent.includes('Fixture chat'), 'Opened chat is not highlighted in history');
  if (document.querySelector('#chat-title').textContent !== 'Fixture chat' || !document.title.startsWith('Fixture chat')) throw Error('Top bar does not name the chat: ' + document.querySelector('#chat-title').textContent);
  // Rename it from the top bar: Escape keeps the name, Enter saves the new one.
  const renameTo = async (name, key) => {
    await until(() => !document.querySelector('#rename').disabled, 'Rename stayed disabled');
    document.querySelector('#rename').click();
    const input = document.querySelector('#title-input');
    if (input.hidden || input.value !== document.querySelector('#chat-title').textContent) throw Error('Rename did not open with the current name');
    input.value = name;
    input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  };
  await renameTo('Ignored name', 'Escape');
  if (document.querySelector('#chat-title').textContent !== 'Fixture chat' || !document.querySelector('#title-input').hidden) throw Error('Escape did not cancel renaming');
  await renameTo('Renamed chat', 'Enter');
  await until(() => document.querySelector('#chat-title').textContent === 'Renamed chat', 'Renaming did not change the top bar');
  await until(async () => (await rpc('get_state')).sessionName === 'Renamed chat', 'Pi did not get the new session name');
  await renameTo('Fixture chat', 'Enter');
  await until(() => document.querySelector('#chat-title').textContent === 'Fixture chat', 'Renaming back did not work');
  // While Pi works there is a stop button next to Send, and what you send is queued above the message box.
  const send = document.querySelector('#send'), stop = document.querySelector('#stop'), queueList = document.querySelector('#queue');
  if (!stop.hidden || !queueList.hidden) throw Error('Stop or the queue shows while Pi is idle');
  {
    // A stand-in for the chat calls, which notes them and answers as queue.cjs does.
    const chat = active, calls = [], realApi = api, whole = { message: 'Second\nmessage', images: [{ type: 'image', mimeType: 'image/png', name: 'dot.png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' }] };
    const stub = { ...pi, prompt: async (...args) => { calls.push(['prompt', args[1]]); }, abort: async () => { calls.push(['abort']); },
      queue: async (id, action, item) => { calls.push([action, item]); return action === 'take' ? whole : true; } };
    api = () => stub;
    const called = expected => until(() => JSON.stringify(calls.at(-1)) === JSON.stringify(expected), () => 'Queue call: expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(calls));
    const queue = (held, ...items) => onEvent({ type: 'texture_queue', chatId: chat.id, queue: { held, items: items.map(([id, text, more]) => ({ id, text, images: 0, going: false, ...more })) } });
    const rows = () => [...queueList.children], button = (row, name) => rows()[row].querySelector('.queue-' + name);
    const box = document.querySelector('#prompt');
    onEvent({ type: 'agent_start', chatId: chat.id });
    if (stop.hidden || stop.disabled || send.disabled || send.type !== 'submit' || send.getAttribute('aria-label') !== 'Queue') throw Error('No Stop next to Send while Pi works');
    box.value = 'First message';
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await called(['prompt', 'First message']);
    if (box.value || !chat.busy) throw Error('Queueing a message did not clear the box, or stopped the chat');
    // A command that changes the session waits, and stays in the box.
    box.value = '/compact';
    document.querySelector('#composer').requestSubmit();
    if (box.value !== '/compact' || !chat.el.textContent.includes('/compact has to wait')) throw Error('/compact ran while Pi was working');
    box.value = '';
    queue(false, ['a', 'First message'], ['b', '> quoted\n\nSecond\nmessage', { images: 1 }], ['c', 'Third message', { going: true }]);
    if (queueList.hidden || rows().map(r => r.querySelector('.queue-text').textContent).join('|') !== 'First message|Second message|Third message') throw Error('Queue rows are wrong: ' + queueList.textContent);
    if (rows()[1].querySelector('.queue-images').textContent !== '1' || button(2, 'send') || !rows()[2].textContent.includes('Sending')) throw Error('Queue does not show images or what is being sent');
    if (queueList.getBoundingClientRect().bottom > document.querySelector('#composer').getBoundingClientRect().top) throw Error('The queue is not above the message box');
    if (button(0, 'send').textContent !== 'Steer') throw Error('No Steer button while Pi works');
    button(0, 'send').click();
    await called(['steer', 'a']);
    button(0, 'remove').click();
    await called(['take', 'a']);
    // Editing puts it back in the box, with its images, before what is there.
    box.value = 'typed';
    button(1, 'edit').click();
    await until(() => box.value === 'Second\nmessage\n\ntyped' && attachments.length === 1, () => 'Editing did not fill the box: ' + JSON.stringify(box.value));
    box.value = ''; attachments = []; renderAttachments();
    // A queued message going next is not the end: the chat stays busy.
    onEvent({ type: 'agent_settled', chatId: chat.id, queued: true });
    if (!chat.busy || stop.hidden) throw Error('The chat stopped between queued messages');
    // Stop: the queue stays and waits, with Send in place of Steer.
    stop.click();
    await called(['abort']);
    if (!stop.disabled) throw Error('Stop can be pressed twice');
    queue(true, ['a', 'First message']);
    onEvent({ type: 'agent_settled', chatId: chat.id });
    if (!stop.hidden || send.getAttribute('aria-label') !== 'Send' || rows().length !== 1 || button(0, 'send').textContent !== 'Send') throw Error('The queue did not stay after Stop');
    button(0, 'send').click();
    await called(['steer', 'a']);
    queue(false);
    if (!queueList.hidden) throw Error('An empty queue still shows');
    api = realApi;
    if (await pi.queue(chat.id, 'take', 'none') !== null) throw Error('The app does not reach the queue');
    chat.el.querySelectorAll('.notice').forEach(n => n.remove());
    controls();
  }
  // The to-do list a package keeps shows in the chat, above what Pi is doing, read from its tool's results, until all is done.
  {
    const chat = active, box = () => chat.el.querySelector('.todos');
    const todo = (...tasks) => onEvent({ type: 'tool_execution_end', chatId: chat.id, toolCallId: 'todo-1', toolName: 'todo', isError: false,
      result: { content: [], details: { action: 'update', nextId: 9, tasks: tasks.map(([subject, status, activeForm], i) => ({ id: i + 1, subject, status, activeForm })) } } });
    const line = () => box().querySelector('summary').textContent;
    if (box()) throw Error('A to-do list shows without one');
    todo(['Read it', 'completed'], ['Write it', 'in_progress', 'Writing it'], ['Dropped', 'deleted'], ['Test it', 'pending']);
    if (!box() || box().open || line() !== 'Writing it1 of 3') throw Error('The to-do list is wrong: ' + line());
    box().querySelector('summary').click();
    if (!box().open || [...box().querySelectorAll('li')].map(li => li.className + ' ' + li.textContent).join('|') !== 'done Read it|doing Write it|todo Test it') throw Error('The open to-do list is wrong: ' + box().querySelector('ul').innerHTML);
    todo(['Read it', 'completed'], ['Test it', 'pending']);
    if (!box().open || line() !== 'Test it1 of 2') throw Error('The to-do list did not follow: ' + line());
    onEvent({ type: 'tool_execution_end', chatId: chat.id, toolCallId: 'todo-2', toolName: 'todo', isError: false, result: { content: [], details: { tasks: 'something else' } } });
    if (line() !== 'Test it1 of 2') throw Error('A result it does not know changed the to-do list');
    // It goes along with the work: above the newest line.
    showWaiting(chat);
    if (box().nextElementSibling !== chat.waiting?.line) throw Error('The to-do list is not above the Thinking line');
    const work = workBlock(chat);
    if (box().nextElementSibling !== work.el || !box().open) throw Error('The to-do list did not go along with the work');
    chat.work = null; work.el.remove();
    todo(['Read it', 'completed'], ['Test it', 'completed']);
    if (box()) throw Error('A finished to-do list stayed');
    // Not while a chat is opening.
    chat.opening = true; todo(['Later', 'pending']); const early = box(); chat.opening = false; renderTodos();
    if (early || !box()) throw Error('The to-do list shows while its chat opens');
    chat.todos = null; renderTodos();
  }
  // The browser beside the chat: opens with its button, takes an address, steps aside for an open file, and closes.
  {
    const toggle = document.querySelector('#browser-toggle'), pane = document.querySelector('#browser-pane'), bar = () => document.querySelector('#window-controls').closest('aside');
    toggle.click();
    await until(() => !pane.hidden && toggle.getAttribute('aria-pressed') === 'true' && bar() === pane, 'The browser did not open');
    const address = pane.querySelector('input'), problem = pane.querySelector('.browser-problem');
    address.value = 'not an address'; pane.querySelector('form').requestSubmit();
    await until(() => /not a web address/.test(problem.textContent) && !problem.hidden, 'A wrong address was not refused');
    address.value = 'localhost:9'; pane.querySelector('form').requestSubmit();
    await until(() => /did not load/.test(problem.textContent), 'A page that does not load says nothing');
    pane.querySelector('.browser-close').click();
    await until(() => pane.hidden && !bar() && toggle.getAttribute('aria-pressed') === 'false', 'The browser did not close');
    if (document.body.classList.contains('file-full')) throw Error('The closed browser left the window full screen');
  }
  // What Pi scheduled from the chat has a card with Undo, and is on the Scheduled page.
  {
    const chat = active, card = () => [...chat.el.querySelectorAll('.schedule-card')].at(-1), undo = () => [...card().querySelectorAll('button')].at(-1);
    const list = async () => (await pi.tasks()).tasks.filter(t => t.name === 'From the chat');
    const made = (action, task, before) => onEvent({ type: 'tool_execution_end', chatId: chat.id, toolCallId: 'plan-1', toolName: 'schedule_task', isError: false,
      result: { content: [], details: { action, before, task: { id: task.id, name: task.name, when: task.when, zone: task.zone, next: task.next, reminder: false } } } });
    const cwd = (await pi.taskFolders())[0].cwd, fields = { name: 'From the chat', prompt: 'Look', cwd, model: null, when: { type: 'daily', time: '09:00' }, zone: taskZone() };
    await pi.saveTask(fields);
    const [task] = await list(), before = { ...fields, id: task.id, enabled: true };
    made('create', task);
    if (!/^From the chat(Today|Tomorrow) .*09:00.* · Daily/.test(card().querySelector('.schedule-open').textContent) || undo().hidden) throw Error('The scheduled card is wrong: ' + card().textContent);
    undo().click();
    await until(async () => !(await list()).length && card().classList.contains('gone') && undo().hidden, () => 'Undo did not take the task back: ' + card().textContent);
    made('delete', task, before);
    if (!card().textContent.includes('Deleted') || undo().hidden) throw Error('The card of a deleted task is wrong: ' + card().textContent);
    undo().click();
    await until(async () => (await list()).length === 1 && card().textContent.includes('Undone'), () => 'Undo did not put the task back: ' + card().textContent);
    const [back] = await list();
    await pi.saveTask({ ...fields, id: back.id, when: { type: 'daily', time: '10:00' } });
    made('update', { ...back, when: { type: 'daily', time: '10:00' } }, { ...before, id: back.id });
    undo().click();
    await until(async () => (await list())[0].when.time === '09:00', 'Undo did not change the task back');
    await pi.deleteTask(back.id);
    onEvent({ type: 'tool_execution_end', chatId: chat.id, toolCallId: 'plan-2', toolName: 'schedule_task', isError: false, result: { content: [], details: { action: 'list' } } });
    if (chat.el.querySelectorAll('.schedule-card').length !== 3) throw Error('Looking at the schedule made a card');
    chat.el.querySelectorAll('.schedule-card').forEach(c => c.remove());
  }
  // What Pi watches: a row with its time and Stop at the end of the chat, and what it printed as a folded line.
  {
    const chat = active, box = document.querySelector('#monitors'), state = monitors => onEvent({ type: 'texture_monitors', chatId: chat.id, monitors, pending: false });
    state([{ id: 'm1', name: 'Dev server', command: 'npm run dev', minutes: 10, ran: 65_000 }]);
    if (box.hidden || box.children.length !== 1 || !/^Dev server1:0\d$/.test(box.textContent) || !box.querySelector('button[aria-label="Stop Dev server"]')) throw Error('The monitor is not shown: ' + box.textContent);
    if (!document.querySelector('#scroll').contains(box) || chat.el.compareDocumentPosition(box) !== Node.DOCUMENT_POSITION_FOLLOWING) throw Error('The monitor is not at the end of the chat');
    if (canHandOver(chat, chat.device)) throw Error('Another chat could take the Pi of one that watches');
    box.querySelector('button').click();
    if (!box.querySelector('button').disabled) throw Error('Stop can be pressed twice');
    const users = chat.el.querySelectorAll('.message.user').length;
    onEvent({ type: 'message_start', chatId: chat.id, message: { role: 'custom', customType: 'texture-monitor', content: 'x', details: { events: [
      { id: 'm1', name: 'Dev server', lines: ['<b>one</b>', 'two'], left: 3 }, { id: 'm2', name: 'Build', lines: [], left: 0, end: { how: 'done', code: 2, text: 'ended with exit code 2' } }] } } });
    const rows = [...chat.el.querySelectorAll('.monitor-event')];
    if (rows.length !== 2 || rows[0].querySelector('summary').textContent !== 'Dev servertwo' || rows[0].querySelector('pre').textContent !== '… 3 earlier lines\n<b>one</b>\ntwo') throw Error('The event is wrong: ' + rows.map(r => r.textContent));
    if (rows[1].querySelector('.monitor-end.failed')?.textContent !== 'Exit 2' || chat.el.querySelectorAll('.message.user').length !== users) throw Error('The end of a monitor is wrong: ' + rows[1].textContent);
    rows[0].closest('.message').remove();
    // One that wakes Pi: the to-do list stays right above the line that says Pi is thinking.
    const todos = chat.todos;
    chat.todos = [{ text: 'Watch', state: 'todo', now: '' }]; showWaiting(chat); renderTodos(chat);
    onEvent({ type: 'message_start', chatId: chat.id, message: { role: 'custom', customType: 'texture-monitor', content: 'x', details: { events: [{ id: 'm1', name: 'Dev server', lines: ['three'], left: 0 }] } } });
    const tail = [...chat.el.children].slice(-3);
    if (!tail[0].matches('.monitor-message') || !tail[1].matches('.todos') || tail[2] !== chat.waiting.line) throw Error('The event is not above the to-do list: ' + tail.map(e => e.className));
    dropWaiting(chat); tail[0].remove(); chat.todos = todos; renderTodos(chat);
    state([]);
    if (!box.hidden || !canHandOver(chat, chat.device)) throw Error('A monitor that ended is still there');
  }
  // Copy takes a whole message: your text, or Pi's reply as written.
  document.querySelector('#transcript .message.user .copy-button').click();
  await until(async () => await $$smokeCopied() === 'List the files', 'Copying your message failed');
  const replyCopy = [...document.querySelectorAll('#transcript .message.assistant')].find(a => a.textContent.includes('Fixture reply.')).querySelector('.copy-button');
  replyCopy.click();
  await until(async () => await $$smokeCopied() === 'Fixture reply.' && replyCopy.dataset.state === 'copied', 'Copying a reply failed');
  // Fork from one of your messages: a new chat up to just before it, the message in the box, the original kept.
  const forkSource = active;
  forkSource.el.querySelector('.message.user .fork-button').click();
  await until(() => active !== forkSource && active.ready && !active.opening, 'Fork did not open a new chat');
  await until(() => document.querySelector('#prompt').value === 'List the files', 'Fork did not put the message in the box: ' + JSON.stringify(document.querySelector('#prompt').value));
  if (active.el.querySelector('.message.user') || !active.el.textContent.includes('Forked.')) throw Error('Fork chat is wrong: ' + active.el.textContent);
  if (!document.querySelector('#history').textContent.includes('Fixture chat')) throw Error('The original chat disappeared after forking');
  // Fork from Pi's reply: branches at your next message with an empty box, or clones when it is the latest reply.
  const forkReply = async (replyText, label) => {
    // Without saved sessions (--no-session) a fork reports the file it came from, so leave it before reopening.
    document.querySelector('#new').click();
    await until(() => active.ready && !active.el.childElementCount, 'New chat before ' + label + ' did not start');
    // Forks keep the original's name, marked ↳; reopen the original.
    [...document.querySelectorAll('#history button')].find(b => b.textContent.startsWith('Fixture chat')).click();
    await until(() => active.el.textContent.includes('Second answer.') && !active.opening, 'Could not reopen the fixture chat for ' + label);
    const source = active;
    const reply = [...source.el.querySelectorAll('.message.assistant')].find(a => a.textContent.includes(replyText));
    reply.querySelector('.fork-button').click();
    await until(() => active !== source && active.ready && !active.opening && active.el.textContent.includes('Forked'), label + ' did not open a new chat');
    if (document.querySelector('#prompt').value) throw Error(label + ' did not leave the box empty: ' + document.querySelector('#prompt').value);
    return active.el.textContent;
  };
  const afterFirst = await forkReply('Fixture reply.', 'Fork after an earlier reply');
  if (!afterFirst.includes('Fixture reply.') || afterFirst.includes('Second question') || !afterFirst.includes('Forked after that reply')) throw Error('Fork after an earlier reply is wrong: ' + afterFirst);
  const afterLast = await forkReply('Second answer.', 'Fork after the latest reply');
  if (!afterLast.includes('Second question') || !afterLast.includes('Second answer.')) throw Error('Fork after the latest reply is wrong: ' + afterLast);
  // A saved fork reopens from history with its own conversation.
  document.querySelector('#new').click();
  await until(() => active.ready && !active.el.childElementCount, 'New chat before reopening a fork did not start');
  const forkRow = [...document.querySelectorAll('#history button')].find(b => b.textContent.startsWith('↳ Fixture chat'));
  if (!forkRow?.title.startsWith('Fork of Fixture chat')) throw Error('Fork is not marked in history: ' + document.querySelector('#history').textContent);
  // Two saved forks: the branch after the first reply, and the clone after the latest. Each reopens with its own messages.
  // Picked by path: opening a chat touches its file, which can reorder the list.
  const forkContents = [];
  await refreshHistory();
  await until(() => [...document.querySelectorAll('#history button')].filter(b => b.textContent.startsWith('↳ Fixture chat')).length >= 2, 'Both forks did not show in history');
  const forkPaths = [...document.querySelectorAll('#history button')].filter(b => b.textContent.startsWith('↳ Fixture chat')).map(b => b.dataset.path);
  for (const path of forkPaths) {
    const row = [...document.querySelectorAll('#history button')].find(b => b.dataset.path === path);
    if (row.disabled) { forkContents.push(active.el.textContent); continue; }
    row.click();
    // The chat comes on screen once its conversation is read, so wait for that one rather than any.
    await until(() => active.sessionFile === path && active.el.textContent.includes('Fixture reply.') && !active.opening, 'Reopened fork did not show its conversation: ' + active.el.textContent);
    forkContents.push(active.el.textContent);
  }
  if (!forkContents.some(t => !t.includes('Second question')) || !forkContents.some(t => t.includes('Second answer.'))) throw Error('Reopened forks are wrong: ' + JSON.stringify(forkContents) + ' · history: ' + [...document.querySelectorAll('#history button')].map(b => b.textContent + ' (' + (b.dataset.path ?? '').split('/').pop() + ')').join(' | '));
  // The original lists its forks where they branched; a fork links back to the original.
  [...document.querySelectorAll('#history button')].find(b => b.textContent.startsWith('Fixture chat')).click();
  await until(() => active.el.textContent.includes('Second answer.') && !active.opening && active.el.querySelectorAll('.fork-links').length === 2, 'The original did not list its forks: ' + active.el.textContent);
  const [branchRow, endRow] = active.el.querySelectorAll('.fork-links');
  if (!branchRow.nextElementSibling?.textContent.includes('Second question')) throw Error('Fork links are not before the message they branched at');
  if (endRow.nextElementSibling) throw Error('The copy of the whole chat is not listed at the end');
  const original = active, clonePath = endRow.querySelector('button').dataset.path;
  endRow.querySelector('button').click();
  await until(() => active !== original && active.sessionFile === clonePath && !active.opening, 'Fork link did not open the fork');
  await until(() => !document.querySelector('#fork-banner').hidden && document.querySelector('#fork-banner').textContent.includes('Forked from') && document.querySelector('#fork-banner').textContent.includes('Fixture chat'), 'Fork did not show where it came from');
  document.querySelector('#fork-banner button').click();
  await until(() => active.el.textContent.includes('Second answer.') && !active.opening && active.el.querySelector('.fork-links button.flash'), 'Forked-from link did not go back to the original');
  if (!document.querySelector('#fork-banner').hidden) throw Error('The original shows a forked-from bar');
  document.querySelector('#prompt').value = '';
  document.querySelector('#new').click();
  await until(() => active.ready && !active.opening && !document.querySelector('#transcript').textContent, 'New chat after opening history did not clear');
  // References become clickable: existing paths open in their app (runnable files are revealed), web links in the browser.
  $$onEventForSmoke({ type: 'message_start', message: { role: 'user', content: 'Check @main.cjs please' } });
  $$onEventForSmoke({ type: 'message_start', message: { role: 'assistant' } });
  $$onEventForSmoke({ type: 'message_end', message: { role: 'assistant', content: 'See `renderer.js:12`, README.md, [the docs](README.md), ~/nothing-here.md, missing.txt and https://example.com/page.' } });
  const links = () => [...active.el.querySelectorAll('a')].map(a => a.textContent + '=' + (a.dataset.path ?? a.getAttribute('href')));
  await until(() => links().length >= 5, 'Paths were not turned into links: ' + JSON.stringify(links()));
  const shownLinks = links().join(' ');
  for (const expected of ['main.cjs=', 'renderer.js:12=', 'README.md=', 'the docs=README.md', 'https://example.com/page=https://example.com/page']) {
    if (!shownLinks.includes(expected)) throw Error('Missing link ' + expected + ' in ' + shownLinks);
  }
  if (/missing\.txt|nothing-here/.test(shownLinks)) throw Error('A path that does not exist was linked: ' + shownLinks);
  if (!active.el.querySelector('a.file-link code')) throw Error('Inline code path lost its code styling');
  const opened = await pi.openPath(active.el.querySelector('a.file-link').dataset.path);
  if (opened.action !== 'open') throw Error('A document was not opened: ' + JSON.stringify(opened));
  const revealed = await pi.openPath((await $$smokeDataDir()) + '/smoke-run.sh');
  if (revealed.action !== 'reveal') throw Error('A runnable file was opened instead of shown in its folder: ' + JSON.stringify(revealed));
  if ((await pi.openExternal('https://example.com/page')).action !== 'external') throw Error('Web link did not open externally');
  clear();
  // Reply: the right-click menu offers Reply for chat text (the floating button is for browsers), which puts it above
  // the message box; it goes out as a Markdown quote.
  $$onEventForSmoke({ type: 'message_start', message: { role: 'assistant' } });
  $$onEventForSmoke({ type: 'message_end', message: { role: 'assistant', content: 'First line to quote.\n\nSecond line to quote.\n\nNot this one.' } });
  const paragraphs = active.el.querySelectorAll('.assistant p');
  document.querySelector('#prompt').value = 'Earlier draft';
  document.activeElement.blur(); // the user's selection in the chat moves focus out of the message box
  const range = document.createRange();
  range.setStart(paragraphs[0].firstChild, 0);
  range.setEnd(paragraphs[1].firstChild, paragraphs[1].textContent.length);
  getSelection().removeAllRanges(); getSelection().addRange(range);
  await new Promise(r => setTimeout(r, 100));
  if (!document.querySelector('#quote').hidden) throw Error('The desktop app showed the floating Reply button');
  if (window.textureCanReply() !== true) throw Error('The right-click menu would not offer Reply for chat text');
  window.textureReply();
  const quoted = withReplies(document.querySelector('#prompt').value);
  if (document.querySelector('#reply-preview').hidden || !/^> First line to quote\.\n>\n> Second line to quote\.\n\nEarlier draft$/.test(quoted)) throw Error('Reply was not added as expected: ' + JSON.stringify(quoted));
  if (!document.querySelector('#quote').hidden || !getSelection().isCollapsed) throw Error('Quote button or selection was left behind');
  document.querySelector('#prompt').value = '';
  document.querySelector('#reply-drop').click();
  if (!document.querySelector('#reply-preview').hidden || withReplies('x') !== 'x') throw Error('× did not drop the reply');
  document.activeElement.blur();
  range.selectNodeContents(paragraphs[2]); getSelection().removeAllRanges(); getSelection().addRange(range);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Q', ctrlKey: true, shiftKey: true, bubbles: true }));
  if (withReplies('') !== '> Not this one.\n\n') throw Error('Ctrl+Shift+Q did not reply: ' + JSON.stringify(withReplies('')));
  document.querySelector('#prompt').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  if (replies.length || !document.querySelector('#reply-preview').hidden) throw Error('Escape did not drop the reply');
  clear();
  // A working chat keeps running in the background while another chat is in front.
  const first = active;
  $$onEventForSmoke({ type: 'agent_start' });
  document.querySelector('#prompt').value = 'draft in first chat';
  document.querySelector('#new').click();
  await until(() => active !== first && active.ready, 'Could not open a new chat while the first was working');
  if (!chats.has(first.id) || !first.el.hidden) throw Error('The working chat was closed or left visible');
  if (document.querySelector('#prompt').value) throw Error('The new chat did not start with an empty message box');
  await until(() => document.querySelector('#history .history-working'), 'History did not show the chat still working');
  $$onEventForSmoke({ type: 'message_start', chatId: first.id, message: { role: 'user', content: 'Background question' } });
  if (document.querySelector('#transcript').textContent.includes('Background question') && !first.el.hidden) throw Error('Background output leaked into the chat in front');
  if (!first.el.textContent.includes('Background question')) throw Error('Background chat did not receive its own output');
  [...document.querySelectorAll('#history button')].find(b => b.querySelector('.history-working')).click();
  if (active !== first || document.querySelector('#prompt').value !== 'draft in first chat') throw Error('Switching back did not restore the working chat and its draft');
  if (document.querySelector('#status').textContent !== 'Working…') throw Error('The working chat did not show as working: ' + document.querySelector('#status').textContent);
  $$onEventForSmoke({ type: 'agent_settled', chatId: first.id });
  clear();
  document.querySelector('#prompt').value = '';
  const box = document.querySelector('#prompt');
  box.value = 'Look at';
  box.setSelectionRange(box.value.length, box.value.length);
  document.querySelector('#attach').click();
  await until(() => document.querySelector('#attachments .attachment'), '+ did not attach the picked image');
  if (!/^Look at @(\S*\/)?main\.cjs $/.test(box.value)) throw Error('+ did not insert the picked file as a reference: ' + JSON.stringify(box.value));
  if (!document.querySelector('#attachments').textContent.includes('smoke pixel.png') || !document.querySelector('#attachments img').src.startsWith('data:image/png;base64,')) throw Error('Image attachment chip is wrong');
  document.querySelector('#attachments .attachment button').click();
  if (!document.querySelector('#attachments').hidden) throw Error('Removing the image attachment failed');
  $$onEventForSmoke({ type: 'message_start', message: { role: 'user', content: [{ type: 'text', text: 'Line one\nLine two' }, { type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' }] } });
  const sentImage = document.querySelector('.user .message-images img');
  await until(() => sentImage?.complete && sentImage.naturalWidth === 1, 'Attached image did not show in the sent message');
  box.value = '';
  clear();
  box.value = '/'; box.dispatchEvent(new Event('input'));
  if (document.querySelector('#command-menu').hidden || !document.querySelector('#command-menu').textContent.includes('/compact')) throw Error('Slash command menu did not open');
  box.value = '/comp'; box.dispatchEvent(new Event('input'));
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  if (box.value !== '/compact ' || !document.querySelector('#command-menu').hidden) throw Error('Slash command completion failed: ' + box.value);
  const notices = () => [...document.querySelectorAll('.notice')].map(n => n.textContent).join('\n');
  const run = async (command, expected) => {
    box.value = command;
    document.querySelector('#composer').requestSubmit();
    await until(() => notices().includes(expected), command + ' did not report "' + expected + '"');
  };
  await run('/name Smoke test', 'Session renamed to Smoke test.');
  await run('/name', 'Session name: Smoke test');
  await run('/session', 'Messages: 0 from you');
  await run('/settings', "needs Pi's terminal interface");
  const menuText = () => document.querySelector('#command-menu').hidden ? '' : document.querySelector('#command-menu').textContent;
  const typeIn = value => { box.value = value; box.setSelectionRange(value.length, value.length); box.dispatchEvent(new Event('input')); };
  typeIn('/thinking ');
  // Which levels depends on the model (one that always reasons has no "off"); any of Pi's levels will do.
  await until(() => /off|minimal|low|medium|high/.test(menuText()), () => '/thinking levels were not suggested: ' + JSON.stringify(menuText()));
  typeIn('/model ');
  await until(() => menuText().includes('current'), '/model did not suggest models with the current one marked');
  typeIn('Look at @mai');
  await until(() => menuText().includes('@main.cjs'), '@ file completion did not suggest main.cjs');
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  if (!/^Look at @(\S*\/)?main\.cjs $/.test(box.value)) throw Error('@ file completion inserted ' + JSON.stringify(box.value));
  box.value = '/mod'; box.dispatchEvent(new Event('input'));
  if (!document.querySelector('#command-menu').textContent.includes('/model')) throw Error('Built-in /model missing from menu');
  box.value = '';
  clear();
  const node = document.createElement('div');
  rich(node, '**Bold** $x_i^2$ and \\(y\\).\n\n$$\\int_0^1 x^2\\,dx$$\n\n' +
    '<h2 onclick="alert(1)">HTML</h2><script>alert(1)</script>\n\n' +
    '\u0060\u0060\u0060html:Preview\n<table><tr><td>Fenced</td></tr></table>\n\u0060\u0060\u0060\n\n' +
    '\u0060\u0060\u0060js\nlet code = "$x$";\n\u0060\u0060\u0060');
  if (!node.querySelector('strong, h2') || !node.querySelector('h2') ||
      node.querySelectorAll('.katex').length !== 3 || !node.querySelector('.katex-display') ||
      !node.querySelector('pre code') || !node.querySelector('html-render[data-source]') ||
      node.querySelector('[onclick], script, pre .katex')) {
    throw Error('Rich output not rendered safely: ' + JSON.stringify({ strong: !!node.querySelector('strong'), h2: !!node.querySelector('h2'), td: !!node.querySelector('td'), math: node.querySelectorAll('.katex').length, display: !!node.querySelector('.katex-display'), code: !!node.querySelector('pre code'), artifact: !!node.querySelector('html-render[data-source]'), unsafe: !!node.querySelector('[onclick], script, pre .katex'), html: node.innerHTML }));
  }
  // Each code block has a Copy button that takes just its code.
  const codeCopy = node.querySelector('.code-block .code-copy');
  if (!codeCopy || codeCopy.getAttribute('aria-label') !== 'Copy code') throw Error('Code block has no Copy button: ' + node.innerHTML);
  document.body.append(node);
  codeCopy.click();
  await until(async () => await $$smokeCopied() === 'let code = "$x$";' && codeCopy.dataset.state === 'copied', 'Copying a code block failed');
  node.remove();
  // /login: pick a provider, pick API key, enter it; /logout signs out again. (A pretend provider, kept in memory.)
  // The starter set follows a device's first sign-in, once: not here, but after the first screens below.
  const starterKey = starterSeen('local'), savedStarter = localStorage.getItem(starterKey);
  localStorage.setItem(starterKey, '1');
  const loginFlow = () => document.querySelector('#login-flow');
  const smokeRow = () => [...document.querySelectorAll('#login-list .login-provider')].find(b => b.textContent.includes('Smoke AI'));
  await runBuiltin('login', '');
  await until(() => document.querySelector('#login-dialog').open && smokeRow(), 'Login dialog did not list providers: ' + document.querySelector('#login-list').textContent);
  // Each provider has its logo, or its initial where there is none.
  if (smokeRow().querySelector('.provider-icon.initial')?.textContent !== 'S' || !providerMarkFor('anthropic') || providerMarkFor('smoke-ai')) throw Error('Provider icons are wrong');
  // Picking it shows two cards, Sign in and API key, and starts nothing. The sign-in card opens the browser
  // (stubbed here), with the paste box open below and a switch above to the API key.
  smokeRow().click();
  const loginTabs = () => [...loginFlow().querySelectorAll('.login-tabs [role=tab]')];
  const loginCards = () => [...loginFlow().querySelectorAll('.login-choice strong')].map(c => c.textContent).join();
  if (loginCards() !== 'Sign in,API key' || loginTabs().length || login.running || !document.querySelector('#login-title').textContent.includes('Smoke AI')) throw Error('Login did not offer the two ways to sign in: ' + loginFlow().textContent);
  loginFlow().querySelector('.login-choice').click();
  await until(() => loginTabs().map(t => t.textContent + ':' + t.getAttribute('aria-selected')).join() === 'Sign in:true,API key:false' && loginFlow().textContent.includes('Waiting for the browser…') && loginFlow().querySelector('.login-paste .login-form input'), 'Account sign-in did not wait for the browser: ' + loginFlow().textContent);
  document.querySelector('#login-back').click();
  if (document.querySelector('#login-pick').hidden || loginFlow().childElementCount || document.querySelector('#login-title').textContent !== 'Sign in to a provider') throw Error('Back did not cancel the sign-in');
  smokeRow().click();
  if (loginCards() !== 'Sign in,API key') throw Error('The cards did not come back');
  loginFlow().querySelectorAll('.login-choice')[1].click();
  await until(() => loginTabs()[1]?.getAttribute('aria-selected') === 'true' && loginFlow().querySelector('.login-form input[type=password]') && !loginFlow().querySelector('.login-paste'), 'API key sign-in did not ask for the key: ' + loginFlow().textContent);
  loginFlow().querySelector('.login-form input').value = 'smoke-key';
  loginFlow().querySelector('.login-form').requestSubmit();
  // Done: the window closes and the chat says so.
  await until(() => !document.querySelector('#login-dialog').open && [...document.querySelectorAll('.login-notice')].pop()?.textContent.includes('Signed in to Smoke AI'), 'API key sign-in did not finish: ' + loginFlow().textContent);
  if ((await pi.loginProviders()).providers[0].signedIn !== 'api_key') throw Error('The backend did not record the sign-in');
  [...document.querySelectorAll('.login-notice')].pop().remove();
  // The same sign-in as a part of the first screens, whose parts then go back to the window.
  setUpModel({ installed: true });
  await until(() => document.querySelector('.setup .login-provider'), 'The first screens did not list providers');
  smokeRow().click();
  if (document.querySelector('.setup h1').textContent !== 'SSmoke AI' || document.querySelector('#login-dialog').open) throw Error('The first screens did not show the provider');
  textureWelcome.back();
  if (textureWelcome.screen !== 'signin' || document.querySelector('#login-pick').hidden) throw Error('Back did not show the providers');
  smokeRow().click();
  loginFlow().querySelectorAll('.login-choice')[1].click();
  await until(() => loginFlow().querySelector('.login-form input[type=password]'), 'The first screens did not ask for the key');
  loginFlow().querySelector('.login-form input').value = 'smoke-key';
  loginFlow().querySelector('.login-form').requestSubmit();
  await until(() => textureWelcome.screen === 'signed-in', 'The first screens did not finish the sign-in');
  {
    const choice = () => document.querySelector('.setup .chat-setting input');
    await until(() => choice() && !choice().disabled && choice().value === '64,000', 'The setup does not show the usual reply limit');
    choice().value = '32k'; choice().onchange();
    await until(async () => await pi.replyLimit() === 32000, 'The setup did not save the reply limit');
  }
  textureWelcome.close();
  // The starter set, with the fixture package in place of the real ones and one that can't install. Nothing installs until
  // the button is pressed, a failure can be left behind, and what is installed is not offered again.
  const realSet = starterSet.splice(0), fixture = await $$smokePackageDir();
  starterSet.push({ name: 'pi-smoke-catalog', about: 'Says hello.', source: fixture },
    { name: 'pi-smoke-missing', about: 'Is not there.', source: fixture + '-missing' });
  const signInFirst = async () => {
    await pi.logout('smoke-ai');
    localStorage.removeItem(starterKey);
    setUpModel({ installed: true });
    await until(() => smokeRow(), 'The first screens did not list providers again');
    smokeRow().click();
    loginFlow().querySelectorAll('.login-choice')[1].click();
    await until(() => loginFlow().querySelector('.login-form input[type=password]'), 'The first screens did not ask for the key again');
    loginFlow().querySelector('.login-form input').value = 'smoke-key';
    loginFlow().querySelector('.login-form').requestSubmit();
  };
  const starterRow = title => [...document.querySelectorAll('.starter-list li')].find(li => li.querySelector('strong').textContent === title);
  const setupButton = text => [...document.querySelectorAll('.setup-actions button')].find(b => b.textContent === text && !b.hidden);
  const ownPackages = async () => (await pi.packages()).packages.length;
  await signInFirst();
  await until(() => textureWelcome.screen === 'starter', 'The starter set did not follow the first sign-in');
  if (!setupButton('Install 2') || !setupButton('Skip') || document.querySelector('.setup-head').textContent !== 'Recommended Packages' || !starterRow('pi-smoke-catalog').textContent.includes('Says hello.')) throw Error('The starter set is wrong: ' + document.querySelector('.setup').textContent);
  for (const li of document.querySelectorAll('.starter-list li')) li.querySelector('input').click();
  if (!setupButton('Install').disabled) throw Error('The starter set would install nothing');
  setupButton('Skip').click();
  if (textureWelcome.screen !== 'signed-in' || await ownPackages()) throw Error('Skipping the starter set did not go on, or installed something');
  textureWelcome.close();
  await signInFirst();
  await until(() => textureWelcome.screen === 'starter', 'The starter set did not come back');
  showView(null); // as during setup
  // A package's page opens over the setup, without its Install, and Back returns.
  starterRow('pi-smoke-catalog').querySelector('.pkg-icon.page').click();
  await until(() => document.querySelector('#package-readme a')?.textContent === 'a link', 'A starter package has no page');
  if (!document.querySelector('#package-readme').checkVisibility()) throw Error('The page over the setup is hidden');
  if ([...document.querySelectorAll('#package-actions button')].some(b => b.textContent === 'Install' && b.offsetParent)) throw Error('The page over the setup offers Install');
  document.querySelector('#package-back').click();
  if (document.querySelector('#catalog-dialog').open || textureWelcome.screen !== 'starter') throw Error('Back did not return to the starter set');
  await until(() => document.querySelector('#packages').contains(document.querySelector('#catalog-dialog')), 'The catalog window did not go back to Packages');
  setupButton('Install 2').click();
  await until(() => setupButton('Try again'), 'The starter set did not finish: ' + document.querySelector('.setup').textContent);
  if (starterRow('pi-smoke-catalog').dataset.state !== 'done' || starterRow('pi-smoke-missing').dataset.state !== 'failed' || !document.querySelector('.setup h1').textContent.startsWith('pi-smoke-missing didn') || packageBusy) throw Error('The starter set did not say what failed: ' + document.querySelector('.setup').textContent);
  setupButton('Continue').click();
  if (textureWelcome.screen !== 'signed-in' || !document.querySelector('.setup-head').textContent.includes('Added pi-smoke-catalog.') || await ownPackages() !== 1) throw Error('The starter set did not install its package');
  textureWelcome.close();
  // Browse catalog marks the same packages.
  openCatalog('', 'packages');
  await until(() => document.querySelector('.catalog-badge.recommended')?.textContent === 'Recommended', 'The catalog does not mark a starter package');
  document.querySelector('#catalog-dialog').close();
  await pi.removePackage(fixture);
  // With everything there already, or a provider signed in, there is nothing to offer.
  starterSet.splice(0);
  await signInFirst();
  await until(() => textureWelcome.screen === 'signed-in', 'An empty starter set held up the setup');
  textureWelcome.close();
  starterSet.push(...realSet);
  savedStarter === null ? localStorage.removeItem(starterKey) : localStorage.setItem(starterKey, savedStarter);
  if (login.setup || !document.querySelector('#login-dialog').contains(loginFlow())) throw Error('The sign-in window did not get its parts back');
  // Settings › Sign-ins lists it, with Replace key and Sign out.
  openSettings('signins');
  await until(() => document.querySelector('#signins-list .signin-row')?.textContent.includes('Smoke AI'), 'Settings did not list the sign-in: ' + document.querySelector('#signins-list').textContent);
  if ([...document.querySelectorAll('#signins-list .signin-row button')].map(b => b.textContent).join() !== 'Replace key,Sign out') throw Error('Sign-in row has the wrong actions');
  document.querySelector('#settings-dialog').close();
  await runBuiltin('logout', '');
  await until(() => smokeRow()?.textContent.includes('Signed in with an API key'), 'Logout did not list the signed-in provider: ' + document.querySelector('#login-list').textContent);
  smokeRow().click();
  await until(() => document.querySelector('#login-list').textContent.includes('not signed in to any provider'), 'Logout did not sign out: ' + document.querySelector('#login-list').textContent);
  document.querySelector('#login-dialog').close();
  // Scheduled: add a task, run it now (the smoke backend writes a chat without asking a model), switch it off, delete it.
  const byId = id => document.querySelector('#' + id), taskRows = () => [...document.querySelectorAll('#scheduled-list .task')];
  byId('scheduled-nav').click();
  if (byId('scheduled').hidden || byId('chat-title').textContent !== 'Scheduled') throw Error('Scheduled did not open');
  await until(() => byId('scheduled-list').textContent.includes('at set times'), 'Scheduled is not empty at first: ' + byId('scheduled-list').textContent);
  byId('task-new').click();
  await until(() => byId('task-cwd').value === byId('cwd').title, 'The open folder is not the first project: ' + byId('task-cwd').value);
  byId('task-save').click();
  await until(() => byId('task-error').textContent.includes('Write what Pi should do'), 'An empty task was not refused');
  byId('task-prompt').value = 'Check the build';
  byId('task-repeat').querySelector('[data-type="once"]').click();
  byId('task-at').value = '2020-01-01T09:00';
  byId('task-at').dispatchEvent(new Event('input', { bubbles: true }));
  if (!byId('task-next').textContent.includes('has passed')) throw Error('A past time was not pointed out: ' + byId('task-next').textContent);
  byId('task-repeat').querySelector('[data-type="days"]').click();
  if (byId('task-days').hidden || byId('task-days').querySelectorAll('input:checked').length !== 5 || !byId('task-next').textContent.startsWith('Next: ')) throw Error('Days did not start as the weekdays: ' + byId('task-next').textContent);
  byId('task-form').requestSubmit();
  await until(() => !byId('task-dialog').open && taskRows().length === 1, 'The task was not added: ' + byId('task-error').textContent);
  const taskIs = text => taskRows()[0]?.textContent.includes(text);
  if (!taskIs('Check the build') || !taskIs('Weekdays') || !taskIs('Not run yet') || !taskRows()[0].querySelector('.pkg-switch').checked) throw Error('The new task\'s row is wrong: ' + taskRows()[0].textContent);
  if (!byId('scheduled-list').textContent.includes('only while Texture is open')) throw Error('Scheduled does not say when this computer runs tasks');
  taskRows()[0].querySelector('.pkg-icon.run').click();
  await until(() => taskIs('Ran '), 'Run now did not run: ' + taskRows()[0].textContent);
  await until(() => [...document.querySelectorAll('#history .side-item')].some(b => b.textContent.includes('Check the build') && b.querySelector('.history-unread')), 'The run is not an unread chat in the sidebar');
  taskRows()[0].querySelector('.pkg-switch').click();
  await until(() => taskRows()[0].classList.contains('off') && taskIs('Off'), 'The task did not switch off');
  taskRows()[0].querySelector('.pkg-icon.edit').click();
  byId('task-name').value = 'Morning check';
  byId('task-form').requestSubmit();
  await until(() => taskIs('Morning check'), 'Editing did not rename the task');
  if (!taskRows()[0].classList.contains('off')) throw Error('Editing switched the task on');
  taskRows()[0].querySelector('button.task-last').click();
  await until(() => !view && active.ready && active.el.textContent.includes('Scheduled reply.'), 'The run\'s chat did not open');
  await until(async () => (await pi.tasks()).tasks[0].unread.length === 0, 'Opening the run did not mark it read');
  byId('scheduled-nav').click();
  await until(() => taskRows().length === 1, 'The task is not listed again');
  taskRows()[0].querySelector('.pkg-icon.remove').click();
  await until(() => !taskRows().length && !byId('task-dialog').open, 'The task was not deleted');
  byId('new').click();
  await until(() => active.ready, 'New chat after Scheduled did not become ready');
  const message = document.createElement('article');
  const body = document.createElement('div');
  message.append(body);
  active.el.append(message);
  $$onEventForSmoke({ type: 'message_start', message: { role: 'assistant' } });
  $$onEventForSmoke({ type: 'message_end', message: { role: 'assistant', content: '\u0060\u0060\u0060webpage:Test preview\n<!doctype html><html><head><style>body { background: pink }</style></head><body><h1 id="preview">Rendered preview</h1><div style="height:300px">tall</div><script>fetch(\'https://example.com\').then(() => parent.postMessage({ smokeNet: \'open\' }, \'*\'), () => parent.postMessage({ smokeNet: \'blocked\' }, \'*\'))</script><a href="https://example.com">no navigation</a></body></html>\n\u0060\u0060\u0060' } });
  const card = document.querySelector('.artifact');
  if (card && !card.parentElement.matches('.message-body')) throw Error('HTML render was not placed inline in the reply');
  if (!card || card.querySelector('.artifact-name').textContent !== 'Test preview') throw Error('Artifact card missing: ' + document.querySelector('#transcript').innerHTML);
  await until(() => card.querySelector('iframe').src.startsWith('texture-artifact://preview/'), 'Artifact iframe URL was not set');
  let frameHTML;
  await until(async () => {
    frameHTML = await $$smokeFrameHTML();
    return typeof frameHTML === 'string' && frameHTML.includes('Rendered preview');
  }, 'Sanitized artifact iframe did not load');
  const previewDoc = new DOMParser().parseFromString(frameHTML, 'text/html');
  const iframe = card.querySelector('iframe');
  await until(() => iframe.dataset.sized === 'true', 'HTML render did not run its script to report a height');
  if (parseInt(iframe.parentElement.style.height) < 300) throw Error('HTML render was not sized to its content: ' + iframe.parentElement.style.height);
  await until(() => netResult, 'HTML render network check did not report');
  if (netResult !== 'blocked') throw Error('HTML render could reach the network');
  if (iframe.getAttribute('sandbox') !== 'allow-scripts' ||
      previewDoc.querySelector('script[src], a[href], [onclick]') ||
      !previewDoc.querySelector('script:not([src])') ||
      !previewDoc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content.includes("connect-src 'none'")) {
    throw Error('Artifact was not safely rendered: ' + frameHTML);
  }
  card.querySelector('.artifact-code').click();
  if (!card.querySelector('.artifact-source').textContent.includes('<h1 id="preview">') || card.querySelector('.artifact-frame')) throw Error('HTML source view failed');
  card.querySelector('.artifact-preview').click();
  if (!card.querySelector('.artifact-frame iframe') || card.querySelector('.artifact-source')) throw Error('Preview switch failed');
  card.querySelector('.artifact-open').click();

  // A file Pi made: a card under the answer that opens it, and shows it in its folder. (Documents: tools/files-test.cjs.)
  $$onEventForSmoke({ type: 'message_start', message: { role: 'user', content: 'Draw it' } });
  $$onEventForSmoke({ type: 'tool_execution_start', toolCallId: 'smoke-file', toolName: 'write', args: { path: 'icon.svg', content: '<svg/>' } });
  $$onEventForSmoke({ type: 'tool_execution_end', toolCallId: 'smoke-file', result: { content: [{ type: 'text', text: 'ok' }] } });
  $$onEventForSmoke({ type: 'message_start', message: { role: 'assistant' } });
  $$onEventForSmoke({ type: 'message_end', message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: 'It is in icon.svg.' }] } });
  await until(() => document.querySelector('.file-card'), 'A file Pi wrote has no card');
  const fileRow = document.querySelector('.file-card');
  if (fileRow.querySelector('.file-name').textContent !== 'icon.svg' || !/^SVG · \d/.test(fileRow.querySelector('.file-meta').textContent) || fileRow.querySelector('.file-save').title !== 'Show in folder' || !fileRow.parentElement.previousElementSibling.matches('.message.assistant')) throw Error('File card is wrong: ' + fileRow.parentElement.outerHTML);
  if (!(await pi.showFile('icon.svg')).endsWith('/icon.svg')) throw Error('Show in folder did not find the file');
  fileRow.querySelector('.file-main').click();
  await until(() => document.querySelector('#image-viewer').open, 'The image did not open: ' + fileRow.textContent);
  document.querySelector('#image-viewer').close();
  const sheetPage = crypto.randomUUID() + '.html';
  await pi.filePreview('package.json', viewerPage('csv', 'x'), sheetPage).then(() => { throw Error('Previewed a type it should not'); }, err => { if (!/type of file/.test(err.message)) throw err; });
  // A PDF is read by PDF.js in the preview: its square page is far taller than a message about a problem would be.
  const pdfPath = await $$smokeDataDir() + '/uploads/smoke.pdf', pdfCard = fileCard((await pi.fileInfo([pdfPath])).files[pdfPath]);
  fileRow.after(pdfCard);
  let pdfHeight = 0;
  const heard = event => { if (event.source === fileViewer.showing(pdfCard)?.contentWindow) pdfHeight = event.data?.textureHeight ?? pdfHeight; };
  addEventListener('message', heard);
  await pdfCard.open();
  await until(() => pdfHeight > 200, 'The PDF preview did not open: ' + pdfCard.textContent);
  removeEventListener('message', heard);
  fileRow.parentElement.remove(); document.querySelector('.message.work')?.remove();
  await until(() => fileViewer.el.hidden, 'An open file stayed when its chat went');

  // A widget from show_widget: drawn below the reply's text, with Texture's theme and its own copy of Chart.js.
  let widgetResult;
  addEventListener('message', event => { if (event.data?.smokeWidget) widgetResult = event.data.smokeWidget; });
  const widgetCode = '<h2 class="sr-only">Test</h2><p id="w">widget</p><script src="https://cdn.jsdelivr.net/npm/chart.js@4/dist/chart.umd.min.js"></script>' +
    '<script>parent.postMessage({ smokeWidget: (typeof Chart) + \' \' + getComputedStyle(document.documentElement).getPropertyValue(\'--text-primary\').trim() }, \'*\')</script>';
  const widgetReply = { role: 'assistant', stopReason: 'toolUse', content: [{ type: 'text', text: 'A widget:' }, { type: 'toolCall', id: 'smoke-widget', name: 'show_widget', arguments: { title: 'smoke_test_widget', widget_code: widgetCode } }] };
  $$onEventForSmoke({ type: 'message_start', message: widgetReply });
  $$onEventForSmoke({ type: 'message_end', message: widgetReply });
  $$onEventForSmoke({ type: 'tool_execution_start', toolCallId: 'smoke-widget', toolName: 'show_widget', args: widgetReply.content[1].arguments });
  const widget = document.querySelector('.message.widget');
  if (!widget || widget.querySelector('.widget-name').textContent !== 'Smoke test widget' || !widget.previousElementSibling?.textContent.includes('A widget:')) {
    throw Error('Widget card missing or misplaced: ' + document.querySelector('#transcript').innerHTML.slice(-2000));
  }
  if (document.querySelector('.work-step')) throw Error('show_widget showed as a work step');
  await until(() => widgetResult, 'Widget did not run its scripts');
  const textColor = getComputedStyle(document.documentElement).getPropertyValue('--text').trim();
  if (widgetResult !== 'function ' + textColor) throw Error('Widget did not get Chart.js and the theme: ' + widgetResult + ' (text ' + textColor + ')');
})()
