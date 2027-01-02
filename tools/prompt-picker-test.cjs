// Tests for prompt-picker.js: fuzzy scoring, semantic/intent matching, path ranking, and UI/Tab completion behavior.
const assert = require('node:assert/strict');
const { fuzzyScore, semanticScore, rankItems, rankPaths, isExternalPath } = require('../prompt-picker.js');

const builtins = [
  { name: 'new', description: 'Start a new chat', source: 'texture' },
  { name: 'model', description: 'Select a model', source: 'texture' },
  { name: 'thinking', description: 'Set the thinking level', source: 'texture' },
  { name: 'compact', description: 'Compact the context, optionally with instructions', source: 'texture' },
  { name: 'name', description: 'Set the session name, or show it', source: 'texture' },
  { name: 'session', description: 'Show session information and statistics', source: 'texture' },
  { name: 'fork', description: 'Start a new session from an earlier message', source: 'texture' },
  { name: 'tree', description: 'Show this chat’s branches', source: 'texture' },
  { name: 'clone', description: 'Duplicate the session at its current position', source: 'texture' },
  { name: 'copy', description: 'Copy the last reply to the clipboard', source: 'texture' },
  { name: 'export', description: 'Export the session as HTML', source: 'texture' },
  { name: 'login', description: 'Sign in to a model provider', source: 'texture' },
  { name: 'logout', description: 'Sign out of a model provider', source: 'texture' },
  { name: 'mcp', description: 'Connectors: the MCP servers Pi can use', source: 'texture' },
  { name: 'hotkeys', description: 'Run this in the pi terminal app', source: 'terminal' },
];

const topCommand = query => rankItems(builtins, query, c => c.name, { semantic: true, desc: c => c.description })[0]?.item.name;
const hasCommand = (query, name) => rankItems(builtins, query, c => c.name, { semantic: true, desc: c => c.description }).some(r => r.item.name === name);

// Exact & fuzzy name matches always rank first.
assert.equal(topCommand('mod'), 'model');
assert.equal(topCommand('comp'), 'compact');
assert.ok(hasCommand('cp', 'copy') && hasCommand('cp', 'mcp') && hasCommand('cp', 'compact'));
assert.equal(topCommand('cpy'), 'copy');
assert.equal(topCommand('lgn'), 'login');
assert.ok(fuzzyScore('main.cjs', 'mai').indices.join(',') === '0,1,2');
assert.ok(fuzzyScore('file-view.js', 'fv').score > 0);
assert.equal(fuzzyScore('model', 'xyz'), null);

// Semantic / intent matching finds commands even when user forgets the exact name.
assert.equal(topCommand('sign in'), 'login');
assert.equal(topCommand('authenticate'), 'login');
assert.equal(topCommand('sign out'), 'logout');
assert.equal(topCommand('summarize context'), 'compact');
assert.equal(topCommand('shrink memory'), 'compact');
assert.equal(topCommand('summrize'), 'compact'); // typo-tolerant trigram fallback
assert.equal(topCommand('duplicate'), 'clone');
assert.equal(topCommand('save html'), 'export');
assert.equal(topCommand('rename'), 'name');
assert.equal(topCommand('stats'), 'session');
assert.equal(topCommand('connectors'), 'mcp');
assert.equal(topCommand('shortcuts'), 'hotkeys');
assert.ok(hasCommand('branch history', 'tree'));
assert.ok(hasCommand('branch history', 'fork'));
assert.ok(hasCommand('clear chat', 'new'));
assert.ok(hasCommand('yank reply', 'copy'));
assert.ok(hasCommand('reasoning depth', 'thinking'));

// Semantic results are marked as semantic when name did not fuzzy-match.
const signInTop = rankItems(builtins, 'sign in', c => c.name, { semantic: true, desc: c => c.description })[0];
assert.equal(signInTop.semantic, true);

// Direct prefix/name match strictly outranks semantic-only matches.
const modelRanked = rankItems(builtins, 'model', c => c.name, { semantic: true, desc: c => c.description });
assert.equal(modelRanked[0].item.name, 'model');
assert.equal(modelRanked[0].semantic, false);

// Custom plugin keywords work automatically.
const withPlugin = [...builtins, { name: 'canvas', description: 'Open drawing board', keywords: ['excalidraw', 'sketch', 'diagram'], source: 'plugin' }];
assert.equal(rankItems(withPlugin, 'excalidraw', c => c.name, { semantic: true, desc: c => c.description })[0]?.item.name, 'canvas');

// Path ranking prioritizes basename and shallow matches.
const paths = ['docs/', 'docs/android.md', 'docs/server.md', 'docs/sub/', 'docs/sub/deep.md', 'tools/', 'tools/files-test.cjs', 'tools/file-fixtures.cjs', 'file-view.js', 'deep/nested/file-view.js', 'main.cjs'];
assert.equal(rankPaths(paths, '').length, 0); // Nothing shown by default.
assert.equal(rankPaths(paths, 'docs/').length, 0); // Quiet after completing a dir until typing or explicit Tab peek.
assert.deepEqual(rankPaths(paths, 'docs/', 50, { peekDir: true }).map(r => r.item), ['docs/sub/', 'docs/android.md', 'docs/server.md']);
assert.deepEqual(rankPaths(paths, 'docs/s').map(r => r.item), ['docs/sub/', 'docs/server.md', 'docs/sub/deep.md']);
assert.equal(rankPaths(paths, 'docs/se')[0].item, 'docs/server.md');
assert.equal(rankPaths(paths, 'to')[0].item, 'tools/');
assert.equal(rankPaths(paths, 'mai')[0].item, 'main.cjs');
assert.equal(rankPaths(paths, 'fv')[0].item, 'file-view.js');
assert.equal(rankPaths(paths, 'srv')[0].item, 'docs/server.md');
assert.equal(rankPaths(paths, 'ft')[0].item, 'tools/files-test.cjs');

// External path detection for ~/ , /abs/ , ../ , ./ Tab completion.
assert.equal(isExternalPath('~/'), true);
assert.equal(isExternalPath('~/Downloads/'), true);
assert.equal(isExternalPath('~'), true);
assert.equal(isExternalPath('/etc/'), true);
assert.equal(isExternalPath('/home/user/.config'), true);
assert.equal(isExternalPath('../'), true);
assert.equal(isExternalPath('./src'), true);
assert.equal(isExternalPath('docs/server.md'), false);
assert.equal(isExternalPath('main.cjs'), false);

// External directory ranking works with ~/ and /abs/ prefixes.
const homeEntries = ['~/Desktop/', '~/Documents/', '~/Downloads/', '~/.bashrc', '~/notes.md'];
assert.deepEqual(rankPaths(homeEntries, '~/', 50, { peekDir: true }).map(r => r.item), ['~/Desktop/', '~/Documents/', '~/Downloads/', '~/.bashrc', '~/notes.md']);
assert.equal(rankPaths(homeEntries, '~/Do')[0].item, '~/Documents/');
assert.equal(rankPaths(homeEntries, '~/Dow')[0].item, '~/Downloads/');

console.log('prompt-picker-test: all assertions passed');
