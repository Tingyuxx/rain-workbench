import {
  ipcMain,
  shell,
  type BrowserWindow,
  type IpcMainInvokeEvent,
} from 'electron';
import type { UpdatePreferences } from '@workbench/shared/update/update';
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
    action: (params?: unknown) => unknown,
  ): void => {
    ipcMain.handle(channel, (event, params) => {
      if (!isTrusted(event)) {
        throw new Error('unauthorized sender');
      }
      return action(params);
    });
  };

  handle('workbench:update:get-state', () => service.getState());
  handle('workbench:update:check', () => service.check());
  handle('workbench:update:download', () => service.download());
  handle('workbench:update:retry-download', () => service.retryDownload());
  handle('workbench:update:pause', () => service.pause());
  handle('workbench:update:resume', () => service.resume());
  handle('workbench:update:cancel-download', () => service.cancelDownload());
  handle('workbench:update:install', () => service.install());
  handle('workbench:update:install-on-quit', () => service.installOnQuit());
  handle('workbench:update:set-preferences', (params) =>
    service.setPreferences((params ?? {}) as Partial<UpdatePreferences>),
  );
  handle('workbench:update:snooze', () => service.snooze());
  handle('workbench:update:skip', () => service.skipVersion());
  handle('workbench:update:unskip', () => service.unskip());
  handle('workbench:update:open-release', async (params) => {
    const state = service.getState();
    const current = (params as { current?: boolean } | undefined)?.current;
    const url = current
      ? state.currentReleaseUrl
      : (state.releaseUrl ?? state.currentReleaseUrl);
    if (!url) throw new Error('没有可打开的更新说明');
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'github.com') {
      throw new Error('更新说明地址不合法');
    }
    await shell.openExternal(parsed.toString());
    return { ok: true };
  });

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
