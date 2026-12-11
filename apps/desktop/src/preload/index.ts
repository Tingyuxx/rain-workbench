import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type {
  UpdatePreferences,
  UpdateState,
} from '@workbench/shared/update/update';
import type { AiStreamEvent } from '@workbench/shared/ai/chat';

const update = {
  getState: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:get-state'),
  check: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:check'),
  download: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:download'),
  retryDownload: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:retry-download'),
  pause: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:pause'),
  resume: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:resume'),
  cancelDownload: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:cancel-download'),
  install: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:install'),
  installOnQuit: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:install-on-quit'),
  setPreferences: (
    patch: Partial<UpdatePreferences>,
  ): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:set-preferences', patch),
  snooze: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:snooze'),
  skipVersion: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:skip'),
  unskip: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:unskip'),
  openRelease: (options?: { current?: boolean }): Promise<unknown> =>
    ipcRenderer.invoke('workbench:update:open-release', options),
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

const windowControls = {
  minimize: (): void => {
    ipcRenderer.send('workbench:window:minimize');
  },
  toggleMaximize: (): void => {
    ipcRenderer.send('workbench:window:toggle-maximize');
  },
  close: (): void => {
    ipcRenderer.send('workbench:window:close');
  },
  isMaximized: (): Promise<boolean> =>
    ipcRenderer.invoke('workbench:window:is-maximized'),
  onMaximizedChange: (
    listener: (maximized: boolean) => void,
  ): (() => void) => {
    const handler = (
      _event: IpcRendererEvent,
      maximized: boolean,
    ): void => {
      listener(maximized);
    };
    ipcRenderer.on('workbench:window:maximized', handler);
    return () => {
      ipcRenderer.removeListener('workbench:window:maximized', handler);
    };
  },
};

const host = {
  onFailed: (listener: (message: string) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, message: string): void => {
      listener(message);
    };
    ipcRenderer.on('workbench:host:failed', handler);
    return () => {
      ipcRenderer.removeListener('workbench:host:failed', handler);
    };
  },
};

const ai = {
  onEvent: (listener: (event: AiStreamEvent) => void): (() => void) => {
    const handler = (
      _event: IpcRendererEvent,
      event: AiStreamEvent,
    ): void => {
      listener(event);
    };
    ipcRenderer.on('workbench:ai:stream', handler);
    return () => {
      ipcRenderer.removeListener('workbench:ai:stream', handler);
    };
  },
};

contextBridge.exposeInMainWorld('workbench', {
  invoke: (method: string, params?: unknown): Promise<unknown> =>
    ipcRenderer.invoke('workbench:invoke', method, params),
  update,
  window: windowControls,
  host,
  ai,
});
