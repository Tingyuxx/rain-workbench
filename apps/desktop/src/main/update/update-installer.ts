import { spawn as nodeSpawn } from 'node:child_process';
import type { App, Shell } from 'electron';

interface InstallerDeps {
  app: Pick<App, 'quit'>;
  shell: Pick<Shell, 'openPath'>;
  logger?: Pick<Console, 'warn'>;
  spawn?: typeof nodeSpawn;
}

interface InstallerOptions {
  /** 退出应用触发的安装不再重复 quit。 */
  quit?: boolean;
}

/**
 * 运行 NSIS 安装包，参数与 electron-updater 内部一致（--updated）。
 * 启动失败时退回系统打开安装包，避免更新彻底不可用。
 */
export function runInstaller(
  filePath: string,
  deps: InstallerDeps,
  options: InstallerOptions = {},
): void {
  const logger = deps.logger ?? console;
  const spawn = deps.spawn ?? nodeSpawn;
  const child = spawn(filePath, ['--updated'], {
    detached: true,
    stdio: 'ignore',
  });

  child.once('spawn', () => {
    if (options.quit !== false) {
      setImmediate(() => deps.app.quit());
    }
  });

  child.once('error', (error) => {
    logger.warn('[update] 启动安装包失败，改为打开安装包：', error);
    void deps.shell.openPath(filePath).catch((openError) => {
      logger.warn('[update] 打开安装包也失败：', openError);
    });
  });

  child.unref();
}
