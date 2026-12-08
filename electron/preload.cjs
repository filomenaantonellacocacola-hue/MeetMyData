// Puente seguro entre la interfaz y el sistema de archivos. Ver src/lib/bridge.ts.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mmdNative', {
  saveFiles: (req) => ipcRenderer.invoke('mmd:saveFiles', req),
  openFile: (req) => ipcRenderer.invoke('mmd:openFile', req),
});
