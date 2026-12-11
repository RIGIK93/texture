const { contextBridge, ipcRenderer } = require('electron');

let listener;
contextBridge.exposeInMainWorld('pi', {
  folder: () => ipcRenderer.invoke('pi:folder'),
  openChat: chatId => ipcRenderer.invoke('pi:openChat', chatId),
  adoptChat: (fromId, toId) => ipcRenderer.invoke('pi:adoptChat', fromId, toId),
  closeChat: chatId => ipcRenderer.invoke('pi:closeChat', chatId),
  prompt: (chatId, message, images) => ipcRenderer.invoke('pi:prompt', chatId, message, images),
  pickFiles: () => ipcRenderer.invoke('pi:pickFiles'),
  abort: chatId => ipcRenderer.invoke('pi:abort', chatId),
  files: () => ipcRenderer.invoke('pi:files'),
  resolvePaths: tokens => ipcRenderer.invoke('pi:resolvePaths', tokens),
  openPath: target => ipcRenderer.invoke('pi:openPath', target),
  openExternal: url => ipcRenderer.invoke('pi:openExternal', url),
  sessions: () => ipcRenderer.invoke('pi:sessions'),
  rpc: (chatId, id, type, params) => ipcRenderer.invoke('pi:rpc', chatId, id, type, params),
  artifact: (source, name) => ipcRenderer.invoke('pi:artifact', source, name),
  openArtifact: (name, title) => ipcRenderer.invoke('pi:openArtifact', name, title),
  packages: () => ipcRenderer.invoke('pi:packages'),
  togglePackageResource: (type, path, enabled) => ipcRenderer.invoke('pi:togglePackageResource', type, path, enabled),
  installPackage: source => ipcRenderer.invoke('pi:installPackage', source),
  removePackage: source => ipcRenderer.invoke('pi:removePackage', source),
  searchPackages: query => ipcRenderer.invoke('pi:searchPackages', query),
  showPackagePath: path => ipcRenderer.invoke('pi:showPackagePath', path),
  usage: () => ipcRenderer.invoke('pi:usage'),
  openSessionFile: path => ipcRenderer.invoke('pi:openSessionFile', path),
  copyText: text => ipcRenderer.invoke('pi:copyText', text),
  readTranscript: path => ipcRenderer.invoke('pi:readTranscript', path),
  serverSettings: () => ipcRenderer.invoke('pi:serverSettings'),
  setServer: (url, key) => ipcRenderer.invoke('pi:setServer', url, key),
  forgetServer: () => ipcRenderer.invoke('pi:forgetServer'),
  openServerWindow: () => ipcRenderer.invoke('pi:openServerWindow'),
  sendToServer: sessionFile => ipcRenderer.invoke('pi:sendToServer', sessionFile),
  reply: (chatId, id, value) => ipcRenderer.invoke('pi:reply', chatId, id, value),
  onEvent: callback => { listener = callback; ipcRenderer.on('pi:event', (_event, record) => callback(record)); },
});
if (process.argv.includes('--smoke-test')) {
  contextBridge.exposeInMainWorld('$$onEventForSmoke', event => listener?.(event));
  contextBridge.exposeInMainWorld('$$smokeDataDir', () => ipcRenderer.invoke('pi:smokeDataDir'));
  contextBridge.exposeInMainWorld('$$smokePackageDir', () => ipcRenderer.invoke('pi:smokePackageDir'));
  contextBridge.exposeInMainWorld('$$smokeCopied', () => ipcRenderer.invoke('pi:smokeCopied'));
  contextBridge.exposeInMainWorld('$$smokeFrameHTML', () => ipcRenderer.invoke('pi:smokeFrame'));
}
