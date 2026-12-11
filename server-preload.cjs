// The server window (the server's own page in the desktop app): lets its chats come back to the laptop.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('textureDesktop', {
  bringBack: (folder, sessionFile) => ipcRenderer.invoke('texture:bringBack', { folder, sessionFile }),
  onProgress: callback => ipcRenderer.on('texture:progress', (_event, text) => callback(text)),
});
