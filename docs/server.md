# Texture server

The Texture server runs Pi on an always-on machine. You can then:

- send a chat from the laptop and let it finish while the laptop sleeps;
- use Texture from your phone (the Android app) or from any browser.

## Deploy on Coolify

1. **New resource.** Choose Public or Private Repository and point it at this repository. Set the build pack to **Dockerfile**.
2. **Port.** Set the exposed port to `8787`. Give the server a domain, such as `https://texture.example.com`. Coolify's proxy adds HTTPS.
3. **Storage.** Add a persistent volume mounted at `/home/node`. It keeps your projects, chats, Pi's settings and the access key across redeploys.
4. **Environment variables.**
   - Add the API keys Pi needs, such as `ANTHROPIC_API_KEY` or `OPENROUTER_API_KEY`.
   - Optionally set `TEXTURE_ACCESS_KEY`. Without it, the server generates a key on first start, prints it in the log and saves it in the volume.
5. **Deploy.** Then open the deployment log and copy the access key.

The health check is `GET /health`.

## Connect

- **Phone.** Open the app and enter the address and the key, or open `https://texture.example.com/#key=<access key>` once.
- **Browser.** Open the server's address and enter the key.
- **Desktop app.** Open **Home server** in the sidebar and enter the address and the key. The key is kept in your system keyring.

## Handing chats between the laptop and the server

- **Send to server** (in a chat's top bar, on the laptop):
  - The chat's folder and the chat go to the server's projects folder (`/home/node/projects/<folder name>`).
  - A server window opens with the chat, so you can give it the overnight task and close the laptop.
- **Bring back to laptop** (in the server window):
  - The folder and the chat come back.
  - The chat opens in the main window.

### Which files move

- Only files that differ are copied. Both sides are compared by content hash.
- Texture remembers what both sides looked like after the last handoff:
  - A file changed on one side only moves without asking.
  - A file changed on both sides is a conflict. Texture asks you to use the moving side's version, keep the other side's, or cancel.
- Files your `.gitignore` excludes (such as `node_modules` or build output) stay where they are.
- `.git` goes along, so commits and branches move with the project.

### Backups

Everything a handoff overwrites or deletes is backed up first:

- on the laptop, in Texture's settings folder under `handoff-backups`;
- on the server, in `~/.texture-server/backups`.

Backups are deleted after two weeks.

## Settings

| Variable | Default | |
| --- | --- | --- |
| `PORT` | `8787` | Port to listen on |
| `TEXTURE_ACCESS_KEY` | generated | Key that clients must present |
| `TEXTURE_PROJECTS` | `~/projects` | Where folders live; handoffs only write here |
| `TEXTURE_DATA` | `~/.texture-server` | Key, uploads and backups |
| `PI_VERSION` (build argument) | `latest` | Version of Pi installed in the image |

## Run without Docker

```bash
npm ci --omit=dev && npm install -g @earendil-works/pi-coding-agent && npm run serve
```

Tests: `npm run test:server` and `npm run test:handoff`.
