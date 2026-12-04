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
  overlayClick: () => ipcRenderer.send('overlay:click'),
  overlayDragStart: () => ipcRenderer.send('overlay:drag-start'),
  overlayDrag: (dx, dy) => ipcRenderer.send('overlay:drag', dx, dy),
  overlayDragEnd: () => ipcRenderer.send('overlay:drag-end'),

  // Dashboard page
  dash: {
    getState: () => ipcRenderer.invoke('dash:state'),
    onState: (handler) => ipcRenderer.on('dash:state', (_e, s) => handler(s)),
    onLevel: (handler) => ipcRenderer.on('dash:level', (_e, level) => handler(level)),
    onTranscript: (handler) => ipcRenderer.on('dash:transcript', (_e, text) => handler(text)),
    set: (patch) => ipcRenderer.send('dash:set', patch),
    setKey: (code) => ipcRenderer.invoke('dash:set-key', code),
    capture: (on) => ipcRenderer.send('dash:capture', on),
    checkAi: () => ipcRenderer.send('dash:check-ai'),
    toggle: () => ipcRenderer.send('dash:toggle'),
    backgrounds: () => ipcRenderer.invoke('dash:backgrounds'),
    copy: (text) => ipcRenderer.send('dash:copy', text),
    clearHistory: () => ipcRenderer.send('dash:clear-history'),
    openAccessibility: () => ipcRenderer.send('dash:open-accessibility'),
  },
});
