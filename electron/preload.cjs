const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronStorage', {
  read: () => ipcRenderer.invoke('storage:read'),
  write: (data) => ipcRenderer.invoke('storage:write', data),
})
