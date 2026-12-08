const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('capriveSandsDesktop', {
  isElectron: true,
  revealPath: (targetPath) => ipcRenderer.invoke('caprivesands:reveal-path', targetPath),
  getDesktopInfo: () => ipcRenderer.invoke('caprivesands:get-desktop-info'),
});
