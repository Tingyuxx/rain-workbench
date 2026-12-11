import { EventEmitter } from 'node:events';
import type { UpdaterLike } from './update-types';

/** 仅 E2E 使用：模拟一次可下载的更新，不接触真实网络或安装器。 */
export class E2eUpdater extends EventEmitter implements UpdaterLike {
  autoDownload = false;
  autoInstallOnAppQuit = false;
  channel: string | null = 'latest';

  async checkForUpdates(): Promise<unknown> {
    this.emit('checking-for-update');
    if (process.env.WORKBENCH_UPDATE_E2E_SCENARIO === 'error') {
      const error = new Error('simulated network failure');
      this.emit('error', error);
      throw error;
    }
    this.emit('update-available', {
      version: '2026.12.11-9',
      releaseNotes: '修复若干问题\n\n新增更新体验测试说明',
      releaseDate: '2026-12-11T08:00:00.000Z',
      files: [{ size: 111_000_000 }],
    });
    return null;
  }

  async downloadUpdate(): Promise<unknown> {
    this.emit('download-progress', {
      percent: 42.4,
      transferred: 46_600_000,
      total: 111_000_000,
      bytesPerSecond: 2_300_000,
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    this.emit('download-progress', {
      percent: 100,
      transferred: 111_000_000,
      total: 111_000_000,
      bytesPerSecond: 2_300_000,
    });
    this.emit('update-downloaded', { version: '2026.12.11-9' });
    return null;
  }

  quitAndInstall(): void {
    this.emit('e2e-install');
  }
}
