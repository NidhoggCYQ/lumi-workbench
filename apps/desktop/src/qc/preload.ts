import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('lumiQC', {
  receive: (callback: (url: string) => void) =>
    ipcRenderer.once('lumi:qc-source', (_event, url: string) => callback(url)),
  finish: (result: unknown) => ipcRenderer.send('lumi:qc-result', result),
});
