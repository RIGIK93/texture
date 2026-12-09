// Renders icon.svg to icon.png (512×512, transparent) with Electron: electron tools/render-icon.cjs
const { app, BrowserWindow } = require('electron');
const { readFileSync, writeFileSync } = require('fs');
const { join } = require('path');
const root = join(__dirname, '..');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 512, height: 512, show: false, transparent: true, frame: false, useContentSize: true, webPreferences: { offscreen: true } });
  const svg = readFileSync(join(root, 'icon.svg')).toString('base64');
  await win.loadURL('data:text/html,' + encodeURIComponent(`<style>html,body{margin:0;background:transparent}img{width:512px;height:512px;display:block}</style><img src="data:image/svg+xml;base64,${svg}">`));
  await new Promise(resolve => setTimeout(resolve, 300));
  writeFileSync(join(root, 'icon.png'), (await win.webContents.capturePage({ x: 0, y: 0, width: 512, height: 512 })).resize({ width: 512, height: 512 }).toPNG());
  app.quit();
});
