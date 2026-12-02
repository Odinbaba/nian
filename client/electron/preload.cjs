'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nianDesktop', {
  dataKey: () => ipcRenderer.invoke('data-key'),
  deviceName: () => ipcRenderer.invoke('device-name'),
  capabilities: () => ipcRenderer.invoke('capabilities'),
  islandShow: (a) => ipcRenderer.send('island-show', JSON.parse(JSON.stringify(a))),
  onIslandAction: (cb) => ipcRenderer.on('island-action', (_e, a) => cb(a)),
  onCommand: (cb) => ipcRenderer.on('command', (_e, c) => cb(c)),
  notify: (t, b) => ipcRenderer.send('notify', t, b),
  setBadge: (n) => ipcRenderer.send('badge', n),
  getAutostart: () => ipcRenderer.invoke('autostart-get'),
  setAutostart: (v) => ipcRenderer.invoke('autostart-set', v),
  isFocused: () => ipcRenderer.invoke('is-focused'),
  openExternal: (u) => ipcRenderer.send('open-external', u),
  saveFile: (n, d) => ipcRenderer.invoke('save-file', n, d),
  setIslandEnabled: (v) => ipcRenderer.send('set-island', v),
  version: () => ipcRenderer.invoke('version'),
  dockState: (s) => ipcRenderer.send('dock-state', JSON.parse(JSON.stringify(s))),
  getDock: () => ipcRenderer.invoke('dock-get'),
  setDock: (v) => ipcRenderer.invoke('dock-set', !!v),
});
