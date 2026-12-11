import { EventEmitter } from 'node:events';
import { UpdateService } from '../../apps/desktop/src/main/update/update-service';
import type {
  DownloadDescriptor,
  UpdateDownloaderHandlers,
  UpdateDownloaderLike,
  UpdateProgressLike,
  UpdaterLike,
} from '../../apps/desktop/src/main/update/update-types';
import {
  DEFAULT_UPDATE_PREFERENCES,
  type UpdatePreferences,
} from '@workbench/shared/update/update';

export class FakeDownloader implements UpdateDownloaderLike {
  startCalls: DownloadDescriptor[] = [];
  segmentsCalls: Array<number | undefined> = [];
  mirrorCalls: Array<string | undefined> = [];
  pauseCalls = 0;
  cancelCalls = 0;
  handlers: UpdateDownloaderHandlers | null = null;

  start(
    descriptor: DownloadDescriptor,
    handlers: UpdateDownloaderHandlers,
    options?: { segments?: number; mirror?: string },
  ): void {
    this.startCalls.push(descriptor);
    this.segmentsCalls.push(options?.segments);
    this.mirrorCalls.push(options?.mirror);
    this.handlers = handlers;
  }

  pause(): void {
    this.pauseCalls += 1;
  }

  cancel(): void {
    this.cancelCalls += 1;
  }

  emitProgress(progress: UpdateProgressLike): void {
    this.handlers?.onProgress(progress);
  }

  emitDone(filePath: string): void {
    this.handlers?.onDone(filePath);
  }

  emitError(error: unknown): void {
    this.handlers?.onError(error);
  }
}

/** 与 electron-updater 的 CancellationToken 行为一致：可取消、可注册回调。 */
export class FakeCancellationToken {
  isCancellationRequested = false;
  private readonly handlers: Array<() => void> = [];

  cancel(): void {
    if (this.isCancellationRequested) return;
    this.isCancellationRequested = true;
    for (const handler of this.handlers) handler();
  }

  onCancel(handler: () => void): void {
    if (this.isCancellationRequested) handler();
    else this.handlers.push(handler);
  }
}

export class FakeUpdater extends EventEmitter implements UpdaterLike {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  channel: string | null = null;
  checkCalls = 0;
  downloadCalls = 0;
  installCalls: Array<{ isSilent?: boolean; isForceRunAfter?: boolean }> = [];
  checkImpl: () => void = () => {};
  downloadImpl: () => void = () => {};
  checkError: Error | null = null;
  downloadError: Error | null = null;
  downloadFailures = 0;
  downloadFailureError: Error | null = null;
  installError: Error | null = null;
  emitErrorBeforeThrow = false;
  emitDownloadErrorBeforeThrow = false;
  checkGate: Promise<void> | null = null;
  downloadGate: Promise<void> | null = null;
  private activeDownload: Promise<unknown> | null = null;

  async checkForUpdates(): Promise<unknown> {
    this.checkCalls += 1;
    if (this.checkGate) await this.checkGate;
    if (this.checkError) {
      if (this.emitErrorBeforeThrow) this.emit('error', this.checkError);
      throw this.checkError;
    }
    this.checkImpl();
    return null;
  }

  downloadUpdate(cancellationToken?: unknown): Promise<unknown> {
    // 模拟 electron-updater：进行中的下载会复用同一个 Promise
    if (this.activeDownload) return this.activeDownload;
    this.downloadCalls += 1;
    const attempt = this.runDownload(
      cancellationToken as FakeCancellationToken | undefined,
    );
    this.activeDownload = attempt;
    void attempt
      .finally(() => {
        if (this.activeDownload === attempt) this.activeDownload = null;
      })
      .catch(() => {});
    return attempt;
  }

  private async runDownload(
    cancellationToken?: FakeCancellationToken,
  ): Promise<unknown> {
    if (this.downloadGate) {
      const gate = this.downloadGate;
      if (cancellationToken) {
        await new Promise<void>((resolve, reject) => {
          cancellationToken.onCancel(() => reject(new Error('Cancellation')));
          gate.then(resolve, reject);
        });
      } else {
        await gate;
      }
    }
    if (this.downloadFailures > 0) {
      this.downloadFailures -= 1;
      const error = this.downloadFailureError ?? new Error('ECONNRESET');
      if (this.emitDownloadErrorBeforeThrow) this.emit('error', error);
      throw error;
    }
    if (this.downloadError) {
      if (this.emitDownloadErrorBeforeThrow) this.emit('error', this.downloadError);
      throw this.downloadError;
    }
    this.downloadImpl();
    return null;
  }

  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void {
    if (this.installError) {
      const error = this.installError;
      this.installError = null;
      this.emit('error', error);
      return;
    }
    this.installCalls.push({ isSilent, isForceRunAfter });
  }
}

export function createFakeCancellation(): {
  token: FakeCancellationToken;
  cancel: () => void;
} {
  const token = new FakeCancellationToken();
  return { token, cancel: () => token.cancel() };
}

export function createService(
  updater: FakeUpdater,
  options: {
    isPackaged?: boolean;
    currentVersion?: string;
    preferences?: Partial<UpdatePreferences>;
    savePreferences?: (preferences: UpdatePreferences) => void;
    downloadStallMs?: number;
    downloadRetryDelayMs?: number;
    maxDownloadAttempts?: number;
    createCancellationToken?: () => {
      token: FakeCancellationToken;
      cancel: () => void;
    };
    downloader?: FakeDownloader;
    install?: (filePath: string) => void;
    installOnQuit?: (filePath: string) => (() => void) | void;
    now?: () => number;
    fetchReleaseNotes?: (
      version: string,
    ) => Promise<{
      notes?: string[];
      publishedAt?: string;
      size?: number;
    } | null>;
  } = {},
): UpdateService {
  return new UpdateService({
    updater,
    currentVersion: options.currentVersion ?? '2026.12.6-1',
    isPackaged: options.isPackaged ?? true,
    preferences: {
      ...DEFAULT_UPDATE_PREFERENCES,
      ...options.preferences,
    },
    savePreferences: options.savePreferences,
    downloadStallMs: options.downloadStallMs,
    downloadRetryDelayMs: options.downloadRetryDelayMs,
    maxDownloadAttempts: options.maxDownloadAttempts,
    createCancellationToken: options.createCancellationToken,
    downloader: options.downloader,
    install: options.install,
    installOnQuit: options.installOnQuit,
    now: options.now,
    fetchReleaseNotes: options.fetchReleaseNotes,
    releaseBaseUrl: 'https://github.com/example/releases/tag',
  });
}
