import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import {
  UpdateService,
  type UpdaterLike,
} from '../../apps/desktop/src/main/update/update-service';
import {
  formatDisplayVersion,
  type UpdateState,
} from '@workbench/shared/update/update';

class FakeUpdater extends EventEmitter implements UpdaterLike {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  channel: string | null = null;
  checkCalls = 0;
  downloadCalls = 0;
  installCalls: Array<{ isSilent?: boolean; isForceRunAfter?: boolean }> = [];
  checkImpl: () => void = () => {};
  downloadImpl: () => void = () => {};
  checkError: Error | null = null;
  checkGate: Promise<void> | null = null;

  async checkForUpdates(): Promise<unknown> {
    this.checkCalls += 1;
    if (this.checkGate) await this.checkGate;
    if (this.checkError) throw this.checkError;
    this.checkImpl();
    return null;
  }

  async downloadUpdate(): Promise<unknown> {
    this.downloadCalls += 1;
    this.downloadImpl();
    return null;
  }

  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void {
    this.installCalls.push({ isSilent, isForceRunAfter });
  }
}

function createService(
  updater: FakeUpdater,
  options: { isPackaged?: boolean; currentVersion?: string } = {},
): UpdateService {
  return new UpdateService({
    updater,
    currentVersion: options.currentVersion ?? '2026.12.6-1',
    isPackaged: options.isPackaged ?? true,
  });
}

describe('update service', () => {
  it('formats semver versions back to display tags', () => {
    expect(formatDisplayVersion('2026.12.6-1')).toBe('v2026.12.06.1');
    expect(formatDisplayVersion('2026.1.2-12')).toBe('v2026.01.02.12');
    expect(formatDisplayVersion('v1.2.3')).toBe('v1.2.3');
  });

  it('starts idle, formats the current version and disables auto download', () => {
    const updater = new FakeUpdater();
    const service = createService(updater);

    expect(updater.autoDownload).toBe(false);
    expect(updater.autoInstallOnAppQuit).toBe(false);
    expect(updater.channel).toBe('latest');
    expect(service.getState()).toMatchObject({
      phase: 'idle',
      currentVersion: 'v2026.12.06.1',
    });
  });

  it('does not check for updates outside a packaged app', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater, { isPackaged: false });

    const state = await service.check();

    expect(updater.checkCalls).toBe(0);
    expect(state.phase).toBe('disabled');
    expect(state.message).toBe('开发环境不检查更新');
  });

  it('moves from checking to available and then downloaded', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater);
    const seen: UpdateState[] = [];
    service.subscribe((state) => seen.push(state));

    updater.checkImpl = () => {
      updater.emit('checking-for-update');
      updater.emit('update-available', { version: '2026.12.6-2' });
    };

    const available = await service.check();
    expect(updater.checkCalls).toBe(1);
    expect(available).toMatchObject({
      phase: 'available',
      availableVersion: 'v2026.12.06.2',
    });

    updater.downloadImpl = () => {
      updater.emit('download-progress', {
        percent: 42.4,
        transferred: 42,
        total: 100,
        bytesPerSecond: 10,
      });
      updater.emit('update-downloaded', { version: '2026.12.6-2' });
    };

    const downloaded = await service.download();
    expect(updater.downloadCalls).toBe(1);
    expect(downloaded.phase).toBe('downloaded');
    expect(downloaded.progress?.percent).toBe(42);
    expect(seen.map((state) => state.phase)).toContain('downloading');

    service.install();
    expect(updater.installCalls).toEqual([
      { isSilent: false, isForceRunAfter: true },
    ]);

    const afterInstall = await service.check();
    expect(updater.checkCalls).toBe(1);
    expect(afterInstall.phase).toBe('downloaded');
  });

  it('reports not-available when the app is up to date', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater);
    updater.checkImpl = () => {
      updater.emit('update-not-available', { version: '2026.12.6-1' });
    };

    const state = await service.check();

    expect(state.phase).toBe('not-available');
  });

  it('surfaces updater errors and does not download before an update is available', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater);

    await service.download();
    expect(updater.downloadCalls).toBe(0);

    updater.checkImpl = () => {
      updater.emit('error', new Error('网络不可用'));
    };

    const state = await service.check();
    expect(state.phase).toBe('error');
    expect(state.message).toContain('网络不可用');
  });

  it('explains common release feed errors in Chinese', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater);
    updater.checkImpl = () => {
      updater.emit('error', new Error('No published versions on GitHub'));
    };

    const state = await service.check();

    expect(state.message).toContain('还没有可用的发布版本');
  });

  it('coalesces concurrent checks and catches rejected checks', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater);
    updater.checkImpl = () => {
      updater.emit('update-not-available', { version: '2026.12.6-1' });
    };

    let releaseCheck = (): void => {};
    updater.checkGate = new Promise((resolve) => {
      releaseCheck = resolve;
    });

    const first = service.check();
    const second = service.check();
    expect(updater.checkCalls).toBe(1);

    releaseCheck();
    await Promise.all([first, second]);

    updater.checkGate = null;
    updater.checkError = new Error('boom');
    const failed = await service.check();
    expect(failed.phase).toBe('error');
    expect(failed.message).toContain('boom');
  });

  it('does not install before an update has been downloaded', () => {
    const updater = new FakeUpdater();
    const service = createService(updater);

    service.install();

    expect(updater.installCalls).toEqual([]);
  });
});
