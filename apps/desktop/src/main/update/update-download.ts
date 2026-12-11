import type { UpdateState } from '@workbench/shared/update/update';
import {
  isRetryableDownloadError,
  type DownloadCancellation,
  type DownloadDescriptor,
  type UpdateDownloaderLike,
  type UpdateProgressLike,
  type UpdaterLike,
} from './update-types';
import { DownloadWatchdog } from './update-watchdog';

interface DownloadControllerOptions {
  updater: UpdaterLike;
  now: () => number;
  stallMs: number;
  retryDelayMs: number;
  maxAttempts: number;
  getState: () => UpdateState;
  patch: (partial: Partial<UpdateState>) => void;
  fail: (error: unknown) => void;
  onStart: () => void;
  onDone: (filePath: string) => void;
  getDescriptor: () => DownloadDescriptor | null;
  createCancellationToken?: () => DownloadCancellation;
  downloader?: UpdateDownloaderLike;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class DownloadController {
  private readonly watchdog: DownloadWatchdog;
  private cancellation: DownloadCancellation | null = null;
  private inflight: Promise<unknown> | null = null;
  private settle: (() => void) | null = null;
  /** 每次尝试自增；旧尝试迟到的结果据此丢弃，避免覆盖新状态。 */
  private generation = 0;
  private useMirror = false;
  private mirrorUsed = false;

  constructor(private readonly options: DownloadControllerOptions) {
    this.watchdog = new DownloadWatchdog({
      stallMs: options.stallMs,
      now: options.now,
      isActive: () => (options.getState().phase as string) === 'downloading',
      onStall: () => this.abort(new Error('下载超时，请重试')),
    });
  }

  download(): Promise<void> {
    this.useMirror = false;
    this.mirrorUsed = false;
    return this.start(0);
  }

  /** 回退路径：electron-updater 的进度事件。 */
  handleProgress(progress: UpdateProgressLike): void {
    if ((this.options.getState().phase as string) !== 'downloading') return;
    this.watchdog.touch();
    this.options.patch({
      phase: 'downloading',
      progress: {
        percent: Math.round(progress.percent),
        transferred: progress.transferred,
        total: progress.total,
        bytesPerSecond: progress.bytesPerSecond,
      },
    });
  }

  async retry(): Promise<void> {
    const state = this.options.getState();
    if (state.phase !== 'error' || !state.availableVersion) return;
    await this.cancelInflight();
    this.options.patch({
      phase: 'available',
      progress: undefined,
      message: undefined,
      errorStage: undefined,
    });
    await this.download();
  }

  pause(): void {
    if ((this.options.getState().phase as string) !== 'downloading') return;
    if (!this.options.downloader) return;
    this.generation += 1;
    this.watchdog.stop();
    this.options.downloader.pause();
    this.settle?.();
    this.settle = null;
    this.options.patch({ phase: 'paused', message: '下载已暂停' });
  }

  async resume(): Promise<void> {
    if (this.options.getState().phase !== 'paused') return;
    if (!this.options.downloader) return;
    const mirror = this.useMirror
      ? (this.options.getState().preferences.downloadMirror ?? undefined)
      : undefined;
    this.options.patch({
      phase: 'downloading',
      message: mirror ? '正在通过备用镜像继续下载…' : undefined,
    });
    this.watchdog.start();
    await this.run(0, mirror);
  }

  cancel(): void {
    const phase = this.options.getState().phase as string;
    if (phase !== 'downloading' && phase !== 'paused') return;
    this.generation += 1;
    this.watchdog.stop();
    this.cancellation?.cancel();
    this.options.downloader?.cancel();
    this.settle?.();
    this.settle = null;
    this.options.patch({
      phase: 'available',
      progress: undefined,
      message: undefined,
      errorStage: undefined,
    });
  }

  /** 停止看门狗并让进行中的尝试失效（不取消网络请求）。 */
  stop(): void {
    this.generation += 1;
    this.watchdog.stop();
  }

  private abort(error: unknown): void {
    this.generation += 1;
    this.cancellation?.cancel();
    this.watchdog.stop();
    this.options.downloader?.pause();
    this.settle?.();
    this.settle = null;
    this.options.fail(error);
  }

  private async start(attempt: number): Promise<void> {
    if (this.options.getState().phase !== 'available') return;
    await this.cancelInflight();
    if (this.options.getState().phase !== 'available') return;

    const descriptor = this.options.getDescriptor();
    if (this.options.downloader && descriptor) {
      const mirror = this.useMirror
        ? (this.options.getState().preferences.downloadMirror ?? undefined)
        : undefined;
      this.options.onStart();
      this.options.patch({
        phase: 'downloading',
        progress: {
          percent: 0,
          transferred: 0,
          total: descriptor.size ?? 0,
          bytesPerSecond: 0,
        },
        message:
          attempt > 0
            ? mirror
              ? '主源下载失败，正在尝试备用镜像…'
              : `下载中断，正在进行第 ${attempt + 1} 次尝试…`
            : undefined,
        errorStage: undefined,
      });
      this.watchdog.start();
      await this.run(attempt, mirror);
      return;
    }

    await this.startUpdater(attempt);
  }

  /** 自研下载器：事件驱动，支持暂停/继续/取消与断点续传。 */
  private run(attempt: number, mirror?: string): Promise<void> {
    const descriptor = this.options.getDescriptor();
    const downloader = this.options.downloader;
    if (!descriptor || !downloader) return Promise.resolve();
    const generation = ++this.generation;

    return new Promise<void>((resolve) => {
      let settled = false;
      const settle = (): void => {
        if (settled) return;
        settled = true;
        if (this.settle === settle) this.settle = null;
        resolve();
      };
      this.settle = settle;

      downloader.start(descriptor, {
        onProgress: (progress) => {
          if (generation !== this.generation) return;
          this.watchdog.touch();
          this.options.patch({
            phase: 'downloading',
            progress: {
              percent: progress.percent,
              transferred: progress.transferred,
              total: progress.total,
              bytesPerSecond: progress.bytesPerSecond,
            },
          });
        },
        onNotice: (message) => {
          if (generation === this.generation) this.options.patch({ message });
        },
        onDone: (filePath) => {
          if (generation !== this.generation) return settle();
          this.watchdog.stop();
          this.options.onDone(filePath);
          this.options.patch({
            phase: 'downloaded',
            availableVersion: this.options.getState().availableVersion,
            message: undefined,
            errorStage: undefined,
          });
          settle();
        },
        onError: (error) => {
          if (generation !== this.generation) return settle();
          void this.retryOrFail(error, attempt).then(settle);
        },
      }, {
        segments: this.options.getState().preferences.downloadSegments,
        mirror,
      });
    });
  }

  private async retryOrFail(error: unknown, attempt: number): Promise<void> {
    this.watchdog.stop();
    if (
      attempt + 1 < this.options.maxAttempts &&
      isRetryableDownloadError(error)
    ) {
      const configured =
        this.options.getState().preferences.downloadMirror ?? undefined;
      const mirror = configured && !this.mirrorUsed ? configured : undefined;
      if (mirror) {
        this.mirrorUsed = true;
        this.useMirror = true;
      } else {
        this.useMirror = false;
      }
      this.options.patch({
        phase: 'available',
        progress: undefined,
        message: mirror
          ? '主源下载失败，正在尝试备用镜像…'
          : `下载中断，即将重试（第 ${attempt + 2} 次）…`,
        errorStage: undefined,
      });
      await delay(this.options.retryDelayMs);
      if ((this.options.getState().phase as string) === 'available') {
        await this.start(attempt + 1);
      }
      return;
    }
    this.options.fail(error);
  }

  /** 回退路径：元数据缺少下载地址或校验值时继续使用 electron-updater。 */
  private async startUpdater(attempt: number): Promise<void> {
    this.options.onStart();
    this.options.patch({
      phase: 'downloading',
      progress: {
        percent: 0,
        transferred: 0,
        total: 0,
        bytesPerSecond: 0,
      },
      message:
        attempt > 0
          ? `下载中断，正在进行第 ${attempt + 1} 次尝试…`
          : undefined,
      errorStage: undefined,
    });
    this.watchdog.start();

    const cancellation = this.options.createCancellationToken?.() ?? null;
    this.cancellation = cancellation;
    const generation = ++this.generation;
    let inflight: Promise<unknown> | null = null;
    try {
      inflight = Promise.resolve(
        this.options.updater.downloadUpdate(cancellation?.token),
      );
      this.inflight = inflight;
      await inflight;
      if (
        generation === this.generation &&
        (this.options.getState().phase as string) === 'downloading'
      ) {
        this.watchdog.stop();
        this.options.patch({
          phase: 'downloaded',
          availableVersion: this.options.getState().availableVersion,
          message: undefined,
          errorStage: undefined,
        });
      }
    } catch (error) {
      if (generation !== this.generation) return;
      this.watchdog.stop();
      if (
        attempt + 1 < this.options.maxAttempts &&
        isRetryableDownloadError(error)
      ) {
        this.options.patch({
          phase: 'available',
          progress: undefined,
          message: `下载中断，即将重试（第 ${attempt + 2} 次）…`,
          errorStage: undefined,
        });
        await delay(this.options.retryDelayMs);
        if ((this.options.getState().phase as string) === 'available') {
          return this.startUpdater(attempt + 1);
        }
        return;
      }
      this.options.fail(error);
    } finally {
      if (this.inflight === inflight) this.inflight = null;
      if (this.cancellation === cancellation) this.cancellation = null;
    }
  }

  /**
   * 取消并等待上一次挂起请求结束。electron-updater 对进行中的下载会复用
   * 同一个 Promise，必须先 cancel 并等它 settle，新的下载才会真正发起。
   */
  private async cancelInflight(): Promise<void> {
    this.generation += 1;
    const cancellation = this.cancellation;
    const inflight = this.inflight;
    this.cancellation = null;
    this.inflight = null;
    if (!cancellation) return;
    cancellation.cancel();
    if (inflight) await inflight.catch(() => {});
  }
}
