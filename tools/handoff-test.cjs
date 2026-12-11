// Tests handing a project and chat from the laptop to the server and back (handoff.cjs, sync.cjs, the server's sync
// requests), with a throwaway server, project and session folders. Run with: npm run test:handoff
const { spawn, execFileSync } = require('node:child_process');
const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const { handoff } = require('../handoff.cjs');

const root = mkdtempSync(join(tmpdir(), 'texture-handoff-test-'));
const projects = join(root, 'server-projects'), local = join(root, 'laptop', 'app'), localSessions = join(root, 'laptop-sessions');
mkdirSync(projects, { recursive: true });
mkdirSync(join(local, 'src'), { recursive: true });
writeFileSync(join(local, 'README.md'), '# App\n');
writeFileSync(join(local, 'src', 'main.js'), 'console.log(1)\n');
writeFileSync(join(local, '.gitignore'), 'node_modules/\n');
mkdirSync(join(local, 'node_modules', 'big'), { recursive: true });
writeFileSync(join(local, 'node_modules', 'big', 'index.js'), 'ignored');
writeFileSync(join(local, 'run.sh'), '#!/bin/sh\necho hi\n', { mode: 0o755 });
const git = (...args) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: local, stdio: 'pipe' });
git('init', '-q'); git('add', '.'); git('commit', '-qm', 'first');
// A session saved for the laptop folder, mentioning its path.
mkdirSync(localSessions, { recursive: true });
const sessionName = '2026-01-01T00-00-00-000Z_' + randomUUID() + '.jsonl';
writeFileSync(join(localSessions, sessionName), JSON.stringify({ type: 'session', version: 3, id: randomUUID(), timestamp: new Date().toISOString(), cwd: local }) + '\n'
  + JSON.stringify({ type: 'message', id: 'm1', parentId: null, timestamp: new Date().toISOString(), message: { role: 'user', content: 'Edit ' + local + '/src/main.js', timestamp: 1 } }) + '\n');

const key = randomUUID() + randomUUID(), port = 20000 + Math.floor(Math.random() * 20000);
const server = spawn(process.execPath, [join(__dirname, '..', 'server.cjs')], {
  env: { ...process.env, PORT: String(port), TEXTURE_ACCESS_KEY: key, TEXTURE_DATA: join(root, 'data'), TEXTURE_PROJECTS: projects, TEXTURE_SMOKE: '1', PI_CODING_AGENT_SESSION_DIR: join(root, 'server-sessions') },
  stdio: ['ignore', 'ignore', 'inherit'],
});
const fail = message => { throw Error(message); };
const read = (...p) => readFileSync(join(...p), 'utf8');

async function main() {
  const serverInfo = { url: 'http://127.0.0.1:' + port, key };
  for (let i = 0; i < 100 && !(await fetch(serverInfo.url + '/health').catch(() => null))?.ok; i++) await new Promise(r => setTimeout(r, 50));
  const remote = join(projects, 'app');
  const common = { server: serverInfo, localSessions: async () => localSessions, backups: join(root, 'laptop-backups') };

  // Up: the project (without node_modules, with .git) and the session, its paths rewritten for the server.
  const up = await handoff({ ...common, link: { local, remote, base: null }, direction: 'up', session: join(localSessions, sessionName), decide: () => fail('No conflicts expected') });
  if (read(remote, 'src', 'main.js') !== 'console.log(1)\n' || existsSync(join(remote, 'node_modules'))) fail('Project did not arrive as expected');
  if (!(require('node:fs').statSync(join(remote, 'run.sh')).mode & 0o100)) fail('Executable bit lost');
  if (execFileSync('git', ['log', '--oneline'], { cwd: remote }).toString().trim().split('\n').length !== 1) fail('Git history did not arrive');
  const sessionUp = read(up.session);
  if (!sessionUp.includes('"cwd":' + JSON.stringify(remote)) || sessionUp.includes(local + '/')) fail('Session paths were not rewritten');

  // Overnight the server changes main.js and adds a file; meanwhile the laptop only touches README.
  writeFileSync(join(remote, 'src', 'main.js'), 'console.log(2)\n');
  writeFileSync(join(remote, 'src', 'new.js'), 'export {}\n');
  writeFileSync(join(local, 'README.md'), '# App, edited on the laptop\n');
  const down = await handoff({ ...common, link: { local, remote, base: up.base }, direction: 'down', session: up.session, decide: () => fail('No conflicts expected') });
  if (read(local, 'src', 'main.js') !== 'console.log(2)\n' || read(local, 'src', 'new.js') !== 'export {}\n') fail('Server work did not come back');
  if (read(local, 'README.md') !== '# App, edited on the laptop\n') fail('Laptop edit was overwritten');
  if (!read(down.session).includes('"cwd":' + JSON.stringify(local))) fail('Session did not come back for the laptop folder');
  if (down.copied !== 2 || down.conflicts !== 0) fail('Expected 2 files copied, got ' + JSON.stringify(down));

  // Both sides change main.js, and the server deletes new.js: one conflict; keeping the laptop's version.
  writeFileSync(join(remote, 'src', 'main.js'), 'console.log("server")\n');
  writeFileSync(join(local, 'src', 'main.js'), 'console.log("laptop")\n');
  require('node:fs').rmSync(join(remote, 'src', 'new.js'));
  let asked;
  const again = await handoff({ ...common, link: { local, remote, base: down.base }, direction: 'down', session: up.session, decide: async c => { asked = c; return 'to'; } });
  if (asked?.join() !== 'src/main.js') fail('Conflict not detected: ' + asked);
  if (read(local, 'src', 'main.js') !== 'console.log("laptop")\n') fail('Kept the wrong version');
  if (existsSync(join(local, 'src', 'new.js'))) fail('Deletion on the server did not come back');
  // What the handoff replaced or deleted is in a backup.
  const backups = readdirSync(common.backups);
  if (!backups.length || !existsSync(join(common.backups, backups.at(-1), 'src', 'new.js'))) fail('Deleted file was not backed up');

  // Taking the moving side's version instead, and cancelling.
  writeFileSync(join(remote, 'README.md'), 'server readme\n');
  writeFileSync(join(local, 'README.md'), 'laptop readme\n');
  if (await handoff({ ...common, link: { local, remote, base: again.base }, direction: 'down', session: up.session, decide: async () => null }) !== null) fail('Cancel did not cancel');
  if (read(local, 'README.md') !== 'laptop readme\n') fail('Cancel changed files');
  await handoff({ ...common, link: { local, remote, base: again.base }, direction: 'down', session: up.session, decide: async () => 'from' });
  if (read(local, 'README.md') !== 'server readme\n') fail('Did not take the server version');

  // The server only writes inside its projects folder.
  await handoff({ ...common, link: { local, remote: join(root, 'elsewhere'), base: null }, direction: 'up', session: join(localSessions, sessionName), decide: () => null })
    .then(() => fail('Wrote outside the projects folder'), error => { if (!/only be moved into/.test(error.message)) throw error; });
  console.log('Texture handoff test passed');
}
main().then(() => 0, error => { console.error(error); return 1; }).then(code => { server.kill(); rmSync(root, { recursive: true, force: true }); process.exit(code); });
