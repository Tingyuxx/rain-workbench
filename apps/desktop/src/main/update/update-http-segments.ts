import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  buildMirrorUrl,
  type DownloadDescriptor,
  type UpdateDownloaderHandlers,
  type UpdateDownloaderLike,
  type UpdateProgressLike,
} from './update-types';
import {
  HttpUpdateDownloader,
  sha512Of,
  type HttpDownloaderOptions,
  type HttpRequestFactory,
} from './update-http-downloader';
import { SegmentTask, joinParts } from './update-http-segment-task';

const PROGRESS_INTERVAL_MS = 200;
const SPEED_WINDOW_MS = 500;

/** 多连接分段下载；聚合进度、暂停/继续、低速重连，不支持 Range 时降级单连接。 */
export class SegmentedHttpDownloader implements UpdateDownloaderLike {
  private descriptor: DownloadDescriptor | null = null;
  private handlers: UpdateDownloaderHandlers | null = null;
  private requestUrl = '';
  private mirror: string | undefined;
  private tasks: SegmentTask[] = [];
  private partPaths: string[] = [];
  private transferred = 0;
  private total = 0;
  private generation = 0;
  private paused = false;
  private finishing = false;
  private closing: Promise<void> = Promise.resolve();
  private doneCount = 0;
  private lastEmitAt = 0;
  private lastSampleAt = 0;
  private lastSampleBytes = 0;
  private speed = 0;
  private readonly lowSpeedBps: number;
  private readonly lowSpeedMs: number;
  private readonly maxSlowReconnects: number;
  private slowSince: number | null = null;
  private slowReconnects = 0;
  private noticeActive = false;
  private single: HttpUpdateDownloader | null = null;
  private fallback = false;

  constructor(
    private readonly cacheDir: string,
    private readonly createRequest: HttpRequestFactory,
    private readonly now: () => number = Date.now,
    private readonly options: HttpDownloaderOptions = {},
  ) {
    this.lowSpeedBps = options.lowSpeedBps ?? 50 * 1024;
    this.lowSpeedMs = options.lowSpeedMs ?? 20_000;
    this.maxSlowReconnects = options.maxSlowReconnects ?? 2;
  }

  start(
    descriptor: DownloadDescriptor,
    handlers: UpdateDownloaderHandlers,
    options?: { segments?: number; mirror?: string },
  ): void {
    this.descriptor = descriptor;
    this.handlers = handlers;
    this.mirror = options?.mirror;
    this.requestUrl = options?.mirror
      ? buildMirrorUrl(options.mirror, descriptor.url)
      : descriptor.url;
    if (this.fallback && this.descriptor.fileName === descriptor.fileName) {
      this.single?.start(descriptor, handlers, { mirror: options?.mirror });
      return;
    }
    this.fallback = false;
    this.paused = false;
    this.finishing = false;
    this.total = descriptor.size ?? 0;
    this.transferred = 0;
    this.speed = 0;
    this.lastEmitAt = 0;
    this.lastSampleAt = this.now();
    this.lastSampleBytes = 0;
    this.slowSince = null;
    this.slowReconnects = 0;
    this.noticeActive = false;
    const segments = Math.min(
      8,
      Math.max(2, Math.round(options?.segments ?? 4)),
    );
    void this.begin(descriptor, segments);
  }

  pause(): void {
    if (this.fallback) {
      this.single?.pause();
      return;
    }
    if (!this.descriptor) return;
    this.paused = true;
    this.generation += 1;
    for (const task of this.tasks) task.pause();
    this.closing = Promise.all(
      this.tasks.map((task) => task.whenClosed()),
    ).then(() => {});
  }

  cancel(): void {
    if (this.fallback) this.single?.cancel();
    const descriptor = this.descriptor;
    this.paused = true;
    this.generation += 1;
    this.closing = Promise.all(
      this.tasks.map((task) => task.whenClosed()),
    ).then(() => {});
    for (const task of this.tasks) task.cancel();
    this.tasks = [];
    this.descriptor = null;
    this.handlers = null;
    this.fallback = false;
    if (descriptor) {
      void fs
        .rm(path.join(this.cacheDir, `${descriptor.fileName}.joined`), {
          force: true,
        })
        .catch(() => {});
    }
  }

  private async begin(
    descriptor: DownloadDescriptor,
    segments: number,
  ): Promise<void> {
    if (!descriptor.size || descriptor.size <= 0) {
      this.handlers?.onError(new Error('下载信息不完整，无法分段下载'));
      return;
    }
    try {
      await this.closing;
      await fs.mkdir(this.cacheDir, { recursive: true });
      const segmentLength = Math.ceil(descriptor.size / segments);
      this.tasks = [];
      this.partPaths = [];
      this.doneCount = 0;
      let initial = 0;
      const sizes: number[] = [];
      for (let index = 0; index < segments; index += 1) {
        const start = index * segmentLength;
        if (start >= descriptor.size) break;
        const length = Math.min(segmentLength, descriptor.size - start);
        const partPath = path.join(
          this.cacheDir,
          `${descriptor.fileName}.${descriptor.size}.part.${segments}.${index}`,
        );
        let size = 0;
        try {
          size = Math.min((await fs.stat(partPath)).size, length);
        } catch {
          size = 0;
        }
        sizes.push(size);
        initial += size;
        this.partPaths.push(partPath);
        this.tasks.push(
          new SegmentTask(
            this.requestUrl,
            partPath,
            start,
            length,
            this.createRequest,
            {
              onBytes: (bytes) => {
                if (this.paused) return;
                this.transferred += bytes;
                this.emitProgress(false);
              },
              onDone: () => this.segmentDone(),
              onRangeUnsupported: () => this.fallbackToSingle(),
              onError: (error) => this.fail(error),
            },
          ),
        );
      }
      if (this.paused) return;
      this.transferred = initial;
      this.emitProgress(true);
      if (this.transferred >= descriptor.size) {
        await this.finishSegments();
        return;
      }
      this.tasks.forEach((task, index) => {
        void task.resume(sizes[index]);
      });
    } catch (error) {
      this.handlers?.onError(error);
    }
  }

  private segmentDone(): void {
    if (this.paused) return;
    this.doneCount += 1;
    if (this.doneCount >= this.tasks.length) void this.finishSegments();
  }

  private fail(error: unknown): void {
    if (this.paused) return;
    this.generation += 1;
    for (const task of this.tasks) task.pause();
    this.closing = Promise.all(
      this.tasks.map((task) => task.whenClosed()),
    ).then(() => {});
    this.handlers?.onError(error);
  }

  private fallbackToSingle(): void {
    if (this.fallback || this.paused || this.finishing) return;
    const descriptor = this.descriptor;
    const handlers = this.handlers;
    if (!descriptor || !handlers) return;
    this.fallback = true;
    this.generation += 1;
    for (const task of this.tasks) task.cancel();
    this.tasks = [];
    handlers.onNotice?.('当前更新源不支持分段下载，已切换为单连接');
    this.single ??= new HttpUpdateDownloader(
      this.cacheDir,
      this.createRequest,
      this.now,
      this.options,
    );
    this.single.start(descriptor, handlers, { mirror: this.mirror });
  }

  private emitProgress(force: boolean): void {
    const now = this.now();
    if (!force && now - this.lastEmitAt < PROGRESS_INTERVAL_MS) return;
    this.lastEmitAt = now;
    if (now - this.lastSampleAt >= SPEED_WINDOW_MS) {
      const elapsed = now - this.lastSampleAt;
      const instant = Math.max(
        0,
        ((this.transferred - this.lastSampleBytes) / elapsed) * 1000,
      );
      this.speed = this.speed > 0 ? this.speed * 0.6 + instant * 0.4 : instant;
      this.lastSampleAt = now;
      this.lastSampleBytes = this.transferred;
      this.checkLowSpeed(now);
    }
    const progress: UpdateProgressLike = {
      percent:
        this.total > 0
          ? Math.min(100, Math.round((this.transferred / this.total) * 100))
          : 0,
      transferred: this.transferred,
      total: this.total,
      bytesPerSecond: Math.round(this.speed),
    };
    this.handlers?.onProgress(progress);
  }

  private checkLowSpeed(now: number): void {
    if (this.paused || this.finishing) return;
    if (this.speed >= this.lowSpeedBps) {
      this.slowSince = null;
      if (this.noticeActive) {
        this.noticeActive = false;
        this.handlers?.onNotice?.();
      }
      return;
    }
    if (this.slowSince === null) {
      this.slowSince = now;
      return;
    }
    if (now - this.slowSince < this.lowSpeedMs) return;
    if (this.slowReconnects >= this.maxSlowReconnects) return;
    this.slowReconnects += 1;
    this.slowSince = null;
    this.noticeActive = true;
    this.handlers?.onNotice?.('网络较慢，正在尝试重连…');
    for (const task of this.tasks) task.reconnect();
  }

  private async finishSegments(): Promise<void> {
    const descriptor = this.descriptor;
    const handlers = this.handlers;
    if (!descriptor || !handlers || this.finishing || this.paused) return;
    this.finishing = true;
    const generation = ++this.generation;
    const joinedPath = path.join(
      this.cacheDir,
      `${descriptor.fileName}.joined`,
    );
    try {
      await fs.rm(joinedPath, { force: true }).catch(() => {});
      await joinParts(this.partPaths, joinedPath);
      if (generation !== this.generation) return;
      const digest = await sha512Of(joinedPath);
      if (generation !== this.generation) return;
      if (digest !== descriptor.sha512) {
        await fs.rm(joinedPath, { force: true }).catch(() => {});
        for (const part of this.partPaths) {
          await fs.rm(part, { force: true }).catch(() => {});
        }
        handlers.onError(new Error('安装包校验失败，请重新下载'));
        return;
      }
      const finalPath = path.join(this.cacheDir, descriptor.fileName);
      await fs.rename(joinedPath, finalPath);
      for (const part of this.partPaths) {
        await fs.rm(part, { force: true }).catch(() => {});
      }
      if (generation !== this.generation) return;
      this.transferred = this.total;
      this.emitProgress(true);
      handlers.onDone(finalPath);
    } catch (error) {
      handlers.onError(error);
    }
  }
}
