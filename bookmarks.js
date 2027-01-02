// Built-in Bookmarks & Virtual Projects plugin for Texture.
// Lets you pin chats and group arbitrary chats (including "ghost" chats in ~ or across folders/devices)
// into virtual project buckets, with a minimal beframe-style scope toggle (#98).
// Registered through the public plugin contract (no core modifications beyond generic sidebar hooks).
if (typeof plugins !== 'undefined' && typeof window.textureSidebar !== 'undefined') plugins.registerPlugin({
  id: 'bookmarks',
  name: 'Bookmarks',
  version: '1.0.0',
  description: 'Pin chats and group them into virtual projects independent of folders',
  sandbox: false,
}, scoped => {
  'use strict';

  const STORAGE_KEY = 'textureBookmarks:v1';
  const sidebar = window.textureSidebar;
  const hostEl = sidebar.slot;
  if (!hostEl) return;

  const lucideIcon = (name, cls = '') => {
    const pascal = name.replace(/(^|-)([a-z0-9])/g, (_, __, c) => c.toUpperCase());
    const icon = window.lucide?.icons?.[pascal] ?? window.lucide?.icons?.[name];
    const el = icon && window.lucide?.createElement
      ? window.lucide.createElement(icon, { 'aria-hidden': 'true' })
      : document.createElement('span');
    if (cls) el.classList.add(cls);
    return el;
  };

  function loadState() {
    const empty = { pinned: [], pinnedFolded: false, projects: [], scopeId: null };
    if (sidebar.smokeTest) return empty;
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (!raw || typeof raw !== 'object') return empty;
      return {
        pinned: Array.isArray(raw.pinned) ? raw.pinned.filter(k => typeof k === 'string') : [],
        pinnedFolded: !!raw.pinnedFolded,
        projects: Array.isArray(raw.projects)
          ? raw.projects
              .filter(p => p && typeof p.id === 'string' && typeof p.name === 'string')
              .map(p => ({
                id: p.id,
                name: p.name.trim() || 'Untitled project',
                folded: !!p.folded,
                chats: Array.isArray(p.chats) ? p.chats.filter(k => typeof k === 'string') : [],
              }))
          : [],
        scopeId: typeof raw.scopeId === 'string' ? raw.scopeId : null,
      };
    } catch {
      return empty;
    }
  }

  let state = loadState();
  let lastRows = [];
  let lastSearching = false;
  let openPopover = null;
  let creatingProject = false;
  let renamingProjectId = null;

  function saveState() {
    if (sidebar.smokeTest) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.error('[bookmarks] failed to save', err);
    }
  }

  function makeId() {
    return 'proj-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }

  function isPinned(key) {
    return !!key && state.pinned.includes(key);
  }

  function isBookmarked(key) {
    if (!key) return false;
    return isPinned(key) || state.projects.some(p => p.chats.includes(key));
  }

  function projectById(id) {
    return state.projects.find(p => p.id === id) ?? null;
  }

  function applyScopeFilter() {
    const scope = state.scopeId ? projectById(state.scopeId) : null;
    if (state.scopeId && !scope) {
      state.scopeId = null;
      saveState();
    }
    if (scope) {
      const allowed = new Set(scope.chats);
      sidebar.setFilter(row => !!row.key && allowed.has(row.key));
    } else {
      sidebar.setFilter(null);
    }
  }

  function togglePin(key) {
    if (!key) return sidebar.notice('Send a message first to save this chat before pinning it.');
    const idx = state.pinned.indexOf(key);
    if (idx === -1) state.pinned.unshift(key);
    else state.pinned.splice(idx, 1);
    saveState();
    render();
    sidebar.refresh();
  }

  function createProject(name, initialChatKey = null) {
    const clean = String(name ?? '').trim().slice(0, 64);
    if (!clean) return null;
    const proj = {
      id: makeId(),
      name: clean,
      folded: false,
      chats: initialChatKey ? [initialChatKey] : [],
    };
    state.projects.push(proj);
    saveState();
    render();
    sidebar.refresh();
    return proj;
  }

  function renameProject(id, name) {
    const proj = projectById(id);
    const clean = String(name ?? '').trim().slice(0, 64);
    if (!proj || !clean) return;
    proj.name = clean;
    saveState();
    render();
  }

  function deleteProject(id) {
    const idx = state.projects.findIndex(p => p.id === id);
    if (idx === -1) return;
    state.projects.splice(idx, 1);
    if (state.scopeId === id) {
      state.scopeId = null;
      applyScopeFilter();
    }
    saveState();
    render();
    sidebar.refresh();
  }

  function toggleChatInProject(projectId, key) {
    if (!key) return sidebar.notice('Send a message first to save this chat before adding it to a project.');
    const proj = projectById(projectId);
    if (!proj) return;
    const idx = proj.chats.indexOf(key);
    if (idx === -1) proj.chats.unshift(key);
    else proj.chats.splice(idx, 1);
    saveState();
    render();
    sidebar.refresh();
  }

  function toggleScope(projectId) {
    state.scopeId = state.scopeId === projectId ? null : projectId;
    saveState();
    applyScopeFilter();
    render();
  }

  function closePopover() {
    if (!openPopover) return;
    openPopover.remove();
    openPopover = null;
    document.removeEventListener('pointerdown', onOutsidePointer, true);
    document.removeEventListener('keydown', onPopoverKey, true);
  }

  function onOutsidePointer(ev) {
    if (openPopover && !openPopover.contains(ev.target)) closePopover();
  }

  function onPopoverKey(ev) {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      closePopover();
    }
  }

  function positionPopover(pop, anchor) {
    document.body.append(pop);
    const rect = anchor.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    let left = Math.min(rect.right + 4, window.innerWidth - pr.width - 8);
    if (left < 8) left = Math.max(8, rect.left);
    let top = rect.top;
    if (top + pr.height > window.innerHeight - 8) top = Math.max(8, window.innerHeight - pr.height - 8);
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  }

  function showChatPopover(info, anchor) {
    closePopover();
    const key = info?.key;
    if (!key) return sidebar.notice('Send a message first to save this chat before bookmarking it.');

    const pop = document.createElement('div');
    pop.className = 'bookmark-popover';
    pop.setAttribute('role', 'menu');
    pop.setAttribute('aria-label', 'Bookmark chat');

    const pinBtn = document.createElement('button');
    pinBtn.type = 'button';
    pinBtn.className = 'bookmark-pop-item';
    pinBtn.setAttribute('role', 'menuitemcheckbox');
    const pinned = isPinned(key);
    pinBtn.setAttribute('aria-checked', String(pinned));
    pinBtn.append(lucideIcon('pin'), Object.assign(document.createElement('span'), { textContent: pinned ? 'Unpin chat' : 'Pin chat' }));
    pinBtn.onclick = () => {
      togglePin(key);
      closePopover();
    };
    pop.append(pinBtn);

    if (state.projects.length) {
      const sep = document.createElement('div');
      sep.className = 'bookmark-pop-sep';
      const label = document.createElement('div');
      label.className = 'bookmark-pop-label';
      label.textContent = 'Projects';
      pop.append(sep, label);

      for (const proj of state.projects) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'bookmark-pop-item';
        const checked = proj.chats.includes(key);
        item.setAttribute('role', 'menuitemcheckbox');
        item.setAttribute('aria-checked', String(checked));
        const mark = document.createElement('span');
        mark.className = 'bookmark-check' + (checked ? ' checked' : '');
        if (checked) mark.append(lucideIcon('check'));
        const name = document.createElement('span');
        name.className = 'bookmark-pop-name';
        name.textContent = proj.name;
        item.append(mark, name);
        item.onclick = () => {
          toggleChatInProject(proj.id, key);
          const nowChecked = proj.chats.includes(key);
          item.setAttribute('aria-checked', String(nowChecked));
          mark.classList.toggle('checked', nowChecked);
          mark.replaceChildren(...(nowChecked ? [lucideIcon('check')] : []));
        };
        pop.append(item);
      }
    }

    const sep2 = document.createElement('div');
    sep2.className = 'bookmark-pop-sep';
    const form = document.createElement('form');
    form.className = 'bookmark-pop-form';
    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 64;
    input.placeholder = 'New project…';
    input.setAttribute('aria-label', 'New project name');
    const add = document.createElement('button');
    add.type = 'submit';
    add.className = 'bookmark-pop-add';
    add.title = 'Create project and add chat';
    add.setAttribute('aria-label', 'Create project and add chat');
    add.append(lucideIcon('plus'));
    form.append(input, add);
    form.onsubmit = ev => {
      ev.preventDefault();
      const proj = createProject(input.value, key);
      if (proj) closePopover();
    };
    pop.append(sep2, form);

    openPopover = pop;
    positionPopover(pop, anchor);
    document.addEventListener('pointerdown', onOutsidePointer, true);
    document.addEventListener('keydown', onPopoverKey, true);
    setTimeout(() => input.focus(), 0);
  }

  function showProjectMenu(proj, anchor) {
    closePopover();
    const pop = document.createElement('div');
    pop.className = 'bookmark-popover';
    pop.setAttribute('role', 'menu');
    pop.setAttribute('aria-label', proj.name + ' options');

    const scopedActive = state.scopeId === proj.id;
    const scopeBtn = document.createElement('button');
    scopeBtn.type = 'button';
    scopeBtn.className = 'bookmark-pop-item';
    scopeBtn.setAttribute('role', 'menuitem');
    scopeBtn.append(
      lucideIcon(scopedActive ? 'eye' : 'filter'),
      Object.assign(document.createElement('span'), { textContent: scopedActive ? 'Show all chats' : 'Focus on this project' }),
    );
    scopeBtn.onclick = () => { closePopover(); toggleScope(proj.id); };

    const renameBtn = document.createElement('button');
    renameBtn.type = 'button';
    renameBtn.className = 'bookmark-pop-item';
    renameBtn.setAttribute('role', 'menuitem');
    renameBtn.append(lucideIcon('pencil'), Object.assign(document.createElement('span'), { textContent: 'Rename' }));
    renameBtn.onclick = () => { closePopover(); renamingProjectId = proj.id; render(); };

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'bookmark-pop-item danger';
    delBtn.setAttribute('role', 'menuitem');
    delBtn.append(lucideIcon('trash-2'), Object.assign(document.createElement('span'), { textContent: 'Delete project' }));
    delBtn.onclick = () => { closePopover(); deleteProject(proj.id); };

    pop.append(scopeBtn, renameBtn, Object.assign(document.createElement('div'), { className: 'bookmark-pop-sep' }), delBtn);

    openPopover = pop;
    positionPopover(pop, anchor);
    document.addEventListener('pointerdown', onOutsidePointer, true);
    document.addEventListener('keydown', onPopoverKey, true);
  }

  const root = document.createElement('section');
  root.className = 'bookmarks-section';
  root.setAttribute('aria-label', 'Pinned chats and projects');
  hostEl.append(root);

  function renderChatRow(row, onRemove, removeTitle) {
    const li = document.createElement('li');
    li.className = 'history-row bookmark-chat-row';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'side-item' + (row.active ? ' active' : '');
    button.title = row.title || row.label;
    if (row.active) button.setAttribute('aria-current', 'true');
    const label = document.createElement('span');
    label.className = 'history-title';
    label.textContent = row.parent ? '↳ ' + (row.branch || row.label) : row.label;

    const status = document.createElement('span');
    if (row.busy) { status.className = 'history-working'; status.textContent = 'Working'; }
    else if (row.watching) { status.className = 'history-watching'; status.textContent = 'Watching'; }
    else if (row.unread) { status.className = 'history-unread' + (row.unread === 'failed' ? ' failed' : ''); status.textContent = row.unread === 'failed' ? 'Failed' : 'Done'; }
    else { status.className = 'history-when'; status.textContent = sidebar.ago(row.modified); }

    button.append(label, status);
    button.onclick = () => sidebar.openChat(row);
    button.disabled = row.active;

    const actions = document.createElement('div');
    actions.className = 'history-row-actions';
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'bookmark-row-btn';
    rm.title = removeTitle;
    rm.setAttribute('aria-label', removeTitle);
    rm.append(lucideIcon('x'));
    rm.onclick = ev => { ev.stopPropagation(); onRemove(); };
    actions.append(rm);

    li.append(button, actions);
    return li;
  }

  function render() {
    if (lastSearching) {
      root.hidden = true;
      return;
    }

    const byKey = new Map();
    for (const row of lastRows) {
      if (row.key) byKey.set(row.key, row);
    }

    const hasContent = state.pinned.length > 0 || state.projects.length > 0 || creatingProject || !!state.scopeId;
    if (!hasContent) {
      root.hidden = true;
      root.replaceChildren();
      return;
    }

    root.hidden = false;
    const parts = [];

    // Minimal beframe-style scope indicator (#98) when focused on a single virtual project.
    if (state.scopeId) {
      const scopeProj = projectById(state.scopeId);
      if (scopeProj) {
        const bar = document.createElement('div');
        bar.className = 'bookmark-scope-bar';
        const info = document.createElement('span');
        info.className = 'bookmark-scope-label';
        info.append(lucideIcon('filter'), Object.assign(document.createElement('span'), { textContent: scopeProj.name }));
        const clear = document.createElement('button');
        clear.type = 'button';
        clear.className = 'bookmark-scope-clear';
        clear.textContent = 'Show all';
        clear.onclick = () => toggleScope(scopeProj.id);
        bar.append(info, clear);
        parts.push(bar);
      }
    }

    // Pinned section header
    const head = document.createElement('div');
    head.className = 'folder-head bookmark-head';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'folder-toggle';
    toggle.setAttribute('aria-expanded', String(!state.pinnedFolded));
    toggle.append(
      lucideIcon(state.pinnedFolded ? 'chevron-right' : 'chevron-down', 'folder-chevron'),
      Object.assign(document.createElement('span'), { textContent: 'Pinned' }),
    );
    toggle.onclick = () => {
      state.pinnedFolded = !state.pinnedFolded;
      saveState();
      render();
    };
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'folder-new';
    addBtn.title = 'New project bucket';
    addBtn.setAttribute('aria-label', 'New project bucket');
    addBtn.append(lucideIcon('plus'));
    addBtn.onclick = () => {
      state.pinnedFolded = false;
      creatingProject = true;
      render();
    };
    head.append(toggle, addBtn);
    parts.push(head);

    if (!state.pinnedFolded) {
      const list = document.createElement('ul');
      list.className = 'history bookmark-list';
      list.setAttribute('aria-label', 'Pinned chats and projects');

      if (creatingProject) {
        const li = document.createElement('li');
        li.className = 'bookmark-inline-li';
        const form = document.createElement('form');
        form.className = 'bookmark-inline-form';
        const input = document.createElement('input');
        input.type = 'text';
        input.maxLength = 64;
        input.placeholder = 'Project name (e.g. Ideas, Debug)…';
        input.setAttribute('aria-label', 'New project name');
        form.append(input);
        const cancel = () => { creatingProject = false; render(); };
        form.onsubmit = ev => {
          ev.preventDefault();
          const proj = createProject(input.value);
          creatingProject = false;
          if (!proj) render();
        };
        input.onkeydown = ev => { if (ev.key === 'Escape') { ev.preventDefault(); cancel(); } };
        input.onblur = () => { if (!input.value.trim()) cancel(); };
        li.append(form);
        list.append(li);
        setTimeout(() => input.focus(), 0);
      }

      // Individually pinned chats
      for (const key of state.pinned) {
        const row = byKey.get(key);
        if (!row) continue;
        list.append(renderChatRow(row, () => togglePin(key), 'Unpin chat'));
      }

      // Virtual project buckets
      for (const proj of state.projects) {
        const projRows = proj.chats.map(k => byKey.get(k)).filter(Boolean);
        const headerLi = document.createElement('li');
        headerLi.className = 'bookmark-project';
        headerLi.setAttribute('role', 'presentation');

        if (renamingProjectId === proj.id) {
          const form = document.createElement('form');
          form.className = 'bookmark-inline-form';
          const input = document.createElement('input');
          input.type = 'text';
          input.maxLength = 64;
          input.value = proj.name;
          input.setAttribute('aria-label', 'Rename project');
          form.append(input);
          const done = () => { renamingProjectId = null; render(); };
          form.onsubmit = ev => {
            ev.preventDefault();
            renameProject(proj.id, input.value);
            renamingProjectId = null;
            render();
          };
          input.onkeydown = ev => { if (ev.key === 'Escape') { ev.preventDefault(); done(); } };
          input.onblur = done;
          headerLi.append(form);
          list.append(headerLi);
          setTimeout(() => { input.focus(); input.select(); }, 0);
          continue;
        }

        const pHead = document.createElement('div');
        pHead.className = 'folder-head bookmark-project-head' + (state.scopeId === proj.id ? ' scoped' : '');

        const pToggle = document.createElement('button');
        pToggle.type = 'button';
        pToggle.className = 'folder-toggle';
        pToggle.setAttribute('aria-expanded', String(!proj.folded));
        pToggle.append(
          lucideIcon(proj.folded ? 'chevron-right' : 'chevron-down', 'folder-chevron'),
          lucideIcon('layers', 'bookmark-project-icon'),
          Object.assign(document.createElement('span'), { textContent: proj.name }),
          Object.assign(document.createElement('span'), { className: 'bookmark-count', textContent: String(projRows.length) }),
        );
        pToggle.onclick = () => {
          proj.folded = !proj.folded;
          saveState();
          render();
        };

        const scopeBtn = document.createElement('button');
        scopeBtn.type = 'button';
        scopeBtn.className = 'folder-new bookmark-scope-btn' + (state.scopeId === proj.id ? ' active' : '');
        scopeBtn.title = state.scopeId === proj.id ? 'Show all chats' : 'Focus sidebar on ' + proj.name;
        scopeBtn.setAttribute('aria-label', scopeBtn.title);
        scopeBtn.setAttribute('aria-pressed', String(state.scopeId === proj.id));
        scopeBtn.append(lucideIcon('filter'));
        scopeBtn.onclick = ev => { ev.stopPropagation(); toggleScope(proj.id); };

        const moreBtn = document.createElement('button');
        moreBtn.type = 'button';
        moreBtn.className = 'folder-new bookmark-more-btn';
        moreBtn.title = proj.name + ' options';
        moreBtn.setAttribute('aria-label', moreBtn.title);
        moreBtn.setAttribute('aria-haspopup', 'menu');
        moreBtn.append(lucideIcon('more-horizontal'));
        moreBtn.onclick = ev => { ev.stopPropagation(); showProjectMenu(proj, moreBtn); };

        pHead.append(pToggle, scopeBtn, moreBtn);
        headerLi.append(pHead);
        list.append(headerLi);

        if (!proj.folded) {
          if (projRows.length) {
            for (const row of projRows) {
              const rowLi = renderChatRow(row, () => toggleChatInProject(proj.id, row.key), 'Remove from ' + proj.name);
              rowLi.classList.add('in-project');
              list.append(rowLi);
            }
          } else {
            const emptyLi = document.createElement('li');
            emptyLi.className = 'bookmark-empty';
            emptyLi.textContent = 'Hover any chat to add it here';
            list.append(emptyLi);
          }
        }
      }

      parts.push(list);
    }

    root.replaceChildren(...parts);
  }

  // Register hover bookmark button on every saved chat row in #history.
  const removeRowAction = sidebar.registerRowAction(info => {
    if (!info.key) return null;
    const active = isBookmarked(info.key);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bookmark-row-btn' + (active ? ' active' : '');
    btn.title = active ? 'Bookmarked · manage pins & projects' : 'Bookmark or add to project';
    btn.setAttribute('aria-label', btn.title);
    btn.setAttribute('aria-haspopup', 'menu');
    btn.append(lucideIcon('bookmark'));
    btn.onclick = ev => {
      ev.stopPropagation();
      showChatPopover(info, btn);
    };
    return btn;
  });

  // React to sidebar updates emitted by renderer.js.
  scoped.on('history:render', payload => {
    lastRows = Array.isArray(payload?.rows) ? payload.rows : [];
    lastSearching = !!payload?.searching;
    render();
  });

  // Slash commands integrated automatically into Texture's "/" prompt picker.
  scoped.registerAction({
    id: 'bookmarks:pin',
    title: 'Pin or unpin chat',
    description: 'Bookmark the active chat to the top of the sidebar',
    keywords: ['bookmark', 'pin', 'unpin', 'star', 'favorite'],
    aliases: ['pin'],
    run: () => {
      const chat = sidebar.getActiveChat();
      if (!chat?.key) return sidebar.notice('Send a message first to save this chat before pinning it.');
      togglePin(chat.key);
      sidebar.notice(isPinned(chat.key) ? 'Chat pinned.' : 'Chat unpinned.');
    },
  });

  scoped.registerAction({
    id: 'bookmarks:project',
    title: 'Add chat to project bucket',
    description: 'Group the active chat into a virtual project (independent of folder)',
    keywords: ['bookmark', 'project', 'bucket', 'group', 'workspace', 'scope', 'ghost'],
    aliases: ['project', 'bucket'],
    run: () => {
      const chat = sidebar.getActiveChat();
      if (!chat?.key) return sidebar.notice('Send a message first to save this chat before adding it to a project.');
      const anchor = document.querySelector('#sidebar .side-item.active') || document.querySelector('#sidebar-plugins');
      if (anchor) showChatPopover(chat, anchor);
    },
  });

  // Apply persisted scope filter if any, then trigger initial render.
  if (state.scopeId) applyScopeFilter();
  sidebar.refresh();

  return () => {
    closePopover();
    removeRowAction();
    sidebar.setFilter(null);
    root.remove();
  };
});
