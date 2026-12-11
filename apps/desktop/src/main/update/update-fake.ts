import { EventEmitter } from 'node:events';
import type {
  DownloadDescriptor,
  UpdateDownloaderHandlers,
  UpdateDownloaderLike,
  UpdaterLike,
} from './update-types';

const E2E_VERSION = '2026.12.11-9';
const E2E_SIZE = 111_000_000;

/** 仅 E2E 使用：模拟下载进度；慢速场景用于验证暂停/继续。 */
export class E2eDownloader implements UpdateDownloaderLike {
  private handlers: UpdateDownloaderHandlers | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private percent = 0;
  private readonly slow =
    process.env.WORKBENCH_UPDATE_E2E_SCENARIO === 'slow';
  private readonly stepMs = this.slow ? 120 : 10;
  private readonly step = this.slow ? 10 : 42;

  start(
    _descriptor: DownloadDescriptor,
    handlers: UpdateDownloaderHandlers,
  ): void {
    this.handlers = handlers;
    this.stop();
    this.timer = setInterval(() => this.tick(), this.stepMs);
    this.tick();
  }

  pause(): void {
    this.stop();
  }

  cancel(): void {
    this.stop();
    this.percent = 0;
    this.handlers = null;
  }

  private tick(): void {
    this.percent = Math.min(100, this.percent + this.step);
    this.handlers?.onProgress({
      percent: this.percent,
      transferred: Math.round((this.percent / 100) * E2E_SIZE),
      total: E2E_SIZE,
      bytesPerSecond: 2_300_000,
    });
    if (this.percent >= 100) {
      this.stop();
      this.handlers?.onDone('C:/e2e/Setup.exe');
    }
  }

  private stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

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
      version: E2E_VERSION,
      tag: 'v2026.12.11.9',
      releaseNotes: '修复若干问题\n\n新增更新体验测试说明',
      releaseDate: '2026-12-11T08:00:00.000Z',
      files: [
        {
          url: 'TingyuWorkbench-Setup-2026.12.11-9.exe',
          sha512: 'e2e-sha512',
          size: E2E_SIZE,
        },
      ],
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
    this.emit('update-downloaded', { version: E2E_VERSION });
    return null;
  }

  quitAndInstall(): void {
    this.emit('e2e-install');
  }
}
