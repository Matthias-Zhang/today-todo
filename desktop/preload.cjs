const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nativeApp', {
  platform: process.platform,
  setServerUrl: (url) => ipcRenderer.invoke('settings:set-server-url', url)
});
