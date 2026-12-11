import { createHash, randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import {
  createServer,
  request as nodeHttpRequest,
  type ServerResponse,
} from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SegmentedHttpDownloader } from '../../apps/desktop/src/main/update/update-http-segments';
import type {
  DownloadDescriptor,
  UpdateDownloaderHandlers,
  UpdateProgressLike,
} from '../../apps/desktop/src/main/update/update-types';
import type { HttpRequestLike } from '../../apps/desktop/src/main/update/update-http-downloader';

const nodeRequestFactory = (url: string): HttpRequestLike =>
  nodeHttpRequest(new URL(url)) as unknown as HttpRequestLike;

function sha512(data: Buffer): string {
  return createHash('sha512').update(data).digest('base64');
}

async function sendSlow(
  res: ServerResponse,
  data: Buffer,
  start: number,
  end: number,
): Promise<void> {
  const chunk = 512;
  for (let offset = start; offset <= end; offset += chunk) {
    if (res.destroyed) return;
    res.write(data.subarray(offset, Math.min(offset + chunk, end + 1)));
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  res.end();
}

interface RangeServer {
  url: string;
  rangeStarts: number[];
  close: () => Promise<void>;
}

async function startServer(
  data: Buffer,
  options: { ignoreRange?: boolean; slow?: boolean } = {},
): Promise<RangeServer> {
  const rangeStarts: number[] = [];
  const server = createServer((req, res) => {
    const range = req.headers.range;
    if (!range) {
      res.writeHead(200, { 'Content-Length': data.length });
      res.end(data);
      return;
    }
    const match = /bytes=(\d+)-(\d+)/.exec(range);
    const start = Number(match?.[1] ?? 0);
    const end = Number(match?.[2] ?? data.length - 1);
    if (options.ignoreRange) {
      res.writeHead(200, { 'Content-Length': data.length });
      res.end(data);
      return;
    }
    rangeStarts.push(start);
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${data.length}`,
      'Content-Length': end - start + 1,
    });
    if (options.slow) {
      void sendSlow(res, data, start, end);
    } else {
      res.end(data.subarray(start, end + 1));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}/Setup.exe`,
    rangeStarts,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

const servers: RangeServer[] = [];
async function makeServer(
  data: Buffer,
  options?: { ignoreRange?: boolean; slow?: boolean },
): Promise<RangeServer> {
  const server = await startServer(data, options);
  servers.push(server);
  return server;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

async function tempCache(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'update-seg-'));
}

function run(
  downloader: SegmentedHttpDownloader,
  descriptor: DownloadDescriptor,
  segments: number,
  onProgress?: (progress: UpdateProgressLike) => void,
  onNotice?: (message?: string) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const handlers: UpdateDownloaderHandlers = {
      onProgress: (progress) => onProgress?.(progress),
      onNotice,
      onDone: resolve,
      onError: reject,
    };
    downloader.start(descriptor, handlers, { segments });
  });
}

describe('SegmentedHttpDownloader', () => {
  it('downloads four ranges and joins them in order', async () => {
    const data = randomBytes(10001);
    const server = await makeServer(data);
    const cacheDir = await tempCache();
    const downloader = new SegmentedHttpDownloader(
      cacheDir,
      nodeRequestFactory,
    );

    const filePath = await run(
      downloader,
      {
        url: server.url,
        fileName: 'Setup.exe',
        size: data.length,
        sha512: sha512(data),
      },
      4,
    );

    expect(server.rangeStarts.sort((a, b) => a - b)).toEqual([
      0,
      2501,
      5002,
      7503,
    ]);
    expect((await fs.readFile(filePath)).equals(data)).toBe(true);
    const leftovers = (await fs.readdir(cacheDir)).filter((name) =>
      name.includes('.part'),
    );
    expect(leftovers).toEqual([]);
  });

  it('pauses and resumes from per-segment partial files', async () => {
    const data = randomBytes(32 * 1024);
    const server = await makeServer(data, { slow: true });
    const cacheDir = await tempCache();
    const downloader = new SegmentedHttpDownloader(
      cacheDir,
      nodeRequestFactory,
    );
    const descriptor: DownloadDescriptor = {
      url: server.url,
      fileName: 'Setup.exe',
      size: data.length,
      sha512: sha512(data),
    };

    const pending = run(downloader, descriptor, 4);
    await new Promise((resolve) => setTimeout(resolve, 150));
    downloader.pause();
    await new Promise((resolve) => setTimeout(resolve, 40));

    const parts = (await fs.readdir(cacheDir)).filter((name) =>
      name.includes('.part.'),
    );
    expect(parts.length).toBeGreaterThan(0);

    const filePath = await run(downloader, descriptor, 4);
    expect((await fs.readFile(filePath)).equals(data)).toBe(true);
    pending.catch(() => {});
  });

  it('starts fresh segments when the segment count changes', async () => {
    const data = randomBytes(32 * 1024);
    const server = await makeServer(data, { slow: true });
    const cacheDir = await tempCache();
    const downloader = new SegmentedHttpDownloader(
      cacheDir,
      nodeRequestFactory,
    );
    const descriptor: DownloadDescriptor = {
      url: server.url,
      fileName: 'Setup.exe',
      size: data.length,
      sha512: sha512(data),
    };

    const pending = run(downloader, descriptor, 4);
    await new Promise((resolve) => setTimeout(resolve, 150));
    downloader.pause();
    await new Promise((resolve) => setTimeout(resolve, 40));

    const filePath = await run(downloader, descriptor, 2);
    expect((await fs.readFile(filePath)).equals(data)).toBe(true);
    pending.catch(() => {});
  }, 10_000);

  it('falls back to a single connection when the server ignores ranges', async () => {
    const data = randomBytes(32 * 1024);
    const server = await makeServer(data, { ignoreRange: true });
    const cacheDir = await tempCache();
    const downloader = new SegmentedHttpDownloader(
      cacheDir,
      nodeRequestFactory,
    );
    const notices: Array<string | undefined> = [];

    const filePath = await run(
      downloader,
      {
        url: server.url,
        fileName: 'Setup.exe',
        size: data.length,
        sha512: sha512(data),
      },
      4,
      undefined,
      (message) => notices.push(message),
    );

    expect(notices.some((message) => message?.includes('单连接'))).toBe(true);
    expect((await fs.readFile(filePath)).equals(data)).toBe(true);
  });

  it('cancels every segment and removes partial files', async () => {
    const data = randomBytes(64 * 1024);
    const server = await makeServer(data, { slow: true });
    const cacheDir = await tempCache();
    const downloader = new SegmentedHttpDownloader(
      cacheDir,
      nodeRequestFactory,
    );

    downloader.start(
      {
        url: server.url,
        fileName: 'Setup.exe',
        size: data.length,
        sha512: sha512(data),
      },
      { onProgress: () => {}, onDone: () => {}, onError: () => {} },
      { segments: 4 },
    );
    await new Promise((resolve) => setTimeout(resolve, 40));
    downloader.cancel();

    // 取消后的清理是异步的（要等写入流关闭），轮询等待而不是固定睡眠
    let leftovers: string[] = [];
    for (let attempt = 0; attempt < 100; attempt += 1) {
      leftovers = (await fs.readdir(cacheDir)).filter((name) =>
        name.includes('.part'),
      );
      if (leftovers.length === 0) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(leftovers).toEqual([]);
  });
});
