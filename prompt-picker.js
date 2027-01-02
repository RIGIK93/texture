// Fuzzy & lightweight semantic prompt picker for "/" commands, command arguments, and path completion.
// Zero dependencies and zero network calls: runs identically in Electron, server.cjs, and Android WebView.
// Also exports a small source/arg registry so future plugins (Phase 2) can plug directly into "/".
(() => {
  'use strict';

  // Concept clusters for lightweight offline semantic/intent matching on commands.
  // Commands can also carry their own `keywords` array for plugin-defined concepts.
  const CONCEPTS = [
    ['new', 'fresh', 'reset', 'clear', 'start', 'blank', 'restart', 'clean', 'conversation'],
    ['model', 'llm', 'ai', 'gpt', 'claude', 'gemini', 'provider', 'engine', 'switch', 'brain', 'swap'],
    ['thinking', 'think', 'reason', 'reasoning', 'effort', 'depth', 'budget', 'smart', 'cot', 'slow', 'fast'],
    ['compact', 'summarize', 'summary', 'summarise', 'condense', 'compress', 'shrink', 'trim', 'shorten', 'context', 'memory', 'token', 'window'],
    ['name', 'rename', 'title', 'label', 'heading', 'tag', 'call'],
    ['session', 'info', 'status', 'stats', 'statistics', 'details', 'usage', 'cost', 'tokens', 'count', 'about', 'meta'],
    ['fork', 'branch', 'split', 'rewind', 'earlier', 'undo', 'checkpoint', 'diverge', 'back'],
    ['tree', 'branch', 'branches', 'graph', 'history', 'timeline', 'map', 'forks', 'overview', 'navigate'],
    ['clone', 'duplicate', 'copy', 'backup', 'snapshot', 'replica', 'dup'],
    ['copy', 'yank', 'clipboard', 'grab', 'last', 'reply', 'response', 'paste'],
    ['export', 'save', 'download', 'html', 'file', 'output', 'dump', 'archive', 'backup', 'share'],
    ['login', 'signin', 'auth', 'authenticate', 'account', 'credentials', 'oauth', 'key', 'token', 'connect', 'sign'],
    ['logout', 'signout', 'disconnect', 'auth', 'account', 'sign'],
    ['mcp', 'connector', 'connectors', 'tool', 'tools', 'plugin', 'plugins', 'server', 'servers', 'integration', 'extend', 'extension'],
    ['settings', 'config', 'configuration', 'prefs', 'preferences', 'options', 'setup'],
    ['reload', 'refresh', 'reread', 'rescan', 'update'],
    ['resume', 'continue', 'reopen', 'previous', 'load', 'open', 'recent'],
    ['import', 'load', 'bring', 'restore'],
    ['share', 'publish', 'link', 'send'],
    ['bug', 'issue', 'error', 'report', 'feedback', 'broken', 'crash', 'problem'],
    ['hotkeys', 'shortcut', 'shortcuts', 'keybind', 'keybinds', 'keybinding', 'keybindings', 'keys', 'keyboard', 'bind'],
    ['changelog', 'changes', 'notes', 'release', 'releases', 'whatsnew', 'version'],
    ['quit', 'exit', 'close', 'bye', 'leave', 'stop'],
  ];

  const STOP_WORDS = new Set(['a', 'an', 'the', 'to', 'of', 'in', 'on', 'for', 'and', 'or', 'is', 'my', 'me', 'it', 'this', 'that', 'with', 'from', 'at', 'by', 'as', 'be', 'do', 'how', 'can', 'i']);
  const WORD_BOUNDARY = /[\s/_\-.:]/;

  const tokenize = text => String(text ?? '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(w => w.length > 0);

  const meaningfulTokens = text => tokenize(text).filter(w => w.length > 1 && !STOP_WORDS.has(w));

  // Pre-build token -> set of related concept tokens for O(1) expansion.
  const conceptIndex = new Map();
  for (const cluster of CONCEPTS) {
    for (const term of cluster) {
      let related = conceptIndex.get(term);
      if (!related) { related = new Set(); conceptIndex.set(term, related); }
      for (const other of cluster) if (other !== term) related.add(other);
    }
  }

  function stem(word) {
    if (word.length <= 3) return word;
    if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
    if (word.endsWith('ies') && word.length > 4) return word.slice(0, -3) + 'y';
    if (word.endsWith('es') && word.length > 4) return word.slice(0, -2);
    if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
    if (word.endsWith('s') && word.length > 3 && !word.endsWith('ss')) return word.slice(0, -1);
    return word;
  }

  // Character trigram set for typo-tolerant similarity (Dice coefficient).
  function trigrams(text) {
    const clean = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!clean) return new Set();
    const padded = ' ' + clean + ' ';
    const out = new Set();
    if (padded.length < 3) { out.add(padded); return out; }
    for (let i = 0; i <= padded.length - 3; i++) out.add(padded.slice(i, i + 3));
    return out;
  }

  function trigramDice(a, b) {
    if (!a.size || !b.size) return 0;
    let shared = 0;
    for (const gram of a) if (b.has(gram)) shared++;
    return (2 * shared) / (a.size + b.size);
  }

  function isWordBoundary(text, index) {
    if (index === 0) return true;
    const prev = text[index - 1], curr = text[index];
    if (WORD_BOUNDARY.test(prev)) return true;
    return prev === prev.toLowerCase() && curr === curr.toUpperCase() && curr !== curr.toLowerCase();
  }

  // fzf-inspired subsequence scorer. Returns { score, indices } or null if no match.
  function fuzzyScore(text, query) {
    const target = String(text ?? '');
    const q = String(query ?? '');
    if (!q) return { score: 0, indices: [] };
    const tl = target.toLowerCase(), ql = q.toLowerCase();

    // Fast path: exact substring gets a crisp highlight and strong bonus.
    const exactAt = tl.indexOf(ql);
    if (exactAt !== -1) {
      const indices = [];
      for (let i = 0; i < ql.length; i++) indices.push(exactAt + i);
      let score = 200 + ql.length * 8;
      if (exactAt === 0) score += 120;
      else if (isWordBoundary(target, exactAt)) score += 60;
      if (tl.length === ql.length) score += 80;
      score -= Math.min(40, target.length - ql.length) * 0.5;
      return { score, indices };
    }

    // Greedy left-to-right feasibility check, preferring word-boundary matches when available.
    const indices = [];
    let qi = 0, score = 0, lastMatch = -1, consecutive = 0;
    for (let ti = 0; ti < tl.length && qi < ql.length; ti++) {
      if (tl[ti] !== ql[qi]) continue;
      // If this character is NOT on a boundary and there is a boundary match for the same char ahead, prefer checking later.
      if (!isWordBoundary(target, ti) && lastMatch !== ti - 1) {
        const nextBoundary = findBoundaryMatch(target, tl, ql, qi, ti + 1);
        if (nextBoundary !== -1) { ti = nextBoundary; }
      }
      indices.push(ti);
      let pts = 10;
      if (ti === 0) pts += 28;
      else if (isWordBoundary(target, ti)) pts += 18;
      if (lastMatch === ti - 1) {
        consecutive++;
        pts += 14 + Math.min(consecutive, 5) * 4;
      } else {
        consecutive = 0;
        if (lastMatch !== -1) pts -= Math.min(18, (ti - lastMatch - 1) * 1.5);
      }
      if (target[ti] === q[qi]) pts += 2;
      score += pts;
      lastMatch = ti;
      qi++;
    }
    if (qi !== ql.length) return null;
    score -= Math.min(30, target.length - ql.length) * 0.35;
    return { score, indices };
  }

  function findBoundaryMatch(target, tl, ql, qi, start) {
    let idx = start;
    while (idx < tl.length) {
      if (tl[idx] === ql[qi] && isWordBoundary(target, idx)) {
        // Ensure remaining query chars still fit after idx.
        let r = qi + 1, k = idx + 1;
        while (r < ql.length && k < tl.length) {
          if (tl[k] === ql[r]) r++;
          k++;
        }
        return r === ql.length ? idx : -1;
      }
      idx++;
    }
    return -1;
  }

  function expandedTerms(tokens) {
    const out = new Set();
    for (const tok of tokens) {
      out.add(tok);
      const st = stem(tok);
      out.add(st);
      const direct = conceptIndex.get(tok);
      if (direct) for (const d of direct) out.add(d);
      const stemmed = conceptIndex.get(st);
      if (stemmed) for (const d of stemmed) out.add(d);
    }
    return out;
  }

  // Computes a lightweight semantic / description relevance score for a command item.
  // Returns { score, semantic: boolean } or null.
  function semanticScore(item, query) {
    const qTokens = meaningfulTokens(query);
    if (!qTokens.length) return null;

    const nameTokens = tokenize(item.name);
    const descTokens = meaningfulTokens(item.description);
    const kwTokens = (item.keywords ?? []).flatMap(tokenize);
    const docTokens = new Set([...nameTokens, ...nameTokens.map(stem), ...descTokens, ...descTokens.map(stem), ...kwTokens, ...kwTokens.map(stem)]);
    const docExpanded = expandedTerms([...nameTokens, ...kwTokens]);
    const docText = [item.name, item.description ?? '', ...(item.keywords ?? [])].join(' ').toLowerCase();

    let tokenHits = 0, conceptHits = 0, score = 0;
    const qExpanded = expandedTerms(qTokens);

    for (const qt of qTokens) {
      const qs = stem(qt);
      if (docTokens.has(qt) || docTokens.has(qs)) {
        tokenHits++;
        score += 36;
      } else if (docText.includes(qt)) {
        tokenHits++;
        score += 24;
      } else if (docExpanded.has(qt) || docExpanded.has(qs)) {
        conceptHits++;
        score += 28;
      } else {
        // Cross-check if any query concept expansion hits the command's own tokens.
        const qtExp = expandedTerms([qt]);
        let hit = false;
        for (const e of qtExp) {
          if (docTokens.has(e) || docTokens.has(stem(e))) { hit = true; break; }
        }
        if (hit) {
          conceptHits++;
          score += 26;
        } else {
          // Typo-tolerant trigram fallback against command tokens and their concept expansions.
          const qTri = trigrams(qt);
          let bestDice = 0;
          for (const dt of docTokens) {
            if (Math.abs(dt.length - qt.length) > 3) continue;
            const d = trigramDice(qTri, trigrams(dt));
            if (d > bestDice) bestDice = d;
          }
          if (bestDice < 0.50) {
            for (const dt of docExpanded) {
              if (Math.abs(dt.length - qt.length) > 2) continue;
              const d = trigramDice(qTri, trigrams(dt));
              if (d >= 0.55 && d > bestDice) bestDice = d;
            }
          }
          if (bestDice >= 0.50) {
            conceptHits++;
            score += Math.round(bestDice * 24);
          }
        }
      }
    }

    // Bonus when multiple concepts in the query align with the command.
    if (qExpanded.size > 0 && conceptHits + tokenHits > 0) {
      const coverage = (tokenHits + conceptHits) / qTokens.length;
      if (coverage < 0.5 && qTokens.length >= 2) return null;
      score = score * (0.65 + 0.35 * coverage);
    }

    if (tokenHits === 0 && conceptHits === 0) return null;
    // Always keep semantic matches strictly below direct exact/prefix name matches.
    return { score: Math.min(180, Math.round(score)), semantic: tokenHits === 0 || conceptHits > 0 };
  }

  // Ranks general items (commands, models, thinking levels, fork messages).
  // Returns entries: [{ item, score, indices, semantic }]
  function rankItems(items, query, key, { semantic = false, desc = null } = {}) {
    const q = String(query ?? '').trim();
    if (!q) return items.map(item => ({ item, score: 0, indices: [], semantic: false }));
    const results = [];
    for (const item of items) {
      const primary = String(key(item) ?? '');
      const fz = fuzzyScore(primary, q);
      let sem = null;
      if (semantic) {
        const descText = typeof desc === 'function' ? desc(item) : (item.description ?? '');
        sem = semanticScore({ name: primary, description: descText, keywords: item.keywords }, q);
      }
      if (fz) {
        // Direct name/key fuzzy match always leads; semantic match can break ties.
        const total = fz.score + 220 + (sem ? sem.score * 0.25 : 0);
        results.push({ item, score: total, indices: fz.indices, semantic: false });
      } else if (sem) {
        results.push({ item, score: sem.score, indices: [], semantic: true });
      }
    }
    results.sort((a, b) => b.score - a.score);
    return results;
  }

  function isExternalPath(token) {
    return token === '~' || token.startsWith('~/') || token.startsWith('../') || token.startsWith('./') || token.startsWith('/') || token === '..' || token === '.';
  }

  function directChild(path, dirPrefix) {
    if (!dirPrefix) {
      const slash = path.indexOf('/');
      return slash === -1 || slash === path.length - 1;
    }
    if (!path.startsWith(dirPrefix) || path === dirPrefix) return false;
    const rest = path.slice(dirPrefix.length);
    const slash = rest.indexOf('/');
    return slash === -1 || slash === rest.length - 1;
  }

  // Path-focused Vertico/fzf scorer: strict explicit path matching (no semantic expansion).
  // When query contains '/', scopes to that directory and favors direct children for step-by-step Tab navigation.
  function rankPaths(paths, query, limit = 200, { peekDir = false } = {}) {
    const q = String(query ?? '');
    if (!q) return [];
    const lastSlash = q.lastIndexOf('/');
    const hasSlash = lastSlash !== -1;
    const dirPrefix = hasSlash ? q.slice(0, lastSlash + 1) : '';
    const leaf = hasSlash ? q.slice(lastSlash + 1) : q;

    if (hasSlash && !leaf) {
      if (!peekDir) return [];
      return paths
        .filter(p => directChild(p, dirPrefix))
        .sort((a, b) => {
          const ad = a.endsWith('/') ? 0 : 1, bd = b.endsWith('/') ? 0 : 1;
          return ad !== bd ? ad - bd : a.localeCompare(b);
        })
        .slice(0, limit)
        .map(p => ({ item: p, score: 0, indices: [], semantic: false }));
    }

    const results = [];
    for (const p of paths) {
      if (hasSlash && (!p.startsWith(dirPrefix) || p === dirPrefix)) continue;
      const isDirect = directChild(p, dirPrefix);
      const target = hasSlash ? p.slice(dirPrefix.length) : p;
      const fz = fuzzyScore(target, leaf);
      if (!fz) continue;
      let score = fz.score;
      const trimmed = p.endsWith('/') ? p.slice(0, -1) : p;
      const slash = trimmed.lastIndexOf('/');
      const base = slash === -1 ? trimmed : trimmed.slice(slash + 1);
      const baseFz = fuzzyScore(base, leaf);
      if (baseFz) score += 90 + baseFz.score * 0.35;
      if (isDirect) score += 140;
      const depth = (trimmed.match(/\//g) || []).length;
      score -= depth * 2;
      const indices = hasSlash ? [...Array.from({ length: dirPrefix.length }, (_, i) => i), ...fz.indices.map(i => i + dirPrefix.length)] : fz.indices;
      results.push({ item: p, score, indices, semantic: false });
    }
    results.sort((a, b) => b.score - a.score || (a.item.endsWith('/') ? -1 : 1) - (b.item.endsWith('/') ? -1 : 1) || a.item.localeCompare(b.item));
    return results.slice(0, limit);
  }

  // Renders text with matched character positions highlighted via <mark class="command-match">.
  function appendHighlighted(el, text, indices, offset = 0) {
    if (!indices || !indices.length) { el.textContent = text; return; }
    const marks = new Set(indices.map(i => i - offset));
    let buf = '', inMark = false;
    const flush = () => {
      if (!buf) return;
      if (inMark) {
        const m = document.createElement('mark');
        m.className = 'command-match';
        m.textContent = buf;
        el.append(m);
      } else {
        el.append(document.createTextNode(buf));
      }
      buf = '';
    };
    for (let i = 0; i < text.length; i++) {
      const want = marks.has(i);
      if (want !== inMark) { flush(); inMark = want; }
      buf += text[i];
    }
    flush();
  }

  function create(opts) {
    const {
      prompt,
      menu,
      bar = null,
      getBuiltins,
      getPiCommands,
      getTerminalOnly,
      getActive,
      rpc,
      getFiles,
      listDir = null,
    } = opts;

    const argCache = new Map();
    const commandSources = new Map();
    const argProviders = new Map();
    let menuItems = [];
    let menuIndex = 0;
    let dismissedFor = null;
    let pathTabToken = null; // Set when user explicitly triggers bare-path Tab completion.

    // Built-in argument providers for core Pi commands.
    argProviders.set('model', {
      label: '/model',
      load: async () => (await rpc('get_available_models')).models,
      rank: (models, query) => {
        const active = getActive();
        return rankItems(models, query, m => m.provider + '/' + m.id, {
          semantic: true,
          desc: m => m.name ?? '',
        }).map(({ item: m, indices, semantic }) => {
          const current = active?.model && m.provider === active.model.provider && m.id === active.model.id;
          return {
            label: m.provider + '/' + m.id,
            indices,
            semantic,
            description: (m.name ?? '') + (current ? ' · current' : ''),
            source: m.reasoning ? 'reasoning' : '',
            value: '/model ' + m.provider + '/' + m.id,
          };
        });
      },
    });
    argProviders.set('thinking', {
      label: '/thinking',
      load: async () => (await rpc('get_available_thinking_levels')).levels,
      rank: (levels, query) => {
        const active = getActive();
        return rankItems(levels, query, l => l).map(({ item: l, indices }) => ({
          label: l,
          indices,
          semantic: false,
          description: l === active?.thinking ? 'current' : '',
          source: '',
          value: '/thinking ' + l,
        }));
      },
    });
    argProviders.set('fork', {
      label: '/fork',
      load: async () => (await rpc('get_fork_messages')).messages,
      rank: (messages, query) => {
        const list = messages.map((m, i) => ({ n: String(i + 1), text: m.text.replace(/\s+/g, ' ') }));
        return rankItems(list, query, m => m.n, { semantic: true, desc: m => m.text }).map(({ item: m, indices, semantic }) => ({
          label: m.n,
          indices,
          semantic,
          description: m.text,
          source: '',
          value: '/fork ' + m.n,
        }));
      },
    });

    function registerCommandSource(id, provider) {
      commandSources.set(id, provider);
      return () => commandSources.delete(id);
    }

    function registerArgProvider(command, provider) {
      argProviders.set(command, provider);
      return () => { if (argProviders.get(command) === provider) argProviders.delete(command); };
    }

    function allCommands() {
      const extra = [];
      for (const provider of commandSources.values()) {
        const list = typeof provider === 'function' ? provider() : provider;
        if (Array.isArray(list)) extra.push(...list);
      }
      const combined = [...getBuiltins(), ...extra, ...getPiCommands(), ...getTerminalOnly()];
      return combined.filter((c, i, list) => list.findIndex(o => o.name === c.name) === i);
    }

    function cached(key, load, onLoaded) {
      if (argCache.has(key)) return argCache.get(key);
      argCache.set(key, null);
      load().then(value => {
        argCache.set(key, value);
        if (onLoaded) onLoaded(value);
        else update();
      }).catch(() => argCache.delete(key));
      return null;
    }

    function setBar(_mode, shown, total) {
      if (!bar) return;
      if (!shown) { bar.hidden = true; return; }
      const countEl = document.createElement('span');
      countEl.className = 'command-bar-count';
      countEl.textContent = total > shown ? `${shown} / ${total}` : `${shown}`;
      bar.replaceChildren(countEl);
      bar.hidden = false;
    }

    function hide({ remember = false } = {}) {
      menu.hidden = true;
      if (bar) bar.hidden = true;
      menuItems = [];
      prompt.removeAttribute('aria-activedescendant');
      if (remember) dismissedFor = prompt.value + '\0' + prompt.selectionStart;
      pathTabToken = null;
    }

    function isKnownCommand(name) {
      return allCommands().some(c => c.name === name);
    }

    // Detects the token right before the caret for Tab path completion (#95), including ~/, ../, ./, and /abs/.
    function barePathAtCaret(text, caret) {
      const before = text.slice(0, caret);
      const m = /(?:^|\s)([^\s@]+)$/.exec(before);
      if (!m) return null;
      const token = m[1];
      const start = caret - token.length;
      const atLineStart = start === 0 || !before.slice(0, start).trim();
      // Keep leading /command names for slash commands; allow leading ~/, ./, ../, and any path after whitespace.
      if (atLineStart && token.startsWith('/') && token.indexOf('/', 1) === -1 && !token.endsWith('/')) return null;
      return { token, start, end: caret };
    }

    function dirPartOf(query) {
      if (query === '~') return '~';
      if (query === '.' || query === '..') return query;
      const slash = query.lastIndexOf('/');
      return slash === -1 ? '' : query.slice(0, slash + 1);
    }

    function formatSource(source, semantic) {
      const s = !source || source === 'texture' ? '' : source.toLowerCase();
      if (semantic) return s ? '~ ' + s : '~';
      return s;
    }

    function buildPathItems(text, start, caret, query, prefix = '', { peekDir = false } = {}) {
      if (!query) return { mode: 'Files', items: [], total: 0 };
      const external = !!listDir && isExternalPath(query);
      let pool = [];
      let effectiveQuery = query;
      if (external) {
        const dir = dirPartOf(query);
        const cacheKey = 'dir:' + dir;
        pool = cached(cacheKey, () => listDir(dir === '~' ? '~/' : dir)) ?? [];
        if (query === '~' || query === '.' || query === '..') effectiveQuery = query + '/';
      } else {
        pool = cached('files', getFiles) ?? [];
      }
      const ranked = rankPaths(pool, effectiveQuery, 200, { peekDir });
      const items = ranked.map(({ item: f, indices }) => {
        const isDir = f.endsWith('/');
        const insert = f + (isDir ? '' : ' ');
        return {
          label: prefix + f,
          labelOffset: prefix.length,
          indices,
          semantic: false,
          description: '',
          source: '',
          value: text.slice(0, start) + insert + text.slice(caret),
          caret: start + insert.length,
          isDir,
        };
      });
      return { mode: 'Files', items, total: pool.length };
    }

    let peekNext = false;

    function compute() {
      const text = prompt.value;
      const caret = prompt.selectionStart;
      const peekDir = peekNext;
      peekNext = false;

      // 1. Slash command name (or multi-word semantic search when first word is not an existing command).
      // Don't treat filesystem paths like /etc/hosts or /home/user as slash commands.
      let match = /^\/([\w:.-]*)$/.exec(text);
      if (!match && text.startsWith('/') && !text.includes('\n')) {
        const multi = /^\/([^\s/]+)\s+(.+)$/.exec(text);
        if (multi && !isKnownCommand(multi[1]) && !argProviders.has(multi[1])) {
          match = [text, text.slice(1)];
        }
      }
      if (match) {
        pathTabToken = null;
        const all = allCommands();
        const ranked = rankItems(all, match[1], c => c.name, { semantic: true, desc: c => c.description ?? '' });
        const items = ranked.map(({ item: c, indices, semantic }) => ({
          label: '/' + c.name,
          labelOffset: 1,
          indices,
          semantic,
          description: (c.hint ? c.hint + ' ' : '') + (c.description ?? ''),
          source: formatSource(c.source, semantic),
          value: '/' + c.name + ' ',
        }));
        return { mode: 'Commands', items, total: all.length };
      }

      // 2. Argument completions for known commands (/model, /thinking, /fork, or plugin-registered providers).
      match = /^\/([\w:.-]+)\s+(\S*)$/.exec(text);
      if (match && argProviders.has(match[1])) {
        pathTabToken = null;
        const [, command, query] = match;
        const provider = argProviders.get(command);
        const raw = cached(command, provider.load) ?? [];
        const items = provider.rank(raw, query);
        const title = command === 'model' ? 'Models' : command === 'thinking' ? 'Thinking' : command === 'fork' ? 'Fork' : (provider.label ?? command);
        return { mode: title, items, total: raw.length };
      }

      // 3. Explicit @ file/folder references anywhere in the message (quiet until user types a character).
      match = /(?:^|\s)@([^\s@]+)$/.exec(text.slice(0, caret));
      if (match) {
        pathTabToken = null;
        const start = caret - match[1].length;
        return buildPathItems(text, start, caret, match[1], '@', { peekDir });
      }

      // 4. Bare-path Tab completion (#95) while active.
      if (pathTabToken) {
        const current = barePathAtCaret(text, caret);
        if (current && current.start === pathTabToken.start) {
          return buildPathItems(text, current.start, current.end, current.token, '', { peekDir });
        }
        pathTabToken = null;
      }

      return { mode: '', items: [], total: 0 };
    }

    function update({ force = false, resetIndex = false } = {}) {
      const sig = prompt.value + '\0' + prompt.selectionStart;
      if (!force && dismissedFor === sig) return;
      if (force || dismissedFor !== sig) dismissedFor = null;
      if (resetIndex) menuIndex = 0;

      const { mode, items, total } = compute();
      menuItems = items;
      if (!menuItems.length) {
        menu.hidden = true;
        if (bar) bar.hidden = true;
        prompt.removeAttribute('aria-activedescendant');
        return;
      }
      menuIndex = Math.min(menuIndex, menuItems.length - 1);
      menu.replaceChildren(...menuItems.map((c, i) => {
        const li = document.createElement('li');
        li.id = 'command-' + i;
        li.role = 'option';
        li.setAttribute('aria-selected', i === menuIndex);
        if (c.semantic) li.className = 'command-semantic';
        const caretEl = document.createElement('span');
        caretEl.className = 'command-caret';
        caretEl.setAttribute('aria-hidden', 'true');
        const caretDef = window.lucide?.icons?.ChevronRight;
        if (caretDef) caretEl.append(window.lucide.createElement(caretDef, { 'aria-hidden': 'true', width: 13, height: 13, 'stroke-width': 2.2 }));
        const name = document.createElement('span');
        name.className = 'command-name';
        appendHighlighted(name, c.label, c.indices, c.labelOffset ?? 0);
        const desc = document.createElement('span');
        desc.className = 'command-desc';
        desc.textContent = c.description;
        const src = document.createElement('span');
        src.className = 'command-source';
        src.textContent = c.source;
        li.append(caretEl, name, desc, src);
        li.onmousedown = e => { e.preventDefault(); pick(i); };
        return li;
      }));
      menu.dataset.mode = mode.toLowerCase();
      menu.hidden = false;
      setBar(mode, menuItems.length, total);
      prompt.setAttribute('aria-activedescendant', 'command-' + menuIndex);
      menu.children[menuIndex].scrollIntoView({ block: 'nearest' });
    }

    function pick(i) {
      const item = menuItems[i];
      if (!item) return;
      const { value, caret = value.length } = item;
      const keepPathMode = !!pathTabToken && !!item.isDir;
      prompt.value = value;
      prompt.setSelectionRange(caret, caret);
      prompt.focus();
      menuIndex = 0;
      dismissedFor = null;
      if (keepPathMode) {
        pathTabToken = { start: pathTabToken.start };
      } else {
        pathTabToken = null;
      }
      // Vertico-style: after completing a folder, stay quiet until the next letter or explicit Tab.
      peekNext = false;
      update({ force: true });
    }

    function triggerPathTab() {
      const text = prompt.value, caret = prompt.selectionStart;
      // Handle explicit @path Tab peek as well as bare/external path Tab completion (~/, /abs/, ../, ./).
      const atMatch = /(?:^|\s)@([^\s@]+)$/.exec(text.slice(0, caret));
      if (atMatch) {
        const query = atMatch[1], start = caret - query.length;
        const external = !!listDir && isExternalPath(query);
        const dir = external ? dirPartOf(query) : null;
        const list = external ? cached('dir:' + dir, () => listDir(dir === '~' ? '~/' : dir), () => { peekNext = true; update({ force: true }); }) : cached('files', getFiles, () => { peekNext = true; update({ force: true }); });
        if (!list) return true;
        const { items } = buildPathItems(text, start, caret, query, '@', { peekDir: true });
        if (!items.length) return false;
        if (items.length === 1) { menuItems = items; menuIndex = 0; pick(0); return true; }
        menuIndex = 0; peekNext = true; update({ force: true });
        return true;
      }
      const candidate = barePathAtCaret(text, caret);
      if (!candidate) return false;
      const external = !!listDir && isExternalPath(candidate.token);
      const dir = external ? dirPartOf(candidate.token) : null;
      const list = external
        ? cached('dir:' + dir, () => listDir(dir === '~' ? '~/' : dir), () => { if (pathTabToken) { peekNext = true; update({ force: true }); } })
        : cached('files', getFiles, () => { if (pathTabToken) { peekNext = true; update({ force: true }); } });
      pathTabToken = { start: candidate.start };
      if (!list) return true;
      const { items } = buildPathItems(text, candidate.start, candidate.end, candidate.token, '', { peekDir: true });
      if (!items.length) { pathTabToken = null; return false; }
      if (items.length === 1) {
        menuItems = items;
        menuIndex = 0;
        pick(0);
        return true;
      }
      menuIndex = 0;
      peekNext = true;
      update({ force: true });
      return true;
    }

    function handleKeydown(event) {
      if (!menu.hidden && menuItems.length) {
        const down = event.key === 'ArrowDown' || (event.ctrlKey && !event.metaKey && !event.altKey && event.key === 'n');
        const up = event.key === 'ArrowUp' || (event.ctrlKey && !event.metaKey && !event.altKey && event.key === 'p');
        if (down || up) {
          event.preventDefault();
          menuIndex = (menuIndex + (down ? 1 : -1) + menuItems.length) % menuItems.length;
          update({ force: true, resetIndex: false });
          return true;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          hide({ remember: true });
          return true;
        }
        if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey && !event.isComposing && prompt.value !== menuItems[menuIndex].value)) {
          event.preventDefault();
          pick(menuIndex);
          return true;
        }
      } else if (event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (triggerPathTab()) {
          event.preventDefault();
          return true;
        }
      }
      return false;
    }

    return {
      hide: () => hide(),
      update: opts => update({ resetIndex: true, ...opts }),
      pick,
      handleKeydown,
      clearCache: () => argCache.clear(),
      deleteCache: key => argCache.delete(key),
      registerCommandSource,
      registerArgProvider,
      isOpen: () => !menu.hidden && menuItems.length > 0,
    };
  }

  const api = { create, fuzzyScore, semanticScore, rankItems, rankPaths, isExternalPath, CONCEPTS };
  if (typeof window !== 'undefined') window.PromptPicker = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})();
