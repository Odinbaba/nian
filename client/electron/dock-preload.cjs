'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// Bridge for the desktop corner companion. It never sees keys or ciphertext — only a display snapshot.
const on = (ch) => (cb) => ipcRenderer.on(ch, (_e, v) => cb(v));
const plain = (v) => JSON.parse(JSON.stringify(v ?? null));

contextBridge.exposeInMainWorld('nianDock', {
  ready: () => ipcRenderer.send('dock-ready'),
  onLayout: on('dock-layout'),
  onState: on('dock-state'),
  onAlert: on('dock-alert'),
  onAbsorb: on('dock-absorb'),
  onRetract: on('dock-retract'),
  onPointer: (cb) => {
    const handler = (_e, point) => cb(point);
    ipcRenderer.on('dock-pointer', handler);
    return () => ipcRenderer.removeListener('dock-pointer', handler);
  },
  action: (a) => ipcRenderer.send('island-action', plain(a)),
  cmd: (c) => ipcRenderer.send('dock-cmd', plain(c)),
  hit: (v) => ipcRenderer.send('dock-hit', !!v),
  drag: (phase, x, y) => ipcRenderer.send('dock-drag', String(phase), Number(x), Number(y)),
  idle: () => ipcRenderer.send('dock-idle'),
  menu: () => ipcRenderer.send('dock-menu'),
});
