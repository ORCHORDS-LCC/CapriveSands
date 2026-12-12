const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('capriveSandsDesktop', {
  isElectron: true,
  revealPath: (targetPath) => ipcRenderer.invoke('caprivesands:reveal-path', targetPath),
  quitApp: () => ipcRenderer.invoke('caprivesands:quit'),
  getDesktopInfo: () => ipcRenderer.invoke('caprivesands:get-desktop-info'),
});
