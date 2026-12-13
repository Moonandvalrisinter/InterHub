const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('onehub', {
  listApps: () => ipcRenderer.invoke('apps:list'),
  launch: id => ipcRenderer.invoke('apps:launch', id),
  stop: id => ipcRenderer.invoke('apps:stop', id),
  locate: id => ipcRenderer.invoke('apps:locate', id),
  uninstall: id => ipcRenderer.invoke('apps:uninstall', id),
  install: id => ipcRenderer.invoke('apps:install', id),
  openRepository: id => ipcRenderer.invoke('repository:open', id),
  openLocation: id => ipcRenderer.invoke('apps:open-location', id),
  windowAction: action => ipcRenderer.send('window:action', action),
  onAppsChanged: callback => {
    const listener = (_, apps) => callback(apps);
    ipcRenderer.on('apps:changed', listener);
    return () => ipcRenderer.removeListener('apps:changed', listener);
  },
  onError: callback => {
    const listener = (_, error) => callback(error);
    ipcRenderer.on('apps:error', listener);
    return () => ipcRenderer.removeListener('apps:error', listener);
  },
});
