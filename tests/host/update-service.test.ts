import { describe, expect, it } from 'vitest';
import { UPDATE_RELEASE_BASE_URL } from '../../apps/desktop/src/main/update/update-types';
import {
  formatDisplayVersion,
  type UpdatePreferences,
  type UpdateState,
} from '@workbench/shared/update/update';
import { FakeUpdater, createService } from './update-test-helpers';

describe('update service', () => {
  it('formats semver versions back to display tags', () => {
    expect(formatDisplayVersion('2026.12.6-1')).toBe('v2026.12.06.1');
    expect(formatDisplayVersion('2026.1.2-12')).toBe('v2026.01.02.12');
    expect(formatDisplayVersion('v1.2.3')).toBe('v1.2.3');
  });

  it('points release links at the real repository', () => {
    expect(UPDATE_RELEASE_BASE_URL).toBe(
      'https://github.com/Tingyuxx/rain-workbench/releases/tag',
    );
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
    expect(afterInstall.phase).toBe('installing');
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

  it('captures release metadata and updates preferences', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater);
    updater.checkImpl = () => {
      updater.emit('update-available', {
        version: '2026.12.6-2',
        releaseNotes: '<b>修复</b>若干问题\n\n新增更新说明',
        releaseDate: '2026-12-11T00:00:00.000Z',
        files: [{ size: 100 }, { size: 200 }],
      });
    };

    const state = await service.check();

    expect(state).toMatchObject({
      phase: 'available',
      releaseDate: '2026-12-11T00:00:00.000Z',
      updateSize: 200,
      releaseUrl: 'https://github.com/example/releases/tag/v2026.12.06.2',
    });
    expect(state.releaseNotes).toEqual(['修复若干问题', '新增更新说明']);
    expect(state.preferences.lastCheckedAt).toBeTruthy();
  });

  it('skips a version, snoozes it and lets a manual check bypass snooze', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater);
    updater.checkImpl = () => {
      updater.emit('update-available', { version: '2026.12.6-2' });
    };

    await service.check();
    const skipped = await service.skipVersion();
    expect(skipped).toMatchObject({ phase: 'skipped' });
    expect(skipped.preferences.skippedVersion).toBe('v2026.12.06.2');

    const again = await service.check();
    expect(again.phase).toBe('skipped');

    updater.checkImpl = () => {
      updater.emit('update-available', { version: '2026.12.6-3' });
    };
    const newer = await service.check();
    expect(newer).toMatchObject({
      phase: 'available',
      availableVersion: 'v2026.12.06.3',
    });

    const snoozed = await service.snooze();
    expect(snoozed).toMatchObject({ phase: 'snoozed' });
    expect(snoozed.preferences.snoozeVersion).toBe('v2026.12.06.3');

    const background = await service.check({ background: true });
    expect(background.phase).toBe('snoozed');

    const manual = await service.check();
    expect(manual.phase).toBe('available');
  });

  it('keeps automatic check failures quiet until a manual retry', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater);
    updater.checkError = new Error('offline');

    const automatic = await service.check({ background: true });
    expect(automatic).toMatchObject({ phase: 'idle' });
    expect(automatic.message).toContain('自动检查失败');

    const manual = await service.check();
    expect(manual.phase).toBe('error');
  });

  it('does not surface a background error emitted before rejection', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater);
    updater.checkError = new Error('offline');
    updater.emitErrorBeforeThrow = true;

    const automatic = await service.check({ background: true });
    expect(automatic).toMatchObject({ phase: 'idle' });
    expect(automatic.message).toContain('自动检查失败');

    const manual = await service.check();
    expect(manual.phase).toBe('error');
  });

  it('auto downloads when enabled and guards repeated installs', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater, {
      preferences: { autoDownload: true },
    });
    updater.checkImpl = () => {
      updater.emit('update-available', { version: '2026.12.6-2' });
    };
    updater.downloadImpl = () => {
      updater.emit('update-downloaded', { version: '2026.12.6-2' });
    };

    await service.check();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(updater.downloadCalls).toBe(1);
    expect(service.getState().phase).toBe('downloaded');

    service.install();
    service.install();
    expect(updater.installCalls).toHaveLength(1);
    expect(service.getState().phase).toBe('installing');
  });

  it('starts downloading when auto download is enabled for an available update', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater);
    updater.checkImpl = () => {
      updater.emit('update-available', { version: '2026.12.6-2' });
    };
    updater.downloadImpl = () => {
      updater.emit('update-downloaded', { version: '2026.12.6-2' });
    };
    await service.check();
    expect(service.getState().phase).toBe('available');

    await service.setPreferences({ autoDownload: true });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(updater.downloadCalls).toBe(1);
    expect(service.getState().phase).toBe('downloaded');
  });

  it('fails a download that makes no progress', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater, { downloadStallMs: 20 });
    updater.checkImpl = () => {
      updater.emit('update-available', { version: '2026.12.6-2' });
    };
    await service.check();

    let releaseDownload = (): void => {};
    updater.downloadGate = new Promise((resolve) => {
      releaseDownload = resolve;
    });
    const pending = service.download();
    await new Promise((resolve) => setTimeout(resolve, 80));

    expect(service.getState().phase).toBe('error');
    expect(service.getState().message).toContain('下载超时');

    updater.emit('download-progress', {
      percent: 80,
      transferred: 80,
      total: 100,
      bytesPerSecond: 10,
    });
    expect(service.getState().phase).toBe('error');

    releaseDownload();
    await pending;
  });

  it('allows retrying install after an installer error', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater);
    updater.checkImpl = () => {
      updater.emit('update-available', { version: '2026.12.6-2' });
    };
    updater.downloadImpl = () => {
      updater.emit('update-downloaded', { version: '2026.12.6-2' });
    };
    await service.check();
    await service.download();
    expect(service.getState().phase).toBe('downloaded');

    updater.installError = new Error('installer missing');
    service.install();
    expect(service.getState().phase).toBe('error');

    await service.check();
    await service.download();
    service.install();
    expect(updater.installCalls).toHaveLength(1);
    expect(service.getState().phase).toBe('installing');
  });

  it('reports the previous version once after an update', () => {
    const updater = new FakeUpdater();
    const service = createService(updater, {
      preferences: { lastRunVersion: 'v2026.12.05.3' },
    });
    expect(service.getState().updatedFromVersion).toBe('v2026.12.05.3');

    const same = createService(updater, {
      preferences: { lastRunVersion: 'v2026.12.06.1' },
    });
    expect(same.getState().updatedFromVersion).toBeUndefined();
  });

  it('persists preference changes', async () => {
    const updater = new FakeUpdater();
    const saved: UpdatePreferences[] = [];
    const service = createService(updater, {
      savePreferences: (preferences) => saved.push(preferences),
    });

    const state = await service.setPreferences({ autoDownload: true });

    expect(state.preferences.autoDownload).toBe(true);
    expect(saved.at(-1)?.autoDownload).toBe(true);
  });
});
