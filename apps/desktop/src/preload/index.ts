import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('workbench', {
  invoke: (method: string, params?: unknown): Promise<unknown> =>
    ipcRenderer.invoke('workbench:invoke', method, params),
});
