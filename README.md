# Texture

A desktop GUI for Pi. It runs your installed Pi over JSON-RPC, so Pi still handles credentials, model configuration, tools, and session storage. Texture streams replies and shows expandable tool activity. Completed replies render Markdown and LaTeX. Fenced `html`/`webpage` blocks and complete HTML documents become preview cards with **View HTML**, **Back to preview**, and **Open** for a larger window. Add a title after the fence, for example `html:Landing page`.

## Run

Install and configure Pi first (run `pi` and use `/login` if needed; check `pi --version` shows 1.5.0 or a compatible release). On Linux or macOS, with Nix flakes enabled:

```sh
cd ~/code/texture
nix develop
npm ci
npm start
```

On Windows, use Node.js and Pi on PATH, then run the same npm commands without Nix. Use **Open folder** to start Pi in another project. Press **+** in the message box to pick files: images (PNG, JPEG, GIF, WebP up to 10 MB) are attached to your next message, and other files are added as `@path` references Pi can read. Type `/` in the message box to pick from Pi's commands (extension commands, prompt templates and `/skill:` skills) plus Pi's built-in commands that work outside the terminal: `/new`, `/model`, `/thinking`, `/compact`, `/name`, `/session`, `/fork`, `/clone`, `/copy` and `/export`. Terminal-only ones such as `/settings`, `/login` and `/resume` are listed too, but say to run them in `pi`. After `/model `, `/thinking ` or `/fork `, the menu suggests models, thinking levels or earlier messages, and `@` anywhere in a message suggests project files (from `git ls-files` in a repository). Pi saves its usual sessions; Texture starts a fresh chat at launch and lists the folder's saved chats in the sidebar, newest first, by `/name` or first message. Click one to reopen it with its messages and tool activity and carry on. Each open chat runs its own Pi, so you can start a new chat or open another one while a chat is still working; it keeps going in the background, shows **Working** in the sidebar, and **Done** when it finishes. Idle chats close when you leave them (Pi has saved them). **Open folder** waits until no chat is working, because it stops them all. Set up providers and models in Pi itself; `/model` switches between the ones you have. Basic extension dialogs are supported; terminal-only extension UI is not.

Hover over one of your messages and press **↳ Fork** to branch from it: a new chat opens with the conversation up to that message and the message in the box to edit and resend, while the original chat stays (and keeps working if it was). Pi's replies have **↳ Fork** too: that branch keeps the conversation through the end of that turn and leaves the box empty for a new message. Forks are marked ↳ in the sidebar and named after the first message you send in them. A fork shows **↳ Forked from …** at the top to jump back, and the original lists its forks where they branched off (**Branches here** before the message they replaced, **Continued in** at the end) so you can jump to each. Select text in the chat and press **Quote** (or Ctrl/Cmd+Shift+Q) to add it to your message as a `>` quote. Links in the chat are clickable: web links open in your browser, and file paths that exist (in replies, your messages, `@path` references and tool details, such as `src/app.js:12` or `~/notes.md`) open in their default app. Files that could run as programs are shown in their folder instead.

Use `$…$` or `\(…\)` for inline equations, and `$$…$$` or `\[…\]` for display equations. HTML renders appear where they occur in a reply and fit their height to the content. They run their own inline JavaScript and CSS in an isolated frame with no network access, no access to Texture, Pi or your files, and no navigation; external scripts, styles and images are removed (use inline code and `data:` images). Pi itself runs normally with your permissions and can use its configured tools; open only projects you trust.

Run `npm test` in a graphical session to check the real Pi RPC connection, rich message rendering, sanitized artifact cards, source/preview switching, and separate preview windows without sending a model request.

## Logo

`icon.svg` is the logo; `icon.png` (512×512) is the window and dock icon rendered from it. The sidebar has its own copy inline in `index.html`. To change it, edit `tools/make-logo.py` and run `npm run logo`, which redraws both SVGs and renders `icon.png`.

## License

MIT, see [LICENSE](LICENSE).
