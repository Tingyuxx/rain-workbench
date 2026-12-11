import { createReadStream, createWriteStream, promises as fs } from 'node:fs';
import {
  headerValue,
  type HttpRequestFactory,
  type HttpRequestLike,
  type HttpResponseLike,
} from './update-http-downloader';

export interface SegmentTaskCallbacks {
  onBytes: (bytes: number) => void;
  onDone: () => void;
  onRangeUnsupported: () => void;
  onError: (error: unknown) => void;
}

/** 单个字节区间的下载任务，写到独立的 .part.N 文件。 */
export class SegmentTask {
  private offset = 0;
  private request: HttpRequestLike | null = null;
  private response: HttpResponseLike | null = null;
  private stream: ReturnType<typeof createWriteStream> | null = null;
  private streamClosed: Promise<void> = Promise.resolve();
  private generation = 0;
  private done = false;
  private stopped = false;

  constructor(
    private readonly url: string,
    private readonly partPath: string,
    private readonly start: number,
    private readonly length: number,
    private readonly createRequest: HttpRequestFactory,
    private readonly callbacks: SegmentTaskCallbacks,
  ) {}

  async resume(size: number): Promise<void> {
    await this.streamClosed;
    if (this.done || this.stopped) return;
    if (size >= this.length) {
      this.offset = this.length;
      this.finish();
      return;
    }
    this.offset = size;
    this.open(size);
  }

  pause(): void {
    this.stopped = true;
    if (this.done) return;
    this.generation += 1;
    this.request?.abort();
    this.response?.destroy();
    this.closeStream();
    this.request = null;
    this.response = null;
  }

  cancel(): void {
    this.pause();
    // Windows 上文件句柄未关闭时删除会失败，等写入流真正关闭再清理
    void this.streamClosed
      .then(() => fs.rm(this.partPath, { force: true }))
      .catch(() => {});
  }

  /** 暂停后等待写入流真正关闭，避免继续时按未落盘的偏移续传。 */
  whenClosed(): Promise<void> {
    return this.streamClosed;
  }

  reconnect(): void {
    if (this.done || this.stopped) return;
    this.generation += 1;
    const generation = this.generation;
    this.request?.abort();
    this.response?.destroy();
    this.closeStream();
    this.request = null;
    this.response = null;
    void this.streamClosed.then(() => {
      if (generation !== this.generation || this.done || this.stopped) return;
      return fs
        .stat(this.partPath)
        .then((stat) => this.resume(stat.size))
        .catch(() => this.resume(0));
    });
  }

  private open(size: number): void {
    const generation = ++this.generation;
    const end = this.start + this.length - 1;
    if (this.start + size > end) {
      this.finish();
      return;
    }
    const request = this.createRequest(this.url);
    this.request = request;
    request.setHeader('Range', `bytes=${this.start + size}-${end}`);

    request.on('response', (response) => {
      if (generation !== this.generation) return;
      this.response = response;
      const status = response.statusCode ?? 0;
      if (status === 416) {
        response.destroy();
        if (size >= this.length) this.finish();
        else this.callbacks.onError(new Error('下载失败：HTTP 416'));
        return;
      }
      if (status === 200) {
        response.destroy();
        this.callbacks.onRangeUnsupported();
        return;
      }
      if (status !== 206) {
        response.destroy();
        this.callbacks.onError(new Error(`下载失败：HTTP ${status}`));
        return;
      }
      const contentRange = headerValue(response.headers['content-range']);
      if (contentRange) {
        const range = /bytes\s+(\d+)-(\d+)\/(\d+)/.exec(contentRange);
        if (!range || Number(range[1]) !== this.start + size) {
          response.destroy();
          this.callbacks.onError(new Error('ECONNRESET: 下载范围不匹配'));
          return;
        }
      }

      const stream = createWriteStream(this.partPath, {
        flags: size > 0 ? 'a' : 'w',
      });
      this.stream = stream;
      stream.on('error', (error) => {
        if (generation === this.generation) this.callbacks.onError(error);
      });
      response.on('data', (chunk: Buffer) => {
        if (generation !== this.generation) return;
        this.offset += chunk.length;
        if (!stream.write(chunk)) {
          response.pause?.();
          stream.once('drain', () => response.resume?.());
        }
        this.callbacks.onBytes(chunk.length);
      });
      response.on('end', () => {
        if (generation !== this.generation) return;
        stream.end(() => {
          if (generation !== this.generation) return;
          if (this.offset >= this.length) this.finish();
          else this.callbacks.onError(new Error('ECONNRESET'));
        });
      });
      response.on('error', (error) => {
        if (generation === this.generation) {
          this.callbacks.onError(error ?? new Error('ECONNRESET'));
        }
      });
      response.on('aborted', () => {
        if (generation === this.generation) {
          this.callbacks.onError(new Error('ECONNRESET'));
        }
      });
    });

    request.on('error', (error) => {
      if (generation === this.generation) {
        this.callbacks.onError(error ?? new Error('下载失败'));
      }
    });
    request.end();
  }

  private finish(): void {
    if (this.done || this.stopped) return;
    this.done = true;
    this.callbacks.onDone();
  }

  private closeStream(): void {
    const stream = this.stream;
    if (!stream) return;
    this.stream = null;
    this.streamClosed = new Promise((resolve) => {
      stream.once('close', () => resolve());
      stream.end();
    });
  }
}

export async function joinParts(
  parts: string[],
  target: string,
): Promise<void> {
  const out = createWriteStream(target, { flags: 'w' });
  let writeError: Error | null = null;
  out.on('error', (error) => {
    writeError = error;
  });
  try {
    for (const part of parts) {
      if (writeError) throw writeError;
      await new Promise<void>((resolve, reject) => {
        const input = createReadStream(part);
        input.on('error', reject);
        input.on('end', resolve);
        input.pipe(out, { end: false });
      });
    }
    if (writeError) throw writeError;
    await new Promise<void>((resolve, reject) => {
      out.end(() => resolve());
      out.once('error', reject);
    });
  } catch (error) {
    out.destroy();
    throw error;
  }
}
