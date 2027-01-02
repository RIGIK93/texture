// The first screens of Texture: the welcome, connecting to a server, and setting up Pi, whose progress is the logo being
// made. web.js opens them on a phone or in a browser; in the desktop app, askForPi in renderer.js does when Pi isn't installed. Each step of the setup lays a strip of the
// pie's lattice, the crust closes around it with the whole, and the dough browns as it goes.
// The design: "Texture welcome and install" in Claude Design, option A.
window.textureWelcome = (() => {
  // The setup's steps, in order, by the names RuntimePlugin.java gives them. slow: about how many seconds a step
  // that can't say how far it is takes on a phone; its strip then nears its end ever more slowly.
  const phoneSteps = [
    { id: 'ubuntu', name: 'Ubuntu', now: 'Downloading Ubuntu', then: 'Unpacking Ubuntu', slow: 6 },
    { id: 'node', name: 'Node', now: 'Downloading Node', then: 'Unpacking Node', slow: 10 },
    { id: 'texture', name: 'Texture', now: 'Unpacking Texture', slow: 2 },
    { id: 'tools', name: 'Git, Python and tools', now: 'Adding Git and Python', detail: 'The longest step. It can take a few minutes.', slow: 150 },
    { id: 'pi', name: 'Pi', now: 'Installing Pi', detail: 'This takes about a minute.', slow: 60 },
    { id: 'start', name: 'Starting up', now: 'Starting up', detail: 'Almost there.', slow: 6 },
  ];
  // On a computer (piinstall.cjs): two strips each.
  const computerSteps = [
    { id: 'node', name: 'Node.js', now: 'Checking Node.js', get: 'Downloading Node.js', then: 'Unpacking Node.js', slow: 4 },
    { id: 'pi', name: 'Pi', now: 'Installing Pi', detail: 'This takes about a minute.', slow: 40 },
    { id: 'start', name: 'Starting up', now: 'Starting up', detail: 'Almost there.', slow: 4 },
  ];
  let steps = phoneSteps;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(Boolean));
    return node;
  }

  // The logo (icon.svg) with its parts apart: draw(1) is the logo, draw(0) an empty dish.
  const strips = [55, 113, 171], from = -20, length = 296, wide = 30;
  const crossings = strips.flatMap((y, i) => strips.map((x, j) => ({ i, j, x, y }))).filter(c => (c.i + c.j) % 2 === 0);
  const rects = (axis, pos) => strips.map((p, i) => `<rect data-strip="${axis}${i}" ${pos(p)} fill="url(#setup-${axis})" stroke-width="4"/>`).join('');
  function pie() {
    const crust = document.querySelector('.side-brand .mark > path').getAttribute('d'); // the sidebar's logo has it
    const holder = el('div', { className: 'setup-pie' });
    holder.innerHTML = `<svg viewBox="0 0 256 256" aria-hidden="true"><defs>
      <clipPath id="setup-fill"><circle cx="128" cy="128" r="91"/></clipPath>
      <radialGradient id="setup-jam" cx="45%" cy="40%" r="65%"><stop offset="0" stop-color="#c8462c"/><stop offset="1" stop-color="#7a1f15"/></radialGradient>
      <linearGradient id="setup-h" x1="0" y1="0" x2="0" y2="1"><stop class="hi"/><stop class="lo" offset="1"/></linearGradient>
      <linearGradient id="setup-v" x1="0" y1="0" x2="1" y2="0"><stop class="hi"/><stop class="lo" offset="1"/></linearGradient>
      <mask id="setup-ring" maskUnits="userSpaceOnUse" x="0" y="0" width="256" height="256"><circle class="ring" cx="128" cy="128" r="101" fill="none" stroke="#fff" stroke-width="44" transform="rotate(-90 128 128)"/></mask></defs>
      <circle class="dish" cx="128" cy="128" r="98" fill="none" stroke-width="12"/>
      <circle cx="128" cy="128" r="93" fill="url(#setup-jam)"/>
      <g clip-path="url(#setup-fill)"><g class="dough" transform="rotate(45 128 128)">
        ${rects('h', y => `x="${from}" y="${y}" height="${wide}"`)}${rects('v', x => `x="${x}" y="${from}" width="${wide}"`)}
        ${crossings.map(({ i, j, x, y }) => `<g data-over="${i}${j}"><rect x="${x - 3.5}" y="${y}" width="${wide + 7}" height="${wide}" fill="url(#setup-h)" stroke="none"/><path d="M${x - 3.5} ${y}h${wide + 7}M${x - 3.5} ${y + wide}h${wide + 7}" fill="none" stroke-width="4"/></g>`).join('')}
      </g></g>
      <g mask="url(#setup-ring)"><path class="crust dough" d="${crust}" fill-rule="evenodd" stroke-width="4" stroke-linejoin="round"/></g></svg>`;
    const find = (selector, all) => all ? [...holder.querySelectorAll(selector)] : holder.querySelector(selector);
    const parts = { ring: find('.ring'), hi: find('.hi', true), lo: find('.lo', true), crust: find('.crust'), dough: find('.dough', true),
      strip: Object.fromEntries(find('[data-strip]', true).map(e => [e.dataset.strip, e])), over: Object.fromEntries(find('[data-over]', true).map(e => [e.dataset.over, e])) };
    const ease = f => f < 0.5 ? 2 * f * f : 1 - (2 - 2 * f) ** 2 / 2;
    holder.draw = total => {
      // Strips go down in turn, one across, one up.
      const reach = [];
      for (let k = 0; k < 6; k++) {
        const f = ease(Math.max(0, Math.min(1, total * 6 - k))), i = k >> 1, axis = k % 2 ? 'v' : 'h', strip = parts.strip[axis + i];
        strip.setAttribute(axis === 'h' ? 'width' : 'height', f * length);
        strip.style.display = f ? '' : 'none';
        if (axis === 'h') reach[i] = from + f * length;
      }
      for (const { i, j, x } of crossings) parts.over[i + '' + j].style.display = reach[i] >= x + wide + 4 ? '' : 'none';
      parts.ring.setAttribute('stroke-dasharray', (total * 634.6).toFixed(1) + ' 700');
      const bake = Math.max(0, Math.min(1, (total - 0.35) / 0.65)); // raw dough at first
      const mix = (raw, done) => 'rgb(' + raw.map((v, n) => Math.round(v + (done[n] - v) * bake)).join(' ') + ')';
      for (const stop of parts.hi) stop.style.stopColor = mix([246, 232, 204], [245, 201, 124]);
      for (const stop of parts.lo) stop.style.stopColor = mix([226, 205, 165], [221, 154, 69]);
      parts.crust.style.fill = mix([236, 218, 183], [230, 167, 82]);
      for (const part of parts.dough) part.style.stroke = mix([176, 146, 101], [156, 90, 28]);
    };
    holder.draw(1);
    return holder;
  }

  let dialog, body, art, screen, back, leaving, done = true;
  function show(name, ...children) {
    if (!dialog) {
      art = pie();
      body = el('div', { className: 'setup-body' });
      const box = dialog = el('dialog', { className: 'setup' }, el('div', { className: 'setup-page' }, art, body));
      done = false;
      box.addEventListener('cancel', event => { event.preventDefault(); goBack(); });
      // A browser closes a dialog on a second Escape whatever the page says; there is nothing to go to behind it yet.
      box.addEventListener('close', () => { if (box === dialog && !done) box.showModal(); });
      document.body.append(box);
      box.showModal();
      // The desktop window's own buttons come along: this covers its top bar, which it is moved by.
      const controls = document.getElementById('window-controls');
      if (controls) {
        const place = controls.nextSibling, bar = controls.parentNode;
        box.prepend(el('div', { className: 'setup-bar' }, controls));
        box.addEventListener('texture-leave', () => bar.insertBefore(controls, place));
      }
    }
    leave();
    screen = dialog.dataset.screen = name;
    body.replaceChildren(...children.filter(Boolean));
    dialog.scrollTop = 0;
    // On a touch screen the keyboard comes up only when you tap a field: it would cover the buttons.
    if (matchMedia('(pointer: coarse)').matches) document.activeElement?.blur();
  }
  // What a screen borrowed from the page goes back before it is gone.
  function leave() { const end = leaving; leaving = null; end?.(); }
  const heading = (title, text, bad) => el('div', { className: 'setup-head' }, el('h1', { textContent: title }), el('p', { textContent: text, className: bad ? 'error' : '' }));
  const button = (text, onclick, className = '') => el('button', { type: 'button', textContent: text, onclick, className });
  const actions = (...children) => el('div', { className: 'setup-actions' }, ...children);
  // Back, in the browser or Android's: to the screen before. False when there is none, so Android leaves the app.
  function goBack() {
    if (!back) return false;
    back();
    return true;
  }
  function close() {
    cancelAnimationFrame(frame); clearInterval(ticker);
    leave();
    done = true; back = null; screen = null;
    const box = dialog; dialog = null;
    box?.dispatchEvent(new Event('texture-leave'));
    box?.close(); box?.remove();
  }

  // onRun: sets Pi up here; onConnect: to a server; installed: it was set up here before. computer: in the desktop app,
  // which you can also use without (onSkip); node: whether it has a Node.js for Pi.
  function welcome({ onRun, onConnect, installed, computer, node, onSkip }) {
    back = onSkip ?? null;
    show('welcome', heading(computer ? 'Pi, right on your computer' : 'Pi, right on your phone', 'A coding agent that reads your files, runs commands and writes code with you.'),
      actions(button(computer ? 'Install Pi' : 'Run on this phone', onRun, 'primary'),
        el('p', { textContent: computer ? 'Pi isn’t on this computer yet. This ' + (node ? '' : 'downloads Node.js (about 60 MB), which Pi needs, and ') + 'runs Pi’s installer from pi.dev.' : installed ? 'Already set up on this phone.' : 'About 100 MB, once. Takes a few minutes.' }),
        button('Connect to a server', onConnect), onSkip && button('Not now', onSkip, 'quiet')));
    art.draw(1);
  }

  // onSubmit(address, key) says what is wrong with them, or connects and returns nothing. address: null when the page
  // came from the server itself, which then only needs the key.
  function connect({ address, key, problem, onSubmit, onBack }) {
    back = onBack ?? null;
    const url = el('input', { type: 'url', placeholder: 'https://texture.example.com', value: address ?? '', autocomplete: 'url', required: true });
    const secret = el('input', { type: 'password', value: key, autocomplete: 'current-password', required: true });
    // A pasted pairing link fills both fields.
    for (const input of [url, secret]) input.addEventListener('input', () => {
      const match = /^(https?:\/\/[^#\s]+?)\/?#key=([\w-]{24,})$/.exec(input.value.trim());
      if (match) { url.value = match[1]; secret.value = match[2]; }
    });
    const head = heading('Connect to a server', problem || (address == null ? 'Enter the access key it showed when it started.' : 'Paste the pairing link your server printed, or fill these in.'), !!problem);
    head.lastChild.setAttribute('role', 'status');
    const go = el('button', { type: 'submit', className: 'primary', textContent: 'Connect' });
    const form = el('form', {}, address != null && el('label', {}, 'Server address', url), el('label', {}, 'Access key', secret), go, onBack && button('Back', onBack, 'quiet'));
    form.addEventListener('submit', event => {
      event.preventDefault();
      const wrong = onSubmit(url.value.trim(), secret.value.trim());
      head.lastChild.textContent = wrong || 'Connecting…';
      head.lastChild.className = wrong ? 'error' : '';
      go.disabled = !wrong;
    });
    show('connect', head, form);
    art.draw(1);
    if (!matchMedia('(pointer: coarse)').matches) (address == null || address ? secret : url).focus();
  }

  // The setup. lift: the finished pie first comes apart again, as it was on the welcome screen.
  let frame, ticker, at, since, part, waiting, shown, target, title, detail, rows, finished;
  function install({ lift, computer } = {}) {
    back = null;
    steps = computer ? computerSteps : phoneSteps;
    clearInterval(ticker); cancelAnimationFrame(frame);
    title = el('h1', { textContent: 'Setting up Pi' });
    title.setAttribute('role', 'status');
    detail = el('p', { textContent: 'Just a moment.' });
    rows = steps.map(step => {
      const row = el('li', {}, el('span', { textContent: step.name }), el('small'));
      row.insertAdjacentHTML('afterbegin', textureIconHTML('circle-check'));
      return row;
    });
    show('install', el('div', { className: 'setup-head' }, title, detail), el('ol', { className: 'setup-steps' }, ...rows),
      actions(el('p', { className: 'setup-meanwhile', textContent: 'You can use other apps meanwhile.' })));
    at = -1; part = null; waiting = false; target = 0; finished = null; since = performance.now();
    shown = lift && !calm.matches ? 1 : 0;
    art.draw(shown);
    // Steps that can't say how far they are get on with time. (A timer: frames stop while the app is out of sight.)
    ticker = setInterval(aim, 500);
    let lifting = shown === 1, last = performance.now();
    const next = now => {
      const passed = Math.min(1, Math.max(0, (now - last) / 1000)); // seconds: frames are few in the background
      last = now;
      if (lifting) { shown = Math.max(0, shown - passed / 0.7); if (!shown) lifting = false; }
      else if (calm.matches) shown = target;
      else shown = Math.min(target, shown + Math.max((target - shown) * passed * 3, passed * 0.02));
      art.draw(shown);
      if (finished && shown > 0.999) { const end = finished; finished = null; clearInterval(ticker); return setTimeout(end, 350); }
      frame = requestAnimationFrame(next);
    };
    frame = requestAnimationFrame(next);
  }
  function aim() {
    if (finished || waiting || at < 0) return;
    const step = steps[at], eased = 1 - Math.exp(-(performance.now() - since) / 1000 / (step.slow / 2));
    // A download is most of its step, and unpacking it the rest.
    const f = part ? 0.8 * part.done / part.total : step.then ? 0.8 + 0.18 * eased : 0.95 * eased;
    target = Math.max(target, (at + f) / steps.length);
  }
  // What the installer says (RuntimePlugin.java's step): done of total megabytes for a download, else 0 of 0.
  function progress({ step, done, total }) {
    const n = steps.findIndex(s => s.id === step);
    if (screen !== 'install' || n < at || n < 0) return;
    const unpacking = n === at && part && !total;
    if (n !== at || unpacking) since = performance.now();
    if (n !== at) part = null;
    at = n;
    const s = steps[n];
    waiting = !!s.then && !total && !part && !unpacking;
    if (total) part = { done, total };
    else if (unpacking) part = null;
    // (Before its first megabyte a download has said nothing yet; its strip waits.)
    title.textContent = unpacking ? s.then : total && s.get || s.now;
    detail.textContent = total ? done + ' of ' + total + ' MB' : s.detail ?? 'Just a moment.';
    rows.forEach((row, i) => {
      row.className = i < n ? 'done' : i === n ? 'now' : '';
      row.querySelector('small').textContent = i === n && total ? done + ' / ' + total + ' MB' : '';
    });
    if (waiting) target = Math.max(target, n / steps.length); else aim();
  }
  // The rest of the pie, then onEnd.
  function finish(onEnd) {
    if (screen !== 'install') return onEnd();
    if (document.hidden) return onEnd(); // nobody is watching, and no frames come
    target = 1;
    rows.forEach(row => { row.className = 'done'; row.querySelector('small').textContent = ''; });
    finished = onEnd;
  }
  function meanwhile(text) { const line = dialog?.querySelector('.setup-meanwhile'); if (line) line.textContent = text; }

  function ready({ onSignIn, onSkip }) {
    back = onSkip;
    show('ready', heading('Pi is ready', 'Sign in to a model provider and start your first project.'),
      actions(button('Sign in to a provider', onSignIn, 'primary'), button('Skip for now', onSkip, 'quiet')));
    art.draw(1);
  }

  // Signing in to a model provider, in the desktop app. parts: the page's own list of providers and the steps of the
  // one picked (setUpModel in renderer.js), here until onLeave. installed: Pi was just set up.
  let signingIn;
  function signIn({ installed, parts, onBack, onSkip, onConnect, onLeave }) {
    const head = heading('', ''), quiet = button('', () => goBack(), 'quiet');
    const connect = onConnect && button('Connect to a server', onConnect);
    show('signin', head, el('div', { className: 'setup-signin' }, ...parts), actions(connect, quiet));
    leaving = onLeave;
    signingIn = (name, icon) => {
      back = name ? onBack : onSkip;
      head.firstChild.replaceChildren(...(name ? [icon, name] : [installed ? 'Pi is ready' : 'Choose a model provider']));
      head.lastChild.textContent = name ? '' : installed ? 'Now sign in to a model provider, and you can start.' : 'Use a subscription you have, or an API key.';
      head.lastChild.hidden = !!name;
      quiet.textContent = name ? 'Back' : 'Skip for now';
      if (connect) connect.hidden = !!name;
    };
    signingIn(null);
    art.draw(1);
  }
  // A screen that another file fills (starter-set.js): what is between its heading and its buttons. Returns a function
  // that changes the heading.
  function page(name, { title, text = '', onBack }, content, buttons) {
    back = onBack;
    const head = heading(title, text);
    head.setAttribute('role', 'status');
    show(name, head, ...content, actions(...buttons));
    art.draw(1);
    return (title, text) => { head.firstChild.textContent = title; head.lastChild.textContent = text; };
  }
  // added: what was just installed (starter-set.js). onMore: signing in to another provider.
  // settings: a row for what you may want to change right away (reply-limit.js).
  function signedIn({ name, added, settings, onStart, onMore }) {
    back = onStart;
    show('signed-in', heading('You’re ready to go', 'Signed in to ' + name + '.' + (added?.length ? ' Added ' + added.join(' and ') + '.' : '')), settings,
      actions(button('Start a chat', onStart, 'primary'), button('Sign in to another provider', onMore, 'quiet')));
    body.querySelector('.primary').focus();
  }

  // The setup stopped, at the step it had come to. message: the installer's, whose first line says what went wrong.
  function failed({ message, onRetry, onConnect, onSkip }) {
    cancelAnimationFrame(frame); clearInterval(ticker);
    const step = screen === 'install' && at >= 0 ? steps[at] : steps.at(-1), offline = /fetch failed|could not download|resolve host|time(?:d )?out|failed to connect|connection|network|unreachable|ENOTFOUND|EAI_AGAIN/i.test(message);
    const got = screen === 'install' && part ? ' It got to ' + part.done + ' of ' + part.total + ' MB.' : '';
    const [first, ...rest] = String(message).trim().split('\n');
    back = onSkip ?? null;
    show('failed', heading(step.id === 'start' ? 'Pi didn’t start' : step.name.split(',')[0] + ' didn’t install', offline ? 'The connection dropped.' + got + ' Check your internet, then try again.' : first.replace(/:$/, '.')),
      (rest.length || offline) && el('details', {}, el('summary', { textContent: 'Details' }), el('pre', { textContent: message })),
      actions(button('Try again', onRetry, 'primary'), button('Connect to a server instead', onConnect, 'quiet'), onSkip && button('Not now', onSkip, 'quiet')));
  }

  return { welcome, connect, install, progress, finish, meanwhile, ready, signIn, signInTo: (name, icon) => signingIn(name, icon), page, signedIn, failed, close, back: goBack, get screen() { return screen; } };
})();
