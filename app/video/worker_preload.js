// Мост скрытого окна сжатия (video_main.js): только запросы к главному процессу.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('vw', {
  job: () => ipcRenderer.invoke('vw-job'), read: (a) => ipcRenderer.invoke('vw-read', a),
  video: (a) => ipcRenderer.invoke('vw-video', a), audio: (a) => ipcRenderer.invoke('vw-audio', a), done: (a) => ipcRenderer.invoke('vw-done', a)
});
