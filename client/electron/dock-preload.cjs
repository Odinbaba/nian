'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// Bridge for the desktop corner companion. It never sees keys or ciphertext — only a display snapshot.
const on = (ch) => (cb) => ipcRenderer.on(ch, (_e, v) => cb(v));
const plain = (v) => JSON.parse(JSON.stringify(v ?? null));

contextBridge.exposeInMainWorld('nianDock', {
  ready: () => ipcRenderer.send('dock-ready'),
  onLayout: on('dock-layout'),
  onState: on('dock-state'),
  onCards: on('dock-cards'),
  onAbsorb: on('dock-absorb'),
  onRetract: on('dock-retract'),
  onHover: on('dock-hover'),
  action: (key, action, text) => ipcRenderer.invoke('dock-action', key, action, text),
  cmd: (c) => ipcRenderer.send('dock-cmd', plain(c)),
  regions: (rects) => ipcRenderer.send('dock-regions', plain(rects)),
  gesture: (phase) => ipcRenderer.send('dock-gesture', phase),
  menu: () => ipcRenderer.send('dock-menu'),
});
