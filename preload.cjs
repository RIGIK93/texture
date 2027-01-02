const { contextBridge, ipcRenderer, webUtils } = require('electron');

let listener;
// The sandboxed preload has no Buffer: base64 through a data: URL instead.
const base64 = file => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});
contextBridge.exposeInMainWorld('pi', {
  folder: () => ipcRenderer.invoke('pi:folder'),
  openChat: chatId => ipcRenderer.invoke('pi:openChat', chatId),
  adoptChat: (fromId, toId) => ipcRenderer.invoke('pi:adoptChat', fromId, toId),
  closeChat: chatId => ipcRenderer.invoke('pi:closeChat', chatId),
  prompt: (chatId, message, images, zone, branch) => ipcRenderer.invoke('pi:prompt', chatId, message, images, zone, branch),
  queue: (chatId, action, id) => ipcRenderer.invoke('pi:queue', chatId, action, id),
  stopMonitor: (chatId, id) => ipcRenderer.invoke('pi:stopMonitor', chatId, id),
  // The chat's branches (branches.cjs, branches.js).
  branches: chatId => ipcRenderer.invoke('pi:branches', chatId),
  branchMessages: (chatId, tip, from) => ipcRenderer.invoke('pi:branchMessages', chatId, tip, from),
  nameBranch: (chatId, id, name) => ipcRenderer.invoke('pi:nameBranch', chatId, id, name),
  goToBranch: (chatId, id) => ipcRenderer.invoke('pi:goToBranch', chatId, id),
  pickFiles: () => ipcRenderer.invoke('pi:pickFiles'),
  abort: chatId => ipcRenderer.invoke('pi:abort', chatId),
  files: () => ipcRenderer.invoke('pi:files'),
  listDir: dir => ipcRenderer.invoke('pi:listDir', dir),
  plugins: opts => ipcRenderer.invoke('pi:plugins', opts),
  installPlugin: sourcePath => ipcRenderer.invoke('pi:installPlugin', sourcePath),
  removePlugin: id => ipcRenderer.invoke('pi:removePlugin', id),
  pickPluginFolder: () => ipcRenderer.invoke('pi:pickPluginFolder'),
  resolvePaths: tokens => ipcRenderer.invoke('pi:resolvePaths', tokens),
  // Files Pi made (files.cjs, file-cards.js).
  fileInfo: targets => ipcRenderer.invoke('pi:fileInfo', targets),
  fileData: target => ipcRenderer.invoke('pi:fileData', target),
  filePreview: (target, source, page) => ipcRenderer.invoke('pi:filePreview', target, source, page),
  deviceFilePreview: (id, target, source, page) => ipcRenderer.invoke('pi:deviceFilePreview', id, target, source, page),
  showFile: target => ipcRenderer.invoke('pi:showFile', target),
  saveDeviceFile: (id, target) => ipcRenderer.invoke('pi:saveDeviceFile', id, target),
  openPath: target => ipcRenderer.invoke('pi:openPath', target),
  openExternal: url => ipcRenderer.invoke('pi:openExternal', url),
  // The browser beside the chat (browser.cjs in main).
  browserOpen: address => ipcRenderer.invoke('pi:browserOpen', address),
  browserGo: where => ipcRenderer.invoke('pi:browserGo', where),
  browserPlace: rect => ipcRenderer.invoke('pi:browserPlace', rect),
  browserClose: () => ipcRenderer.invoke('pi:browserClose'),
  sessions: () => ipcRenderer.invoke('pi:sessions'),
  searchSessions: query => ipcRenderer.invoke('pi:searchSessions', query),
  rpc: (chatId, id, type, params) => ipcRenderer.invoke('pi:rpc', chatId, id, type, params),
  artifact: (source, name) => ipcRenderer.invoke('pi:artifact', source, name),
  openArtifact: (name, title) => ipcRenderer.invoke('pi:openArtifact', name, title),
  packages: () => ipcRenderer.invoke('pi:packages'),
  togglePackageResource: (type, path, enabled) => ipcRenderer.invoke('pi:togglePackageResource', type, path, enabled),
  togglePackageResources: changes => ipcRenderer.invoke('pi:togglePackageResources', changes),
  packageReadme: target => ipcRenderer.invoke('pi:packageReadme', target),
  loginProviders: () => ipcRenderer.invoke('pi:loginProviders'),
  login: (id, type, attempt) => ipcRenderer.invoke('pi:login', id, type, attempt),
  loginAnswer: (id, value) => ipcRenderer.invoke('pi:loginAnswer', id, value),
  loginCancel: () => ipcRenderer.invoke('pi:loginCancel'),
  logout: id => ipcRenderer.invoke('pi:logout', id),
  connectors: () => ipcRenderer.invoke('pi:connectors'),
  connectorStates: () => ipcRenderer.invoke('pi:connectorStates'),
  connectorCatalog: (query, cursor) => ipcRenderer.invoke('pi:connectorCatalog', query, cursor),
  connectorReadme: from => ipcRenderer.invoke('pi:connectorReadme', from),
  connectorConfig: name => ipcRenderer.invoke('pi:connectorConfig', name),
  editConnector: fields => ipcRenderer.invoke('pi:editConnector', fields),
  connectorKey: fields => ipcRenderer.invoke('pi:connectorKey', fields),
  addConnector: fields => ipcRenderer.invoke('pi:addConnector', fields),
  toggleConnectors: changes => ipcRenderer.invoke('pi:toggleConnectors', changes),
  removeConnector: name => ipcRenderer.invoke('pi:removeConnector', name),
  connectorLogin: (name, attempt) => ipcRenderer.invoke('pi:connectorLogin', name, attempt),
  connectorLogout: name => ipcRenderer.invoke('pi:connectorLogout', name),
  installPackage: source => ipcRenderer.invoke('pi:installPackage', source),
  removePackage: source => ipcRenderer.invoke('pi:removePackage', source),
  packageUpdates: packages => ipcRenderer.invoke('pi:packageUpdates', packages),
  updatePackage: source => ipcRenderer.invoke('pi:updatePackage', source),
  updatePackages: () => ipcRenderer.invoke('pi:updatePackages'),
  searchPackages: query => ipcRenderer.invoke('pi:searchPackages', query),
  catalogPage: (query, offset, limit) => ipcRenderer.invoke('pi:catalogPage', query, offset, limit),
  showPackagePath: path => ipcRenderer.invoke('pi:showPackagePath', path),
  usage: () => ipcRenderer.invoke('pi:usage'),
  tasks: () => ipcRenderer.invoke('pi:tasks'),
  saveTask: fields => ipcRenderer.invoke('pi:saveTask', fields),
  switchTask: (id, on) => ipcRenderer.invoke('pi:switchTask', id, on),
  runTask: id => ipcRenderer.invoke('pi:runTask', id),
  deleteTask: id => ipcRenderer.invoke('pi:deleteTask', id),
  tasksSeen: path => ipcRenderer.invoke('pi:tasksSeen', path),
  taskFolders: () => ipcRenderer.invoke('pi:taskFolders'),
  taskModels: () => ipcRenderer.invoke('pi:taskModels'),
  running: () => ipcRenderer.invoke('pi:running'),
  attachChat: chatId => ipcRenderer.invoke('pi:attachChat', chatId),
  piStatus: () => ipcRenderer.invoke('pi:piStatus'),
  installPi: () => ipcRenderer.invoke('pi:installPi'),
  appMenu: (x, y) => ipcRenderer.invoke('pi:appMenu', x, y),
  setTheme: (bg, id) => ipcRenderer.invoke('pi:setTheme', bg, id),
  setShortcuts: keys => ipcRenderer.invoke('pi:setShortcuts', keys),
  windowControl: action => ipcRenderer.invoke('pi:windowControl', action),
  replyLimit: () => ipcRenderer.invoke('pi:replyLimit'),
  setReplyLimit: tokens => ipcRenderer.invoke('pi:setReplyLimit', tokens),
  chatSettings: () => ipcRenderer.invoke('pi:chatSettings'),
  setChatSettings: changes => ipcRenderer.invoke('pi:setChatSettings', changes),
  saveDefaults: defaults => ipcRenderer.invoke('pi:saveDefaults', defaults),
  openSessionFile: path => ipcRenderer.invoke('pi:openSessionFile', path),
  openSessionFolder: path => ipcRenderer.invoke('pi:openSessionFolder', path),
  openListedFolder: cwd => ipcRenderer.invoke('pi:openListedFolder', cwd),
  openLinkedFolder: cwd => ipcRenderer.invoke('pi:openLinkedFolder', cwd),
  copyText: text => ipcRenderer.invoke('pi:copyText', text),
  focusWindow: () => ipcRenderer.invoke('pi:focusWindow'),
  readTranscript: path => ipcRenderer.invoke('pi:readTranscript', path),
  // Pasted files: the ones copied in a file manager have a path and are attached like picked files; others (a
  // screenshot) are attached if they are images.
  pasteFiles: async files => {
    const paths = [], images = [];
    for (const file of files) {
      const path = webUtils.getPathForFile(file);
      if (path) paths.push(path);
      else if (/^image\/(?:png|jpeg|gif|webp)$/.test(file.type) && file.size <= 10 * 1024 * 1024)
        images.push({ kind: 'image', name: file.name || 'Pasted image.' + file.type.split('/')[1], mimeType: file.type, data: await base64(file) });
    }
    return [...(paths.length ? await ipcRenderer.invoke('pi:attachPaths', paths) : []), ...images];
  },
  hasPaths: files => [...files].some(file => !!webUtils.getPathForFile(file)),
  // Devices: this computer and your Texture servers (see devices.cjs in main).
  devices: () => ipcRenderer.invoke('pi:devices'),
  putDevice: (id, fields) => ipcRenderer.invoke('pi:putDevice', id, fields),
  removeDevice: id => ipcRenderer.invoke('pi:removeDevice', id),
  deviceCall: (id, method, args) => ipcRenderer.invoke('pi:deviceCall', id, method, args),
  deviceSessions: () => ipcRenderer.invoke('pi:deviceSessions'),
  deviceFolder: id => ipcRenderer.invoke('pi:deviceFolder', id),
  deviceUpload: (id, path) => ipcRenderer.invoke('pi:deviceUpload', id, path),
  moveChat: move => ipcRenderer.invoke('pi:moveChat', move),
  projectOwner: () => ipcRenderer.invoke('pi:projectOwner'),
  takeOverProject: () => ipcRenderer.invoke('pi:takeOverProject'),
  copyPiSetup: (id, options) => ipcRenderer.invoke('pi:copyPiSetup', id, options),
  pullPiSetup: (id, options) => ipcRenderer.invoke('pi:pullPiSetup', id, options),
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
