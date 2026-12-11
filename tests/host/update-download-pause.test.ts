import { describe, expect, it } from 'vitest';
import {
  FakeDownloader,
  FakeUpdater,
  createService,
} from './update-test-helpers';

const DOWNLOAD_INFO = {
  version: '2026.12.6-2',
  tag: 'v2026.12.6-2',
  files: [{ url: 'Setup.exe', sha512: 'sha-value', size: 100 }],
};

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function useAvailable(updater: FakeUpdater): void {
  updater.checkImpl = () => {
    updater.emit('update-available', DOWNLOAD_INFO);
  };
}

describe('update service custom downloader', () => {
  it('downloads through the injected downloader and installs the file', async () => {
    const updater = new FakeUpdater();
    const downloader = new FakeDownloader();
    const installed: string[] = [];
    const service = createService(updater, {
      downloader,
      install: (filePath) => installed.push(filePath),
    });
    useAvailable(updater);
    await service.check();

    const pending = service.download();
    await tick();
    expect(downloader.startCalls[0]).toMatchObject({
      url: 'https://github.com/example/releases/download/v2026.12.6-2/Setup.exe',
      fileName: 'Setup.exe',
      size: 100,
      sha512: 'sha-value',
    });

    downloader.emitProgress({
      percent: 40,
      transferred: 40,
      total: 100,
      bytesPerSecond: 10,
    });
    await tick();
    expect(service.getState()).toMatchObject({
      phase: 'downloading',
      progress: { percent: 40, transferred: 40 },
    });

    downloader.emitDone('/tmp/Setup.exe');
    await pending;
    expect(service.getState().phase).toBe('downloaded');

    service.install();
    expect(installed).toEqual(['/tmp/Setup.exe']);
  });

  it('pauses and resumes with a second start from the partial file', async () => {
    const updater = new FakeUpdater();
    const downloader = new FakeDownloader();
    const service = createService(updater, { downloader });
    useAvailable(updater);
    await service.check();

    const pending = service.download();
    await tick();
    downloader.emitProgress({
      percent: 20,
      transferred: 20,
      total: 100,
      bytesPerSecond: 10,
    });
    await tick();

    expect(service.pause()).toMatchObject({ phase: 'paused' });
    expect(downloader.pauseCalls).toBe(1);
    await pending;
    expect(service.getState()).toMatchObject({
      phase: 'paused',
      progress: { percent: 20 },
    });

    const resumed = service.resume();
    expect(service.getState().phase).toBe('downloading');
    expect(downloader.startCalls).toHaveLength(2);

    downloader.emitDone('/tmp/Setup.exe');
    await resumed;
    expect(service.getState().phase).toBe('downloaded');
  });

  it('cancels a download and returns to available', async () => {
    const updater = new FakeUpdater();
    const downloader = new FakeDownloader();
    const service = createService(updater, { downloader });
    useAvailable(updater);
    await service.check();

    const pending = service.download();
    await tick();
    expect(service.cancelDownload()).toMatchObject({ phase: 'available' });
    expect(downloader.cancelCalls).toBe(1);
    expect(service.getState().progress).toBeUndefined();
    await pending;
    expect(service.getState().phase).toBe('available');
  });

  it('retries a retryable downloader error once', async () => {
    const updater = new FakeUpdater();
    const downloader = new FakeDownloader();
    const service = createService(updater, {
      downloader,
      downloadRetryDelayMs: 0,
    });
    useAvailable(updater);
    await service.check();

    const pending = service.download();
    await tick();
    downloader.emitError(new Error('ECONNRESET'));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(downloader.startCalls).toHaveLength(2);
    downloader.emitDone('/tmp/Setup.exe');
    await pending;
    expect(service.getState().phase).toBe('downloaded');
  });

  it('fails over to a manual retry when the downloader keeps failing', async () => {
    const updater = new FakeUpdater();
    const downloader = new FakeDownloader();
    const service = createService(updater, {
      downloader,
      downloadRetryDelayMs: 0,
      maxDownloadAttempts: 2,
    });
    useAvailable(updater);
    await service.check();

    const pending = service.download();
    await tick();
    downloader.emitError(new Error('EACCES: permission denied'));
    await pending;

    expect(service.getState()).toMatchObject({
      phase: 'error',
      errorStage: 'download',
    });
    expect(downloader.startCalls).toHaveLength(1);
  });

  it('stalls and retries the same descriptor', async () => {
    const updater = new FakeUpdater();
    const downloader = new FakeDownloader();
    const service = createService(updater, {
      downloader,
      downloadStallMs: 20,
    });
    useAvailable(updater);
    await service.check();

    const pending = service.download();
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(service.getState()).toMatchObject({
      phase: 'error',
      errorStage: 'download',
    });
    await pending;

    const retried = service.retryDownload();
    await tick();
    expect(downloader.startCalls).toHaveLength(2);
    expect(downloader.startCalls[1]).toEqual(downloader.startCalls[0]);

    downloader.emitDone('/tmp/Setup.exe');
    await retried;
    expect(service.getState().phase).toBe('downloaded');
  });

  it('passes the configured segment count to the downloader', async () => {
    const updater = new FakeUpdater();
    const downloader = new FakeDownloader();
    const service = createService(updater, { downloader });
    useAvailable(updater);
    await service.check();
    await service.setPreferences({ downloadSegments: 2 });

    const pending = service.download();
    await tick();

    expect(downloader.segmentsCalls[0]).toBe(2);
    downloader.emitDone('/tmp/Setup.exe');
    await pending;
  });

  it('retries through the configured mirror once', async () => {
    const updater = new FakeUpdater();
    const downloader = new FakeDownloader();
    const service = createService(updater, {
      downloader,
      downloadRetryDelayMs: 0,
      preferences: { downloadMirror: 'https://mirror.example/proxy/' },
    });
    useAvailable(updater);
    await service.check();

    const pending = service.download();
    await tick();
    expect(downloader.mirrorCalls[0]).toBeUndefined();

    downloader.emitError(new Error('下载失败：HTTP 503'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(downloader.mirrorCalls[1]).toBe('https://mirror.example/proxy/');
    expect(service.getState().message).toContain('备用镜像');

    downloader.emitDone('/tmp/Setup.exe');
    await pending;
    expect(service.getState().phase).toBe('downloaded');
  });

  it('falls back to electron-updater without a downloadable descriptor', async () => {
    const updater = new FakeUpdater();
    const downloader = new FakeDownloader();
    const service = createService(updater, { downloader });
    updater.checkImpl = () => {
      updater.emit('update-available', { version: '2026.12.6-2' });
    };
    updater.downloadImpl = () => {
      updater.emit('update-downloaded', { version: '2026.12.6-2' });
    };
    await service.check();
    await service.download();

    expect(downloader.startCalls).toHaveLength(0);
    expect(updater.downloadCalls).toBe(1);
    expect(service.getState().phase).toBe('downloaded');
  });

  it('derives the release tag when generic metadata has none', async () => {
    const updater = new FakeUpdater();
    const downloader = new FakeDownloader();
    const service = createService(updater, { downloader });
    updater.checkImpl = () => {
      updater.emit('update-available', {
        version: '2026.12.6-2',
        files: [{ url: 'Setup.exe', sha512: 'sha-value', size: 100 }],
      });
    };
    await service.check();

    const pending = service.download();
    await tick();

    expect(downloader.startCalls[0]).toMatchObject({
      url: 'https://github.com/example/releases/download/v2026.12.06.2/Setup.exe',
      fileName: 'Setup.exe',
    });

    downloader.emitDone('/tmp/Setup.exe');
    await pending;
  });

  it('schedules install on quit once with the downloaded file', async () => {
    const updater = new FakeUpdater();
    const downloader = new FakeDownloader();
    const scheduled: string[] = [];
    let cancelCalls = 0;
    const service = createService(updater, {
      downloader,
      installOnQuit: (filePath) => {
        scheduled.push(filePath);
        return () => {
          cancelCalls += 1;
        };
      },
    });
    useAvailable(updater);
    await service.check();
    const pending = service.download();
    await tick();
    downloader.emitDone('/tmp/Setup.exe');
    await pending;

    const state = service.installOnQuit();
    service.installOnQuit();
    expect(scheduled).toEqual(['/tmp/Setup.exe']);
    expect(state.message).toContain('退出应用时安装');

    service.install();
    expect(cancelCalls).toBe(1);
  });
});
