const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopHUD', {
  isDesktop: true,
  moveBy: (dx, dy) => ipcRenderer.send('hud:move-by', { dx, dy }),
  nudgeY: (dy) => ipcRenderer.send('hud:nudge-y', dy),
  centerTop: (y = 0) => ipcRenderer.send('hud:center-top', y),
  setContentProtection: (enabled) => ipcRenderer.invoke('hud:set-protection', enabled),
  setIgnoreMouse: (ignore) => ipcRenderer.send('hud:set-ignore-mouse', ignore),
  hide: () => ipcRenderer.send('hud:hide'),
  close: () => ipcRenderer.send('hud:close'),
  openControlCenter: () => ipcRenderer.send('hud:open-options'),
});
