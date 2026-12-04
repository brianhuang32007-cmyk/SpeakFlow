// Bridge between the sandboxed pages (worker, overlay) and the main process.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('speakflow', {
  // Worker page
  getSettings: () => ipcRenderer.invoke('settings:get'),
  onCommand: (handler) => ipcRenderer.on('worker:command', (_e, cmd) => handler(cmd)),
  sendStatus: (status) => ipcRenderer.send('worker:status', status),
  sendLevel: (level) => ipcRenderer.send('worker:level', level),
  sendResult: (result) => ipcRenderer.send('worker:result', result),

  // Overlay page
  onOverlay: (handler) => ipcRenderer.on('overlay:update', (_e, state) => handler(state)),
});
