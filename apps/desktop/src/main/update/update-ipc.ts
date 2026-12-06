import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import type { UpdateService } from './update-service';

interface RegisterUpdateIpcOptions {
  service: UpdateService;
  getWindow: () => BrowserWindow | null;
}

export function registerUpdateIpc({
  service,
  getWindow,
}: RegisterUpdateIpcOptions): void {
  const isTrusted = (event: IpcMainInvokeEvent): boolean => {
    const window = getWindow();
    return (
      window !== null &&
      !window.isDestroyed() &&
      event.senderFrame === window.webContents.mainFrame
    );
  };

  const handle = (
    channel: string,
    action: () => unknown,
  ): void => {
    ipcMain.handle(channel, (event) => {
      if (!isTrusted(event)) {
        throw new Error('unauthorized sender');
      }
      return action();
    });
  };

  handle('workbench:update:get-state', () => service.getState());
  handle('workbench:update:check', () => service.check());
  handle('workbench:update:download', () => service.download());
  handle('workbench:update:install', () => service.install());

  service.subscribe((state) => {
    const window = getWindow();
    if (!window || window.isDestroyed()) return;

    try {
      window.webContents.send('workbench:update:state', state);
    } catch (error) {
      console.error('[update] 推送状态失败：', error);
    }
  });
}
