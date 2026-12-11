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
import {
  HttpUpdateDownloader,
  cleanupStaleDownloads,
  type HttpRequestLike,
} from '../../apps/desktop/src/main/update/update-http-downloader';
import {
  describeUpdateError,
  type DownloadDescriptor,
  type UpdateDownloaderHandlers,
  type UpdateProgressLike,
} from '../../apps/desktop/src/main/update/update-types';

const nodeRequestFactory = (url: string): HttpRequestLike =>
  nodeHttpRequest(new URL(url)) as unknown as HttpRequestLike;

function sha512(data: Buffer): string {
  return createHash('sha512').update(data).digest('base64');
}

async function sendSlow(
  res: ServerResponse,
  data: Buffer,
  start: number,
): Promise<void> {
  const chunk = 4096;
  for (let offset = start; offset < data.length; offset += chunk) {
    if (res.destroyed) return;
    res.write(data.subarray(offset, Math.min(offset + chunk, data.length)));
    await new Promise((resolve) => setTimeout(resolve, 3));
  }
  res.end();
}

async function sendTrickle(
  res: ServerResponse,
  data: Buffer,
  start: number,
): Promise<void> {
  const chunk = 128;
  for (let offset = start; offset < data.length; offset += chunk) {
    if (res.destroyed) return;
    res.write(data.subarray(offset, Math.min(offset + chunk, data.length)));
    await new Promise((resolve) => setTimeout(resolve, 20));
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
  options: {
    ignoreRange?: boolean;
    slow?: boolean;
    trickle?: boolean;
    failStatus?: number;
  } = {},
): Promise<RangeServer> {
  const rangeStarts: number[] = [];
  const server = createServer((req, res) => {
    if (options.failStatus) {
      res.writeHead(options.failStatus);
      res.end('error');
      return;
    }
    const range = req.headers.range;
    const supportsRange = range !== undefined && !options.ignoreRange;
    let start = 0;
    if (supportsRange) {
      start = Number(/bytes=(\d+)-/.exec(range)?.[1] ?? 0);
      if (start >= data.length) {
        res.writeHead(416, { 'Content-Range': `bytes */${data.length}` });
        res.end();
        return;
      }
    } else if (range) {
      rangeStarts.push(0);
    }
    if (supportsRange) rangeStarts.push(start);
    const headers: Record<string, string | number> = {
      'Content-Length': data.length - start,
      'Content-Type': 'application/octet-stream',
    };
    if (supportsRange) {
      headers['Content-Range'] = `bytes ${start}-${data.length - 1}/${data.length}`;
    }
    res.writeHead(supportsRange ? 206 : 200, headers);
    if (options.trickle) {
      void sendTrickle(res, data, start);
    } else if (options.slow) {
      void sendSlow(res, data, start);
    } else {
      res.end(data.subarray(start));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}/Setup.exe`,
    rangeStarts,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function download(
  downloader: HttpUpdateDownloader,
  descriptor: DownloadDescriptor,
  onProgress?: (progress: UpdateProgressLike) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const handlers: UpdateDownloaderHandlers = {
      onProgress: (progress) => onProgress?.(progress),
      onDone: resolve,
      onError: reject,
    };
    downloader.start(descriptor, handlers);
  });
}

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 2000,
): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timeout');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

const servers: RangeServer[] = [];
async function makeServer(
  data: Buffer,
  options?: {
    ignoreRange?: boolean;
    slow?: boolean;
    trickle?: boolean;
    failStatus?: number;
  },
): Promise<RangeServer> {
  const server = await startServer(data, options);
  servers.push(server);
  return server;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

async function tempCache(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'update-dl-'));
}

describe('HttpUpdateDownloader', () => {
  it('downloads a file and verifies its sha512', async () => {
    const data = randomBytes(64 * 1024);
    const server = await makeServer(data);
    const cacheDir = await tempCache();
    const downloader = new HttpUpdateDownloader(cacheDir, nodeRequestFactory);
    const progresses: UpdateProgressLike[] = [];

    const filePath = await download(
      downloader,
      {
        url: server.url,
        fileName: 'Setup.exe',
        size: data.length,
        sha512: sha512(data),
      },
      (progress) => progresses.push(progress),
    );

    expect(filePath).toBe(path.join(cacheDir, 'Setup.exe'));
    expect((await fs.readFile(filePath)).equals(data)).toBe(true);
    expect(progresses.at(-1)?.percent).toBe(100);
    await expect(fs.access(`${filePath}.part`)).rejects.toThrow();
  });

  it('pauses and resumes from the partial offset', async () => {
    const data = randomBytes(96 * 1024);
    const server = await makeServer(data, { slow: true });
    const cacheDir = await tempCache();
    const downloader = new HttpUpdateDownloader(cacheDir, nodeRequestFactory);
    const descriptor: DownloadDescriptor = {
      url: server.url,
      fileName: 'Setup.exe',
      size: data.length,
      sha512: sha512(data),
    };

    let progressCount = 0;
    const pending = download(downloader, descriptor, () => {
      progressCount += 1;
    });
    await waitFor(() => progressCount > 0);
    downloader.pause();
    await new Promise((resolve) => setTimeout(resolve, 40));

    const partPath = path.join(cacheDir, 'Setup.exe.part');
    const partSize = (await fs.stat(partPath)).size;
    expect(partSize).toBeGreaterThan(0);
    expect(partSize).toBeLessThan(data.length);

    const resumed = await download(downloader, descriptor);
    expect(server.rangeStarts).toContain(partSize);
    expect((await fs.readFile(resumed)).equals(data)).toBe(true);
    pending.catch(() => {});
  });

  it('continues immediately after pause without duplicating bytes', async () => {
    const data = randomBytes(96 * 1024);
    const server = await makeServer(data, { slow: true });
    const cacheDir = await tempCache();
    const downloader = new HttpUpdateDownloader(cacheDir, nodeRequestFactory);
    const descriptor: DownloadDescriptor = {
      url: server.url,
      fileName: 'Setup.exe',
      size: data.length,
      sha512: sha512(data),
    };

    let progressCount = 0;
    const pending = download(downloader, descriptor, () => {
      progressCount += 1;
    });
    await waitFor(() => progressCount > 0);
    downloader.pause();

    // 不等待落盘，立刻继续；begin 必须等写入流关闭后按真实偏移续传
    const resumed = await download(downloader, descriptor);
    expect((await fs.readFile(resumed)).equals(data)).toBe(true);
    pending.catch(() => {});
  });

  it('reports cache directory errors', async () => {
    const data = randomBytes(8 * 1024);
    const server = await makeServer(data);
    const cacheDir = path.join(await tempCache(), 'not-a-dir');
    await fs.writeFile(cacheDir, 'x');
    const downloader = new HttpUpdateDownloader(cacheDir, nodeRequestFactory);

    await expect(
      download(downloader, {
        url: server.url,
        fileName: 'Setup.exe',
        size: data.length,
        sha512: sha512(data),
      }),
    ).rejects.toThrow();
  });

  it('cancels a download and removes the partial file', async () => {
    const data = randomBytes(64 * 1024);
    const server = await makeServer(data, { slow: true });
    const cacheDir = await tempCache();
    const downloader = new HttpUpdateDownloader(cacheDir, nodeRequestFactory);
    const descriptor: DownloadDescriptor = {
      url: server.url,
      fileName: 'Setup.exe',
      size: data.length,
      sha512: sha512(data),
    };

    downloader.start(descriptor, {
      onProgress: () => {},
      onDone: () => {},
      onError: () => {},
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    downloader.cancel();

    // 取消后的清理是异步的（要等写入流关闭），轮询等待而不是固定睡眠
    let removed = false;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        await fs.access(path.join(cacheDir, 'Setup.exe.part'));
      } catch {
        removed = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(removed).toBe(true);
  });

  it('rejects a checksum mismatch and removes the partial file', async () => {
    const data = randomBytes(32 * 1024);
    const server = await makeServer(data);
    const cacheDir = await tempCache();
    const downloader = new HttpUpdateDownloader(cacheDir, nodeRequestFactory);

    await expect(
      download(downloader, {
        url: server.url,
        fileName: 'Setup.exe',
        size: data.length,
        sha512: sha512(Buffer.from('other')),
      }),
    ).rejects.toThrow(/校验/);

    await expect(fs.access(path.join(cacheDir, 'Setup.exe.part'))).rejects.toThrow();
  });

  it('restarts when the server ignores the range header', async () => {
    const data = randomBytes(48 * 1024);
    const server = await makeServer(data, { ignoreRange: true });
    const cacheDir = await tempCache();
    await fs.writeFile(path.join(cacheDir, 'Setup.exe.part'), randomBytes(1024));
    const downloader = new HttpUpdateDownloader(cacheDir, nodeRequestFactory);

    const filePath = await download(downloader, {
      url: server.url,
      fileName: 'Setup.exe',
      size: data.length,
      sha512: sha512(data),
    });

    expect((await fs.readFile(filePath)).equals(data)).toBe(true);
  });

  it('verifies an already complete partial file when the range is unsatisfiable', async () => {
    const data = randomBytes(16 * 1024);
    const server = await makeServer(data);
    const cacheDir = await tempCache();
    await fs.writeFile(path.join(cacheDir, 'Setup.exe.part'), data);
    const downloader = new HttpUpdateDownloader(cacheDir, nodeRequestFactory);

    const filePath = await download(downloader, {
      url: server.url,
      fileName: 'Setup.exe',
      sha512: sha512(data),
    });

    expect((await fs.readFile(filePath)).equals(data)).toBe(true);
  });

  it('reconnects once when the transfer stays below the low-speed threshold', async () => {
    const data = randomBytes(8 * 1024);
    const server = await makeServer(data, { trickle: true });
    const cacheDir = await tempCache();
    const notices: Array<string | undefined> = [];
    const downloader = new HttpUpdateDownloader(
      cacheDir,
      nodeRequestFactory,
      Date.now,
      { lowSpeedBps: 10_000, lowSpeedMs: 40, maxSlowReconnects: 1 },
    );

    const filePath = await new Promise<string>((resolve, reject) => {
      downloader.start(
        {
          url: server.url,
          fileName: 'Setup.exe',
          size: data.length,
          sha512: sha512(data),
        },
        {
          onProgress: () => {},
          onNotice: (message) => notices.push(message),
          onDone: resolve,
          onError: reject,
        },
      );
    });

    expect(server.rangeStarts).toHaveLength(1);
    expect(notices.some((message) => message?.includes('网络较慢'))).toBe(true);
    expect((await fs.readFile(filePath)).equals(data)).toBe(true);
  }, 15_000);

  it('downloads through a mirror prefix', async () => {
    const data = randomBytes(8 * 1024);
    const server = await makeServer(data);
    const cacheDir = await tempCache();
    const prefix = `${new URL(server.url).origin}/mirror/`;
    const downloader = new HttpUpdateDownloader(cacheDir, nodeRequestFactory);

    const filePath = await new Promise<string>((resolve, reject) => {
      downloader.start(
        {
          url: 'https://example.invalid/Setup.exe',
          fileName: 'Setup.exe',
          size: data.length,
          sha512: sha512(data),
        },
        { onProgress: () => {}, onDone: resolve, onError: reject },
        { mirror: prefix },
      );
    });

    expect((await fs.readFile(filePath)).equals(data)).toBe(true);
  });

  it('reports HTTP errors with readable messages', async () => {
    const server = await makeServer(Buffer.alloc(0), { failStatus: 500 });
    const cacheDir = await tempCache();
    const downloader = new HttpUpdateDownloader(cacheDir, nodeRequestFactory);

    const error = await new Promise<unknown>((resolve) => {
      downloader.start(
        { url: server.url, fileName: 'Setup.exe', sha512: 'x' },
        {
          onProgress: () => {},
          onDone: () => resolve(null),
          onError: resolve,
        },
      );
    });

    expect(describeUpdateError(error)).toContain('服务器暂时不可用');
    expect(describeUpdateError(new Error('下载失败：HTTP 404'))).toContain(
      '下载地址不可用',
    );
  });

  it('removes stale partial files and old installers only', async () => {
    const cacheDir = await tempCache();
    const stale = path.join(cacheDir, 'old.part');
    const fresh = path.join(cacheDir, 'new.part');
    const oldInstaller = path.join(cacheDir, 'old.exe');
    const newInstaller = path.join(cacheDir, 'new.exe');
    for (const [file, content] of [
      [stale, 'old'],
      [fresh, 'new'],
      [oldInstaller, 'old'],
      [newInstaller, 'new'],
    ]) {
      await fs.writeFile(file, content);
    }
    const past = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    await fs.utimes(stale, past, past);
    await fs.utimes(oldInstaller, past, past);

    await cleanupStaleDownloads(cacheDir, 7 * 24 * 60 * 60 * 1000);

    await expect(fs.access(stale)).rejects.toThrow();
    await expect(fs.access(oldInstaller)).rejects.toThrow();
    await fs.access(fresh);
    await fs.access(newInstaller);
  });
});
