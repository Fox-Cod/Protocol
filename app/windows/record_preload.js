// Мост окна «Запись задержания» (bodycam/record_show.js): только своё видео и отметки сцены
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('recAPI', {
  data: () => ipcRenderer.invoke('record-data'),
  other: (k) => ipcRenderer.invoke('record-other', typeof k === 'number' ? k : null),
  edit: (p) => ipcRenderer.send('record-edit', p || {}),
  player: () => ipcRenderer.send('record-player'),
  onData: (cb) => ipcRenderer.on('record-data', (e, d) => cb(d || null))
});
