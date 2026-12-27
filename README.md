# Texture

An app for [Pi](https://github.com/earendil-works/pi), on your desktop, on your phone and in the browser. Chat, fork, render HTML, run it on a home server and pick it up anywhere. That kind of thing.

![Texture on the desktop and on a phone](docs/screenshot.png)

## Where it runs

- **Desktop.** An Electron app. It runs Pi on your computer and can also drive your servers.
- **Phone.** An Android app that connects to your Texture server.
- **Web.** The server hosts the same app at its own address. Open it in any browser and enter the access key.

The phone and the browser need a [Texture server](docs/server.md). The desktop app works on its own.

## Features

- **Chats that render.** Markdown, math, code, scrollable tables and live HTML previews. Click an image to view it full size and zoom in.
- **Sign-ins.** `/login` signs in to a model provider with Pi's own flows: a subscription in the browser, a device code, or an API key, on this computer or a server. `/logout` signs out, and the model picker has a shortcut.
- **Starter set.** After your first sign-in, Texture offers a few recommended Pi packages (web search, subagents, questions, to-dos and memory). Pick the ones you want, or skip it. They are marked in Browse catalog too.
- **Files.** A document, spreadsheet, image or web page Pi makes gets a card under its answer: click it to open it beside the chat (on a phone, full screen), or download it (on the desktop, show it in its folder). Links to such files open the same preview. Word (`.docx`), Excel (`.xlsx`), PowerPoint (`.pptx`), PDF, CSV and HTML files show in a sandboxed, offline page in your theme's colors (slides keep their own), up to 25 MB; macros, animations and linked content are left out. Older formats open in their own app.
- **Widgets.** Pi can draw diagrams, charts, maps and small interactive tools right in the chat (its `show_widget` tool, which Texture adds). They follow your theme, run offline with Texture's own copies of Chart.js and D3, and a button in one can suggest your next message.
- **Tidy work.** Tool calls fold into one line. While Pi works, it shows a live status and the output's last lines; when done, the steps, time and cost.
- **Queue and steer.** Keep typing while Pi works: messages wait above the box and go out in order. Steer sends one into the current work; you can also edit or remove it. Stop ends the work but keeps the queue, which waits until you send something.
- **To-do list.** With the `@juicesharp/rpiv-todo` package, Pi's steps show above the message box: the current one, and all of them when you open it.
- **A ping when it's done.** A notification on the desktop, a buzz on the phone.
- **Browser (desktop app).** A web page beside the chat that you and Pi share: Pi can open your dev server, click, type, read the console and take screenshots while you watch. It asks you before it uses any site that isn't on this computer, and has a switch in Packages.
- **Longest reply.** Replies are limited to 64,000 tokens, as some providers refuse a message when your credit doesn’t cover the longest reply a model can give. Change it as you set up, or in Settings → Chats.
- **Chat settings.** Settings → Chats also has two of Pi's own: whether long chats are summarized, and whether Pi keeps the provider's cache warm between messages, which costs a little.
- **Monitors.** Pi can watch a command that keeps running while the chat goes on, such as a dev server, a build or a CI run, and reacts to what it prints. What is running shows at the end of the chat, with Stop. A monitor has a time limit (10 minutes unless Pi sets another, 2 hours at most) and ends with its chat; the tool has a switch in Packages.
- **Scheduled tasks.** Let Pi run a prompt in a project once, daily, on chosen weekdays or every few hours. Ask for it in a chat (“every weekday at 9, check my open issues”, “remind me here in an hour”) or add it yourself; what Pi schedules shows as a card with Undo, and the tool has a switch in Packages. Each run is an ordinary chat, marked in the sidebar when it is done or failed. On a desktop or phone they run while Texture is open, on a server always.
- **Search** across every chat, on this computer and on your servers.
- **Branches.** Edit a message and try again in the same chat: every version stays, a click apart, with an overview of them all.
- **Fork and copy** any message in one click.
- **Model and thinking pickers.** Your last pick is the default for new chats.
- **Pi packages.** Browse, install, update and toggle extensions, skills and prompts. Packages with a newer version on npm say so. On the desktop app, the device button in the top bar switches to the packages of a server you are connected to.
- **Connectors.** Let Pi use other services through MCP servers: pick one in Browse catalog (popular services, and a search of the official MCP Registry) or add it by its address or command, sign in, switch it on or off, or edit its JSON. They are Pi's own (`~/.pi/agent/mcp.json`), so `pi` in a terminal has them too. Needs Pi 0.99 or newer.
- **Usage.** See what you've spent.
- **Themes and shortcuts.** 14 colour themes, and every keyboard shortcut can be changed in Settings.
- **Home server.** Chats keep running while your laptop sleeps. Add as many servers as you like.
- **Move chats between devices.** Laptop to server and back; files sync along.
- **Copy your Pi setup** to a server, or a server's setup to this computer, in one click.

## Run

The desktop app uses the Pi you have, and offers to install it if you don't, along with the Node.js it needs. Sign in to a provider with `/login`, in Texture or in `pi`.

**Desktop.** On Debian/Ubuntu, grab the `.deb` from [Releases](https://github.com/RIGIK93/texture/releases). On NixOS, run `nix run github:RIGIK93/texture` (or add the flake's `packages.<system>.default` / `overlays.default` to your config). Otherwise:

```sh
nix develop   # or just have Node on PATH
npm ci
npm start
```

**Phone and web.** Deploy the server (a Dockerfile is included), then open its address in a browser or in the Android app. See [docs/server.md](docs/server.md).

Pi runs with your permissions, so only open projects you trust.

## More

- [Home server](docs/server.md): deploy, connect from a phone or a browser, move chats
- [Android](docs/android.md): build and sign the app
- `npm test`, `npm run test:server`, `npm run test:handoff`, `npm run test:queue`, `npm run test:branches`, `npm run test:schedule`, `npm run test:monitor`, `npm run test:browser`, `npm run test:settings`, `npm run test:files`: tests
- `npm run test:files`: file cards and previews, with hostile and broken files it makes itself
- `npm run test:connectors [folder of @earendil-works/pi-coding-agent]…`: tests connectors with the Pi you have (or those), as they use its insides
- `npm run logo`: redraws the pie

## License

MIT
