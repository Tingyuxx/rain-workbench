import { describe, expect, it } from 'vitest';
import {
  FakeUpdater,
  createFakeCancellation,
  createService,
  type FakeCancellationToken,
} from './update-test-helpers';

describe('update service downloads and installs', () => {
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

  it('sets install-on-quit after a download completes', async () => {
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

    const state = service.installOnQuit();

    expect(updater.autoInstallOnAppQuit).toBe(true);
    expect(state).toMatchObject({
      phase: 'downloaded',
      message: '将在退出应用时安装更新',
    });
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

  it('automatically retries a network download failure once', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater, { downloadRetryDelayMs: 0 });
    updater.checkImpl = () => {
      updater.emit('update-available', { version: '2026.12.6-2' });
    };
    updater.downloadImpl = () => {
      updater.emit('update-downloaded', { version: '2026.12.6-2' });
    };
    updater.downloadFailures = 1;
    updater.downloadFailureError = new Error('ECONNRESET');
    updater.emitDownloadErrorBeforeThrow = true;

    await service.check();
    await service.download();

    expect(updater.downloadCalls).toBe(2);
    expect(service.getState().phase).toBe('downloaded');
  });

  it('does not retry disk or permission errors and exposes retry', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater, { downloadRetryDelayMs: 0 });
    updater.checkImpl = () => {
      updater.emit('update-available', { version: '2026.12.6-2' });
    };
    updater.downloadFailures = 1;
    updater.downloadFailureError = new Error('EACCES: permission denied');
    updater.emitDownloadErrorBeforeThrow = true;

    await service.check();
    await service.download();

    let state = service.getState();
    expect(updater.downloadCalls).toBe(1);
    expect(state).toMatchObject({
      phase: 'error',
      errorStage: 'download',
    });

    updater.downloadImpl = () => {
      updater.emit('update-downloaded', { version: '2026.12.6-2' });
    };
    state = await service.retryDownload();
    expect(updater.downloadCalls).toBe(2);
    expect(state.phase).toBe('downloaded');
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

  it('restarts a stalled download instead of reusing the pending request', async () => {
    const updater = new FakeUpdater();
    const tokens: FakeCancellationToken[] = [];
    const service = createService(updater, {
      downloadStallMs: 20,
      createCancellationToken: () => {
        const cancellation = createFakeCancellation();
        tokens.push(cancellation.token);
        return cancellation;
      },
    });
    updater.checkImpl = () => {
      updater.emit('update-available', { version: '2026.12.6-2' });
    };
    await service.check();

    let releaseFirst = (): void => {};
    updater.downloadGate = new Promise((resolve) => {
      releaseFirst = resolve;
    });
    const pending = service.download();
    await new Promise((resolve) => setTimeout(resolve, 80));

    expect(service.getState()).toMatchObject({
      phase: 'error',
      errorStage: 'download',
    });
    expect(tokens[0].isCancellationRequested).toBe(true);

    updater.downloadGate = null;
    updater.downloadImpl = () => {
      updater.emit('update-downloaded', { version: '2026.12.6-2' });
    };
    const state = await service.retryDownload();

    expect(updater.downloadCalls).toBe(2);
    expect(tokens).toHaveLength(2);
    expect(state.phase).toBe('downloaded');

    releaseFirst();
    await pending;
  });

  it('reports a download error after all automatic attempts fail', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater, {
      downloadRetryDelayMs: 0,
      maxDownloadAttempts: 2,
    });
    updater.checkImpl = () => {
      updater.emit('update-available', { version: '2026.12.6-2' });
    };
    updater.downloadFailures = 5;
    updater.downloadFailureError = new Error('ECONNRESET');
    updater.emitDownloadErrorBeforeThrow = true;

    await service.check();
    await service.download();

    expect(updater.downloadCalls).toBe(2);
    expect(service.getState()).toMatchObject({
      phase: 'error',
      errorStage: 'download',
    });
  });

  it('ignores a late failure from an attempt superseded by a new check', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater, { downloadStallMs: 20 });
    updater.checkImpl = () => {
      updater.emit('update-available', { version: '2026.12.6-2' });
    };
    await service.check();

    let rejectFirst = (_error: Error): void => {};
    updater.downloadGate = new Promise((_resolve, reject) => {
      rejectFirst = reject;
    });
    const pending = service.download();
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(service.getState().phase).toBe('error');

    updater.checkImpl = () => {};
    await service.check();
    expect(service.getState().phase).toBe('not-available');

    rejectFirst(new Error('ECONNRESET'));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(service.getState().phase).toBe('not-available');
    await pending;
  });

  it('does not restart a download for install-stage errors', async () => {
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

    updater.installError = new Error('installer missing');
    service.install();
    expect(service.getState()).toMatchObject({
      phase: 'error',
      errorStage: 'install',
    });

    const state = await service.retryDownload();

    expect(updater.downloadCalls).toBe(1);
    expect(state.phase).toBe('error');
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
});
