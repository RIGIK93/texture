// The longest a reply can be (pi/limit.mjs applies it): on the setup's last screen, and in Settings under Chats. It is kept
// on the device Pi runs on, so each server has its own. Saved as 0 for no limit, which is an empty field here.
// Below it in Settings are some of Pi's own settings.
const usualReplyLimit = 64000, leastReplyLimit = 1000, mostReplyLimit = 10_000_000;
// What you typed, as tokens: "64000", "64,000" and "64k" are the same. null: not a number.
function readReplyLimit(text) {
  const [, digits, k] = /^(\d[\d\s.,]*?)\s*(k?)$/i.exec(text.trim()) ?? [];
  if (!digits) return text.trim() ? null : 0;
  const n = k ? Math.round(parseFloat(digits.replace(',', '.')) * 1000) : Number(digits.replace(/\D/g, ''));
  return n && Math.min(mostReplyLimit, Math.max(leastReplyLimit, n));
}

// A setting as a line: its name, what it is for behind an info button, and its control. say(text) shows a message where the
// info shows; about(text) changes the info.
function chatSettingRow(name, about, control, ...after) {
  control.id = 'chat-setting-' + Math.random().toString(36).slice(2);
  const bubble = loginEl('div', { id: control.id + '-about', className: 'info-bubble', popover: 'auto', textContent: about });
  const info = loginEl('button', { type: 'button', className: 'info-button', innerHTML: textureIconHTML('info') });
  info.setAttribute('aria-label', 'About “' + name + '”');
  info.popoverTargetElement = bubble;
  bubble.addEventListener('beforetoggle', event => { if (event.newState === 'open') requestAnimationFrame(place); });
  bubble.addEventListener('toggle', event => { if (event.newState === 'closed') bubble.textContent = about; });
  function place() { // under the button, within the window
    const at = info.getBoundingClientRect(), { offsetWidth: w, offsetHeight: h } = bubble;
    bubble.style.left = Math.max(12, Math.min(innerWidth - w - 12, at.left - 12)) + 'px';
    bubble.style.top = (at.bottom + 6 + h > innerHeight - 12 ? at.top - 6 - h : at.bottom + 6) + 'px';
  }
  return {
    row: loginEl('div', { className: 'chat-setting' },
      loginEl('div', { className: 'chat-setting-name' }, loginEl('label', { htmlFor: control.id, textContent: name }), info, bubble),
      loginEl('div', { className: 'chat-setting-value' }, loginEl('div', { className: 'chat-setting-field' }, control, ...after))),
    say(text) { if (control.isConnected) { bubble.textContent = text; bubble.showPopover(); } },
    about(text) { about = bubble.textContent = text; },
  };
}
// In the field, at its right end, while the setting is not the default. usual: the default, in words.
function chatSettingReset(name, usual, onclick) {
  const reset = loginEl('button', { type: 'button', className: 'pkg-icon chat-setting-reset', innerHTML: resetIcon, title: 'Back to ' + usual, onclick });
  reset.setAttribute('aria-label', 'Reset “' + name + '” to ' + usual);
  return reset;
}

// device: whose it is.
function replyLimitRow(device) {
  const name = 'Longest reply', usual = usualReplyLimit.toLocaleString('en-US');
  const field = loginEl('input', { type: 'text', inputMode: 'numeric', autocomplete: 'off', placeholder: 'No limit', disabled: true });
  const reset = chatSettingReset(name, usual + ' tokens', () => { save(usualReplyLimit); if (!touchScreen.matches) field.focus(); });
  const { row, say } = chatSettingRow(name, 'The most tokens in one reply. Your provider may refuse a message if your credit doesn’t cover a reply this long. Empty means no limit.', field, reset);
  row.lastChild.append(loginEl('span', { textContent: 'tokens' }));
  let saved = usualReplyLimit;
  const fill = () => { field.value = saved ? saved.toLocaleString('en-US') : ''; reset.classList.toggle('changed', saved !== usualReplyLimit); };
  fill();
  pkgCallOn(device, 'replyLimit').then(value => { saved = value; fill(); field.disabled = false; }, err => {
    field.title = /^Unknown request/.test(cleanError(err)) ? 'This server runs an older Texture: update it to change this.' : cleanError(err);
  });
  field.onchange = () => save(readReplyLimit(field.value));
  async function save(value) {
    if (value === null || value === saved) return fill();
    const before = saved;
    saved = value; fill();
    try { await pkgCallOn(device, 'setReplyLimit', value); } catch (err) { saved = before; fill(); say(cleanError(err)); }
  }
  field.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); field.blur(); } };
  return row;
}

// Pi's own settings, which Pi keeps (chatSettings in packages.mjs). One without choices is on or off.
const piChatSettings = [
  { key: 'compaction', name: 'Summarize long chats', info: 'When a chat gets too long for the model, a summary takes the place of its older messages.' },
  { key: 'cacheWarming', name: 'Keep cache warm', info: 'Small paid requests that can make a long chat cheaper to continue: only while Pi is busy, or always, so between your messages too. A change applies to the next chat you open.',
    choices: [['idle', 'Always'], ['streaming', 'While busy'], ['off', 'Off']] },
];
function piSettingRows(device) {
  const rows = piChatSettings.map(({ key, name, info, choices }) => {
    const control = choices ? loginEl('select', { disabled: true }, ...choices.map(([value, text]) => new Option(text, value)))
      : loginEl('input', { type: 'checkbox', className: 'pkg-switch', disabled: true });
    if (!choices) control.setAttribute('role', 'switch');
    let saved, usual, reset;
    const fill = () => { if (choices) { control.value = saved; reset?.classList.toggle('changed', saved !== usual); } else control.checked = saved; };
    const { row, say, about } = chatSettingRow(name, info, control);
    const show = settings => {
      if (settings[key] === undefined) return row.remove(); // this Pi doesn't have it
      saved = settings[key]; usual = settings.usual?.[key];
      if (choices && usual !== undefined && !reset) control.after(reset = chatSettingReset(name, '“' + choices.find(([value]) => value === usual)[1] + '”', () => save(usual)));
      about(info + (settings.inProject?.includes(key) ? ' The open project has its own setting for this.' : ''));
      fill();
      control.disabled = false;
    };
    async function save(value) {
      control.disabled = true;
      if (reset) reset.disabled = true;
      try { show(await pkgCallOn(device, 'setChatSettings', { [key]: value })); } catch (err) { fill(); say(cleanError(err)); }
      control.disabled = false;
      if (reset) reset.disabled = false;
    }
    control.onchange = () => save(choices ? control.value : control.checked);
    return { row, control, show };
  });
  pkgCallOn(device, 'chatSettings').then(settings => { for (const { show } of rows) show(settings); }, err => {
    const older = /^Unknown request|older Texture/.test(cleanError(err)); // a server without these: the row above says so
    for (const { row, control } of rows) if (older) row.remove(); else control.title = cleanError(err);
  });
  return rows.map(({ row }) => row);
}

let chatsDevice = null;
function renderChatSettings() {
  const servers = pkgServers();
  if (!chatsDevice || (chatsDevice !== 'local' && !servers.some(d => d.id === chatsDevice))) chatsDevice = 'local';
  $('chats-devices').hidden = !servers.length;
  $('chats-devices').replaceChildren(...deviceChips(servers, chatsDevice, id => { chatsDevice = id; renderChatSettings(); }));
  $('chats-list').replaceChildren(replyLimitRow(chatsDevice), ...piSettingRows(chatsDevice));
}
