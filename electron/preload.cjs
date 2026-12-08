// Puente seguro entre la interfaz y el sistema de archivos. Ver src/lib/bridge.ts.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mmdNative', {
  saveFiles: (req) => ipcRenderer.invoke('mmd:saveFiles', req),
  openFile: (req) => ipcRenderer.invoke('mmd:openFile', req),
  readPath: (filePath, as) => ipcRenderer.invoke('mmd:readPath', filePath, as),
  workspace: {
    root: () => ipcRenderer.invoke('mmd:ws:root'),
    list: () => ipcRenderer.invoke('mmd:ws:list'),
    read: (relPath) => ipcRenderer.invoke('mmd:ws:read', relPath),
    write: (relPath, text) => ipcRenderer.invoke('mmd:ws:write', relPath, text),
    remove: (relPath) => ipcRenderer.invoke('mmd:ws:remove', relPath),
    onChange: (cb) => {
      const fn = (_e, entries) => cb(entries);
      ipcRenderer.on('mmd:ws:changed', fn);
      return () => ipcRenderer.removeListener('mmd:ws:changed', fn);
    },
  },
});
