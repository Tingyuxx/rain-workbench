import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, promises as fs } from 'node:fs';
import path from 'node:path';
import {
  buildMirrorUrl,
  type DownloadDescriptor,
  type UpdateDownloaderHandlers,
  type UpdateDownloaderLike,
  type UpdateProgressLike,
} from './update-types';

const PROGRESS_INTERVAL_MS = 200;
const SPEED_WINDOW_MS = 500;

export interface HttpResponseLike {
  statusCode?: number;
  headers: Record<string, string | string[] | undefined>;
  on(event: 'data', listener: (chunk: Buffer) => void): void;
  on(
    event: 'end' | 'error' | 'aborted',
    listener: (error?: Error) => void,
  ): void;
  destroy(): void;
  pause?(): void;
  resume?(): void;
}

export interface HttpRequestLike {
  setHeader(name: string, value: string): void;
  on(event: 'response', listener: (response: HttpResponseLike) => void): void;
  on(event: 'error' | 'abort', listener: (error?: Error) => void): void;
  abort(): void;
  end(): void;
}

export type HttpRequestFactory = (url: string) => HttpRequestLike;

export interface HttpDownloaderOptions {
  /** 持续低于该速度视为低速，默认 50 KB/s。 */
  lowSpeedBps?: number;
  /** 低速持续多久后重连，默认 20 秒。 */
  lowSpeedMs?: number;
  /** 每次下载最多自动重连次数，默认 2。 */
  maxSlowReconnects?: number;
}

export function headerValue(
  value: string | string[] | undefined,
): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function sha512Of(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha512');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('base64')));
  });
}

export class HttpUpdateDownloader implements UpdateDownloaderLike {
  private descriptor: DownloadDescriptor | null = null;
  private handlers: UpdateDownloaderHandlers | null = null;
  private requestUrl = '';
  private request: HttpRequestLike | null = null;
  private response: HttpResponseLike | null = null;
  private stream: ReturnType<typeof createWriteStream> | null = null;
  /** 上一次写入流关闭的时机；继续下载前必须等它落盘。 */
  private streamClosed: Promise<void> = Promise.resolve();
  private generation = 0;
  private paused = false;
  private finishing = false;
  private offset = 0;
  private total = 0;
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

  constructor(
    private readonly cacheDir: string,
    private readonly createRequest: HttpRequestFactory,
    private readonly now: () => number = Date.now,
    options: HttpDownloaderOptions = {},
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
    this.requestUrl = options?.mirror
      ? buildMirrorUrl(options.mirror, descriptor.url)
      : descriptor.url;
    this.paused = false;
    this.finishing = false;
    this.total = descriptor.size ?? 0;
    this.speed = 0;
    this.lastEmitAt = 0;
    this.lastSampleAt = this.now();
    this.lastSampleBytes = 0;
    this.slowSince = null;
    this.slowReconnects = 0;
    this.noticeActive = false;
    void this.begin(descriptor);
  }

  pause(): void {
    if (!this.descriptor) return;
    this.paused = true;
    this.generation += 1;
    this.request?.abort();
    this.response?.destroy();
    this.closeStream();
    this.request = null;
    this.response = null;
  }

  cancel(): void {
    const descriptor = this.descriptor;
    this.paused = true;
    this.generation += 1;
    this.request?.abort();
    this.response?.destroy();
    this.closeStream();
    this.request = null;
    this.response = null;
    this.descriptor = null;
    this.handlers = null;
    this.slowSince = null;
    this.slowReconnects = 0;
    if (descriptor) {
      // 等写入流关闭后再删，避免 Windows 上句柄占用导致残留
      void this.streamClosed
        .then(() => fs.rm(this.partPath(descriptor.fileName), { force: true }))
        .catch(() => {});
    }
  }

  private async begin(descriptor: DownloadDescriptor): Promise<void> {
    try {
      await this.streamClosed;
      await fs.mkdir(this.cacheDir, { recursive: true });
      const partPath = this.partPath(descriptor.fileName);
      const offset = await fs
        .stat(partPath)
        .then((stat) => stat.size)
        .catch(() => 0);
      if (this.paused || this.finishing) return;
      if (offset > 0 && this.total > 0 && offset >= this.total) {
        this.offset = offset;
        void this.finish();
        return;
      }
      this.open(offset);
    } catch (error) {
      this.fail(error);
    }
  }

  /** 结束写入流，并在 close 后再允许新的下载开始。 */
  private closeStream(): void {
    const stream = this.stream;
    if (!stream) return;
    this.stream = null;
    this.streamClosed = new Promise((resolve) => {
      stream.once('close', () => resolve());
      stream.end();
    });
  }

  private open(offset: number): void {
    const descriptor = this.descriptor;
    if (!descriptor || !this.handlers) return;
    const generation = ++this.generation;
    this.offset = offset;
    const request = this.createRequest(this.requestUrl);
    this.request = request;
    if (offset > 0) request.setHeader('Range', `bytes=${offset}-`);

    request.on('response', (response) => {
      if (generation !== this.generation) return;
      this.response = response;
      const status = response.statusCode ?? 0;
      if (status === 416 && offset > 0) {
        response.destroy();
        this.offset = offset;
        void this.finish();
        return;
      }
      if (status !== 200 && status !== 206) {
        response.destroy();
        this.fail(new Error(`下载失败：HTTP ${status}`));
        return;
      }

      let startOffset = offset;
      if (status === 200) {
        startOffset = 0;
        this.offset = 0;
      }
      const range = headerValue(response.headers['content-range']);
      const totalFromRange = /bytes\s+\d+-\d+\/(\d+)/i.exec(range ?? '')?.[1];
      this.total =
        (totalFromRange ? Number(totalFromRange) : 0) ||
        descriptor.size ||
        (Number(headerValue(response.headers['content-length'])) || 0) +
          startOffset;
      const stream = createWriteStream(this.partPath(descriptor.fileName), {
        flags: startOffset > 0 ? 'a' : 'w',
      });
      this.stream = stream;
      stream.on('error', (error) => {
        if (generation === this.generation) this.fail(error);
      });
      this.emitProgress(true);

      response.on('data', (chunk: Buffer) => {
        if (generation !== this.generation) return;
        this.offset += chunk.length;
        if (!stream.write(chunk)) {
          response.pause?.();
          stream.once('drain', () => response.resume?.());
        }
        this.emitProgress(false);
      });
      response.on('end', () => {
        if (generation !== this.generation) return;
        stream.end(() => {
          if (generation !== this.generation) return;
          void this.finish();
        });
      });
      response.on('error', (error) => {
        if (generation === this.generation) {
          this.fail(error ?? new Error('ECONNRESET'));
        }
      });
      response.on('aborted', () => {
        if (generation === this.generation) this.fail(new Error('ECONNRESET'));
      });
    });

    request.on('error', (error) => {
      if (generation === this.generation) {
        this.fail(error ?? new Error('下载失败'));
      }
    });
    request.on('abort', () => {
      // 暂停/取消已主动处理，这里不重复报错
    });
    request.end();
  }

  private emitProgress(force: boolean): void {
    const now = this.now();
    if (!force && now - this.lastEmitAt < PROGRESS_INTERVAL_MS) return;
    this.lastEmitAt = now;
    if (now - this.lastSampleAt >= SPEED_WINDOW_MS) {
      const elapsed = now - this.lastSampleAt;
      const instant = Math.max(
        0,
        ((this.offset - this.lastSampleBytes) / elapsed) * 1000,
      );
      this.speed = this.speed > 0 ? this.speed * 0.6 + instant * 0.4 : instant;
      this.lastSampleAt = now;
      this.lastSampleBytes = this.offset;
      this.checkLowSpeed(now);
    }
    const progress: UpdateProgressLike = {
      percent:
        this.total > 0
          ? Math.min(100, Math.round((this.offset / this.total) * 100))
          : 0,
      transferred: this.offset,
      total: this.total,
      bytesPerSecond: Math.round(this.speed),
    };
    this.handlers?.onProgress(progress);
  }

  private checkLowSpeed(now: number): void {
    if (this.paused || this.finishing || !this.descriptor) return;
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
    this.reconnect();
  }

  /** 低速时断开当前连接并从断点重新请求，换一条线路。 */
  private reconnect(): void {
    const descriptor = this.descriptor;
    if (!descriptor) return;
    this.generation += 1;
    this.request?.abort();
    this.response?.destroy();
    this.closeStream();
    this.request = null;
    this.response = null;
    this.speed = 0;
    this.lastSampleAt = this.now();
    this.lastSampleBytes = this.offset;
    void this.begin(descriptor);
  }

  private async finish(): Promise<void> {
    const descriptor = this.descriptor;
    const handlers = this.handlers;
    if (!descriptor || !handlers || this.finishing) return;
    this.finishing = true;
    const generation = ++this.generation;
    this.request = null;
    this.response = null;
    this.stream = null;
    const partPath = this.partPath(descriptor.fileName);
    try {
      const digest = await sha512Of(partPath);
      if (generation !== this.generation) return;
      if (digest !== descriptor.sha512) {
        await fs.rm(partPath, { force: true }).catch(() => {});
        handlers.onError(new Error('安装包校验失败，请重新下载'));
        return;
      }
      const finalPath = path.join(this.cacheDir, descriptor.fileName);
      await fs.rename(partPath, finalPath);
      if (generation !== this.generation) return;
      this.offset = this.total;
      this.emitProgress(true);
      handlers.onDone(finalPath);
    } catch (error) {
      handlers.onError(error);
    }
  }

  private fail(error: unknown): void {
    const handlers = this.handlers;
    if (!handlers) return;
    this.generation += 1;
    this.request?.abort();
    this.response?.destroy();
    this.closeStream();
    this.request = null;
    this.response = null;
    handlers.onError(error);
  }

  private partPath(fileName: string): string {
    return path.join(this.cacheDir, `${fileName}.part`);
  }
}

/** 启动时清理长期未继续的断点与旧安装包。 */
export async function cleanupStaleDownloads(
  cacheDir: string,
  olderThanMs: number,
  now: () => number = Date.now,
): Promise<void> {
  const entries = await fs.readdir(cacheDir).catch(() => null);
  if (!entries) return;
  await Promise.all(
    entries.map(async (name) => {
      const file = path.join(cacheDir, name);
      try {
        const stat = await fs.stat(file);
        if (now() - stat.mtimeMs > olderThanMs) {
          await fs.rm(file, { force: true });
        }
      } catch {
        // 文件已不可读，忽略
      }
    }),
  );
}
