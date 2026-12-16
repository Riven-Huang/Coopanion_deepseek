const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('selectionTranslation', {
  onView: (callback) => { ipcRenderer.on('selection-translation:view', (_event, state) => callback(state)); },
  onCopied: (callback) => { ipcRenderer.on('selection-translation:copied', (_event, label) => callback(label)); },
  onPinChanged: (callback) => { ipcRenderer.on('selection-translation:pin-changed', (_event, pinned) => callback(pinned)); },
  copy: () => ipcRenderer.send('selection-translation:copy'),
  togglePin: () => ipcRenderer.send('selection-translation:toggle-pin'),
});
