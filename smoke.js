(async () => {
  let netResult;
  addEventListener('message', event => { if (event.data?.smokeNet) netResult = event.data.smokeNet; });
  const until = async (condition, label) => {
    for (let i = 0; i < 320; i++) { // up to 16s: each new chat starts its own Pi
      if (await condition()) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw Error(label + ': ' + document.querySelector('#transcript').textContent);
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
  const logo = document.querySelector('.side-top svg.mark').getBoundingClientRect();
  if (logo.width !== 22 || logo.height !== 22) throw Error('Sidebar logo is not shown: ' + JSON.stringify(logo));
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
  await until(() => document.querySelector('#usage-tiles').textContent.includes('$0.4000'), 'Usage total is wrong: ' + document.querySelector('#usage-tiles').textContent + ' ' + document.querySelector('#usage-status').textContent);
  const usageText = document.querySelector('#usage-tables').textContent;
  if (!/Fixture chat[^$]*\$0\.4000/.test(usageText) || !usageText.includes('x/y') || usageText.includes('texture-smoke-other')) throw Error('Usage tables are wrong (a fork copy adds nothing new): ' + usageText);
  if (!document.querySelector('#usage-status').textContent.startsWith('2 replies have no known cost')) throw Error('Unpriced reply not reported: ' + document.querySelector('#usage-status').textContent);
  if (!document.querySelector('#usage-tiles').textContent.includes('5Replies')) throw Error('Usage counted the fork copy twice: ' + document.querySelector('#usage-tiles').textContent);
  const bars = document.querySelectorAll('#usage-chart .usage-bar');
  if (bars.length !== 30 || ![...bars].some(b => b.dataset.label.includes('$0.4000'))) throw Error('Usage chart is wrong: ' + bars.length);
  document.querySelector('#usage-ranges [data-range="all"]').click();
  if (!document.querySelector('#usage-tiles').textContent.includes('$0.4000')) throw Error('All-time usage is wrong');
  // Packages: install a local fixture package, switch one of its prompts off, see the catalog, then remove it.
  window.confirm = () => true;
  const packageText = () => document.querySelector('#packages').textContent;
  const status = () => document.querySelector('#packages-status').textContent;
  document.querySelector('#packages-nav').click();
  if (document.querySelector('#chat-title').textContent !== 'Packages') throw Error('Top bar does not say Packages');
  if (document.querySelector('#packages').hidden || !document.querySelector('#scroll').hidden || !document.querySelector('#composer').parentElement.hidden) throw Error('Packages tab did not replace the chat');
  await until(() => packageText().includes('Nothing installed yet'), 'Packages tab did not list an empty install: ' + status());
  document.querySelector('#source').value = await $$smokePackageDir();
  document.querySelector('#tab-catalog').click();
  await until(() => packageText().includes('pi-smoke-catalog') && packageText().includes('Catalog fixture for popular'), 'Catalog did not show popular packages: ' + status());
  document.querySelector('#source-install').requestSubmit();
  await until(() => status().startsWith('Installed'), 'Installing from a path failed: ' + status());
  document.querySelector('#tab-installed').click();
  const pkgCard = () => document.querySelector('#installed-list .package-card');
  const names = [...pkgCard().querySelectorAll('.resource-name')].map(n => n.textContent).join(',');
  if (names !== 'extensions/hello.js,greet,/review' || !pkgCard().querySelector('h2').textContent.endsWith('smoke-package')) throw Error('Installed package resources are wrong: ' + names + ' · ' + pkgCard().textContent);
  const reviewBox = () => [...pkgCard().querySelectorAll('.resource')].find(r => r.textContent === '/review');
  reviewBox().querySelector('input').click();
  await until(() => status().startsWith('Turned off /review'), 'Turning a prompt off failed: ' + status());
  if (!reviewBox().classList.contains('off') || reviewBox().querySelector('input').checked) throw Error('Pi still loads the prompt that was turned off');
  document.querySelector('#installed-filter').value = 'gre';
  document.querySelector('#installed-filter').dispatchEvent(new Event('input'));
  if ([...pkgCard().querySelectorAll('.resource-name')].map(n => n.textContent).join(',') !== 'greet') throw Error('Installed filter did not narrow the list');
  document.querySelector('#installed-filter').value = '';
  pkgCard().querySelector('.remove').click();
  await until(() => status().startsWith('Removed') && packageText().includes('Nothing installed yet'), 'Removing the package failed: ' + status());
  document.querySelector('#new').click();
  await until(() => active.ready, 'New chat did not become ready');
  // Startup notices from extensions fold into one closed group; an error notice stays on its own.
  for (const [message, notifyType] of [['Loaded: full', 'info'], ['\x1b[2mSession ID: 123\x1b[22m', 'info'], ['Tools ready', 'info']])
    onEvent({ type: 'extension_ui_request', method: 'notify', message, notifyType, chatId: active.id });
  const groups = active.el.querySelectorAll('details.notice-group');
  if (groups.length !== 1 || groups[0].open || !groups[0].querySelector('summary').textContent.startsWith('Pi notices · 3 · Loaded: full')
    || groups[0].textContent.includes('\x1b')) throw Error('Notices did not fold into one group: ' + active.el.innerHTML);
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
    document.querySelector('#model-name').click();
    await until(() => !document.querySelector('#picker').hidden && document.querySelector('#picker-list li[aria-checked="true"]'), 'Model menu did not open with the current model marked');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    if (!document.querySelector('#picker').hidden) throw Error('Escape did not close the model menu');
  }
  clear(active);
  await until(() => document.querySelector('#history').textContent.includes('Fixture chat'), 'Chat history did not list the saved session');
  const historyOrder = [...document.querySelectorAll('#history button')].map(b => b.textContent);
  if (!(historyOrder.findIndex(t => t.startsWith('Older chat')) > historyOrder.findIndex(t => t.startsWith('Fixture chat'))))
    throw Error('History is not sorted by your last message: ' + historyOrder.join(' | '));
  [...document.querySelectorAll('#history button')].find(b => b.textContent.includes('Fixture chat')).click();
  await until(() => document.querySelector('#transcript').textContent.includes('Fixture reply.'), 'Opening a saved chat did not show its messages');
  // The chat is first shown from its file (the path back from the latest entry), then kept when Pi's copy matches.
  const fixtureFile = sessions.find(s => s.name === 'Fixture chat').path;
  const fromFile = await pi.readTranscript(fixtureFile);
  if (fromFile.map(m => m.role).join(',') !== 'user,assistant,toolResult,assistant,user,assistant') throw Error('Reading the chat from its file is wrong: ' + JSON.stringify(fromFile));
  await until(() => !active.opening, 'Fixture chat did not finish opening');
  if (active.el.querySelectorAll('.message.user').length !== 2 || active.el.textContent.split('Fixture reply.').length !== 2) throw Error('Opening the chat showed it twice: ' + active.el.textContent);
  const shown = document.querySelector('#transcript').textContent;
  if (!shown.includes('List the files') || !shown.includes('Tool · bash') || !shown.includes('Finished')) throw Error('Saved chat was not fully shown: ' + shown);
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
  // While Pi works the send button becomes the stop button, and Enter does not stop it.
  const send = document.querySelector('#send');
  onEvent({ type: 'agent_start', chatId: active.id });
  if (!send.classList.contains('stop') || send.type !== 'button' || send.disabled || send.getAttribute('aria-label') !== 'Stop') throw Error('Send button did not turn into Stop');
  onEvent({ type: 'agent_settled', chatId: active.id });
  if (send.classList.contains('stop') || send.type !== 'submit' || send.getAttribute('aria-label') !== 'Send') throw Error('Stop button did not turn back into Send');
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
  const forkContents = [];
  for (let i = 0; ; i++) {
    const row = [...document.querySelectorAll('#history button')].filter(b => b.textContent.startsWith('↳ Fixture chat'))[i];
    if (!row) break;
    if (row.disabled) { forkContents.push(active.el.textContent); continue; }
    row.click();
    await until(() => active.el.textContent.includes('Fixture reply.') && !active.opening, 'Reopened fork did not show its conversation: ' + active.el.textContent);
    forkContents.push(active.el.textContent);
  }
  if (!forkContents.some(t => !t.includes('Second question')) || !forkContents.some(t => t.includes('Second answer.'))) throw Error('Reopened forks are wrong: ' + JSON.stringify(forkContents));
  // The original lists its forks where they branched; a fork links back to the original.
  [...document.querySelectorAll('#history button')].find(b => b.textContent.startsWith('Fixture chat')).click();
  await until(() => active.el.textContent.includes('Second answer.') && !active.opening && active.el.querySelectorAll('.fork-links').length === 2, 'The original did not list its forks: ' + active.el.textContent);
  const [branchRow, endRow] = active.el.querySelectorAll('.fork-links');
  if (!branchRow.nextElementSibling?.textContent.includes('Second question') || !branchRow.textContent.includes('Branches here')) throw Error('Fork links are not before the message they branched at');
  if (endRow.nextElementSibling || !endRow.textContent.includes('Continued in')) throw Error('The copy of the whole chat is not listed at the end');
  const original = active, clonePath = endRow.querySelector('button').dataset.path;
  endRow.querySelector('button').click();
  await until(() => active !== original && active.sessionFile === clonePath && !active.opening, 'Fork link did not open the fork');
  await until(() => !document.querySelector('#fork-banner').hidden && document.querySelector('#fork-banner').textContent.includes('Forked from') && document.querySelector('#fork-banner').textContent.includes('Fixture chat'), 'Fork did not show where it came from');
  document.querySelector('#fork-banner button').click();
  await until(() => active.el.textContent.includes('Second answer.') && !active.opening && active.el.querySelector('.fork-links button.flash'), 'Forked-from link did not go back to the original');
  if (!document.querySelector('#fork-banner').hidden) throw Error('The original shows a forked-from bar');
  document.querySelector('#prompt').value = '';
  document.querySelector('#new').click();
  await until(() => active.ready && !document.querySelector('#transcript').textContent, 'New chat after opening history did not clear');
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
  // Quote selected: selecting reply text shows Quote, which adds it to the message box as a Markdown quote.
  $$onEventForSmoke({ type: 'message_start', message: { role: 'assistant' } });
  $$onEventForSmoke({ type: 'message_end', message: { role: 'assistant', content: 'First line to quote.\n\nSecond line to quote.\n\nNot this one.' } });
  const paragraphs = active.el.querySelectorAll('.assistant p');
  document.querySelector('#prompt').value = 'Earlier draft';
  document.activeElement.blur(); // the user's selection in the chat moves focus out of the message box
  const range = document.createRange();
  range.setStart(paragraphs[0].firstChild, 0);
  range.setEnd(paragraphs[1].firstChild, paragraphs[1].textContent.length);
  getSelection().removeAllRanges(); getSelection().addRange(range);
  await until(() => !document.querySelector('#quote').hidden, 'Quote button did not appear for a selection');
  document.querySelector('#quote').click();
  const quoted = document.querySelector('#prompt').value;
  if (!/^Earlier draft\n\n> First line to quote\.\n>\n> Second line to quote\.\n\n$/.test(quoted)) throw Error('Quote was not added as expected: ' + JSON.stringify(quoted));
  if (!document.querySelector('#quote').hidden || !getSelection().isCollapsed) throw Error('Quote button or selection was left behind');
  document.querySelector('#prompt').value = '';
  document.activeElement.blur();
  range.selectNodeContents(paragraphs[2]); getSelection().removeAllRanges(); getSelection().addRange(range);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Q', ctrlKey: true, shiftKey: true, bubbles: true }));
  if (document.querySelector('#prompt').value !== '> Not this one.\n\n') throw Error('Ctrl+Shift+Q did not quote: ' + JSON.stringify(document.querySelector('#prompt').value));
  document.querySelector('#prompt').value = '';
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
  if (box.value !== 'Look at @main.cjs ') throw Error('+ did not insert the picked file as a reference: ' + JSON.stringify(box.value));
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
  await until(() => menuText().includes('off'), '/thinking levels were not suggested');
  typeIn('/model ');
  await until(() => menuText().includes('current'), '/model did not suggest models with the current one marked');
  typeIn('Look at @mai');
  await until(() => menuText().includes('@main.cjs'), '@ file completion did not suggest main.cjs');
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  if (box.value !== 'Look at @main.cjs ') throw Error('@ file completion inserted ' + JSON.stringify(box.value));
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
})()
