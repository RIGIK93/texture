# Texture

A desktop app for [Pi](https://github.com/earendil-works/pi). Chat, fork, render HTML, install Pi packages, that kind of thing.

![Texture](docs/screenshot.png)

## Run

Set up Pi first (`pi`, then `/login`). On Debian/Ubuntu, grab the `.deb` from [Releases](https://github.com/RIGIK93/texture/releases). Otherwise:

```sh
nix develop   # or just have Node on PATH
npm ci
npm start
```

`npm test` runs the smoke test. `npm run logo` redraws the pie.

Pi runs with your permissions, so only open projects you trust.

## License

MIT
