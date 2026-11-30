import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('lumiQC', {
  receive: (callback: (source: { url: string; second?: number }) => void) =>
    ipcRenderer.once('lumi:qc-source', (_event, source: { url: string; second?: number }) => callback(source)),
  finish: (result: unknown) => ipcRenderer.send('lumi:qc-result', result),
});
