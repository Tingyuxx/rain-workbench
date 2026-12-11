import type { UpdateState } from '@workbench/shared/update/update';
import {
  isRetryableDownloadError,
  type DownloadCancellation,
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
  createCancellationToken?: () => DownloadCancellation;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class DownloadController {
  private readonly watchdog: DownloadWatchdog;
  private cancellation: DownloadCancellation | null = null;
  private inflight: Promise<unknown> | null = null;
  /** 每次尝试自增；旧尝试迟到的结果据此丢弃，避免覆盖新状态。 */
  private generation = 0;

  constructor(private readonly options: DownloadControllerOptions) {
    this.watchdog = new DownloadWatchdog({
      stallMs: options.stallMs,
      now: options.now,
      isActive: () => (options.getState().phase as string) === 'downloading',
      onStall: () => this.abort(new Error('下载超时，请重试')),
    });
  }

  download(): Promise<void> {
    return this.start(0);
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

  /** 停止看门狗并让进行中的尝试失效（不取消网络请求）。 */
  stop(): void {
    this.generation += 1;
    this.watchdog.stop();
  }

  private abort(error: unknown): void {
    this.generation += 1;
    this.cancellation?.cancel();
    this.watchdog.stop();
    this.options.fail(error);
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

  private async start(attempt: number): Promise<void> {
    if (this.options.getState().phase !== 'available') return;
    await this.cancelInflight();
    if (this.options.getState().phase !== 'available') return;

    const generation = ++this.generation;
    this.options.onStart();
    this.options.patch({
      phase: 'downloading',
      progress: {
        percent: 0,
        transferred: 0,
        total: 0,
        bytesPerSecond: 0,
      },
      message: attempt > 0 ? '下载中断，正在重试…' : undefined,
      errorStage: undefined,
    });
    this.watchdog.start();

    const cancellation = this.options.createCancellationToken?.() ?? null;
    this.cancellation = cancellation;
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
        this.options.patch({
          phase: 'downloaded',
          availableVersion: this.options.getState().availableVersion,
          message: undefined,
          errorStage: undefined,
        });
      }
    } catch (error) {
      // 已被 stop/abort/新尝试接管的迟到失败，不再改动状态
      if (generation !== this.generation) return;
      this.watchdog.stop();
      if (
        attempt + 1 < this.options.maxAttempts &&
        isRetryableDownloadError(error)
      ) {
        this.options.patch({
          phase: 'available',
          progress: undefined,
          message: '下载中断，即将重试…',
          errorStage: undefined,
        });
        await delay(this.options.retryDelayMs);
        if ((this.options.getState().phase as string) === 'available') {
          return this.start(attempt + 1);
        }
        return;
      }
      this.options.fail(error);
    } finally {
      if (this.inflight === inflight) this.inflight = null;
      if (this.cancellation === cancellation) this.cancellation = null;
    }
  }
}
