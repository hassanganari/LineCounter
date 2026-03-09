'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // Window controls
  minimizeWindow: () => ipcRenderer.send('window-minimize'),
  maximizeWindow: () => ipcRenderer.send('window-maximize'),
  closeWindow:    () => ipcRenderer.send('window-close'),

  // File system
  openDialog:  ()       => ipcRenderer.invoke('open-dialog'),
  scanPaths:   (paths)  => ipcRenderer.invoke('scan-paths', paths),
  countLines:  (paths)  => ipcRenderer.invoke('count-lines', paths),

  // Progress listener
  onCountProgress: (callback) => {
    ipcRenderer.on('count-progress', (_event, data) => callback(data));
  },
  removeCountProgressListener: () => {
    ipcRenderer.removeAllListeners('count-progress');
  },
});
