import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { UpdateState } from '@workbench/shared/update/update';

const update = {
  getState: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:get-state'),
  check: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:check'),
  download: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:download'),
  install: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:install'),
  onState: (listener: (state: UpdateState) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, state: UpdateState): void => {
      listener(state);
    };
    ipcRenderer.on('workbench:update:state', handler);
    return () => {
      ipcRenderer.removeListener('workbench:update:state', handler);
    };
  },
};

contextBridge.exposeInMainWorld('workbench', {
  invoke: (method: string, params?: unknown): Promise<unknown> =>
    ipcRenderer.invoke('workbench:invoke', method, params),
  update,
});
