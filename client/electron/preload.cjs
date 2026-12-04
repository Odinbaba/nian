'use strict';
const { contextBridge, ipcRenderer } = require('electron');

let actionListener;

contextBridge.exposeInMainWorld('nianDesktop', {
  dataKey: (hasProfile) => ipcRenderer.invoke('data-key', hasProfile),
  deviceName: () => ipcRenderer.invoke('device-name'),
  capabilities: () => ipcRenderer.invoke('capabilities'),
  islandShow: (a) => ipcRenderer.invoke('island-show', JSON.parse(JSON.stringify(a))),
  onIslandAction: (cb) => {
    if (actionListener) ipcRenderer.removeListener('island-action', actionListener);
    const listener = (_e, a, id) => {
      Promise.resolve().then(() => cb(a)).then(
        ok => ipcRenderer.send('island-result', id, ok === true),
        () => ipcRenderer.send('island-result', id, false),
      );
    };
    actionListener = listener;
    ipcRenderer.on('island-action', listener);
    return () => {
      if (actionListener === listener) {
        ipcRenderer.removeListener('island-action', listener);
        actionListener = undefined;
      }
    };
  },
  onCommand: (cb) => {
    const listener = (_e, c) => cb(c);
    ipcRenderer.on('command', listener);
    return () => ipcRenderer.removeListener('command', listener);
  },
  notify: (t, b) => ipcRenderer.send('notify', t, b),
  setBadge: (n) => ipcRenderer.send('badge', n),
  getAutostart: () => ipcRenderer.invoke('autostart-get'),
  setAutostart: (v) => ipcRenderer.invoke('autostart-set', v),
  openExternal: (u) => ipcRenderer.send('open-external', u),
  releaseSite: () => ipcRenderer.invoke('release-site'),
  releaseDownload: (version) => ipcRenderer.invoke('release-download', version),
  releaseInstall: (version) => ipcRenderer.invoke('release-install', version),
  onReleaseProgress: (cb) => {
    const listener = (_e, percent) => cb(percent);
    ipcRenderer.on('release-progress', listener);
    return () => ipcRenderer.removeListener('release-progress', listener);
  },
  saveFile: (n, d) => ipcRenderer.invoke('save-file', n, d),
  setIslandEnabled: (v) => ipcRenderer.send('set-island', v),
  version: () => ipcRenderer.invoke('version'),
  dockState: (s) => ipcRenderer.send('dock-state', JSON.parse(JSON.stringify(s))),
  getDock: () => ipcRenderer.invoke('dock-get'),
  setDock: (v) => ipcRenderer.invoke('dock-set', !!v),
  ai: {
    get: () => ipcRenderer.invoke('ai-get'),
    set: (s, key) => ipcRenderer.invoke('ai-set', s == null ? null : JSON.parse(JSON.stringify(s)), key),
    send: (req) => ipcRenderer.invoke('ai-send', JSON.parse(JSON.stringify(req))),
    page: (url) => ipcRenderer.invoke('ai-page', String(url)),
  },
});
