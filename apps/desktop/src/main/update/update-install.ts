import type { UpdateState } from '@workbench/shared/update/update';

export interface InstallContext {
  packaged: boolean;
  state: UpdateState;
  installing: boolean;
  downloadedFilePath: string | null;
  installer?: (filePath: string) => void;
  installOnQuit?: (filePath: string) => (() => void) | void;
  beforeInstall?: () => void;
  fallbackInstall: () => void;
  fallbackInstallOnQuit: () => void;
  getState: () => UpdateState;
  patch: (partial: Partial<UpdateState>) => void;
  fail: (error: unknown) => void;
  setInstalling: (value: boolean) => void;
}

export function installDownloaded(context: InstallContext): UpdateState {
  if (
    !context.packaged ||
    context.state.phase !== 'downloaded' ||
    context.installing
  ) {
    return context.getState();
  }

  context.setInstalling(true);
  context.beforeInstall?.();
  context.patch({ phase: 'installing', message: '正在重启安装…' });
  try {
    if (context.downloadedFilePath && context.installer) {
      context.installer(context.downloadedFilePath);
    } else {
      context.fallbackInstall();
    }
  } catch (error) {
    context.setInstalling(false);
    context.fail(error);
  }
  return context.getState();
}

export function installOnQuit(context: InstallContext): UpdateState {
  if (!context.packaged || context.state.phase !== 'downloaded') {
    return context.getState();
  }
  if (context.downloadedFilePath && context.installOnQuit) {
    context.installOnQuit(context.downloadedFilePath);
  } else {
    context.fallbackInstallOnQuit();
  }
  context.patch({ message: '将在退出应用时安装更新' });
  return context.getState();
}
