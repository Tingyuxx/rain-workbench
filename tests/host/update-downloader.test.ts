import { createHash, randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { createServer, request as nodeHttpRequest } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AdaptiveUpdateDownloader } from '../../apps/desktop/src/main/update/update-downloader';
import type { HttpRequestLike } from '../../apps/desktop/src/main/update/update-http-downloader';
import type { DownloadDescriptor } from '../../apps/desktop/src/main/update/update-types';

const nodeRequestFactory = (url: string): HttpRequestLike =>
  nodeHttpRequest(new URL(url)) as unknown as HttpRequestLike;

function sha512(data: Buffer): string {
  return createHash('sha512').update(data).digest('base64');
}

const servers: Array<{
  url: string;
  rangeStarts: number[];
  close: () => Promise<void>;
}> = [];

async function makeServer(data: Buffer) {
  const rangeStarts: number[] = [];
  const server = createServer((req, res) => {
    const range = req.headers.range;
    if (!range) {
      res.writeHead(200, { 'Content-Length': data.length });
      res.end(data);
      return;
    }
    const match = /bytes=(\d+)-(?:(\d+))?/.exec(range);
    const start = Number(match?.[1] ?? 0);
    const end = match?.[2] ? Number(match[2]) : data.length - 1;
    rangeStarts.push(start);
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${data.length}`,
      'Content-Length': end - start + 1,
    });
    res.end(data.subarray(start, end + 1));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const entry = {
    url: `http://127.0.0.1:${port}/Setup.exe`,
    rangeStarts,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
  servers.push(entry);
  return entry;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

async function tempCache(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'update-adaptive-'));
}

function run(
  downloader: AdaptiveUpdateDownloader,
  descriptor: DownloadDescriptor,
  segments: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    downloader.start(
      descriptor,
      { onProgress: () => {}, onDone: resolve, onError: reject },
      { segments },
    );
  });
}

describe('AdaptiveUpdateDownloader', () => {
  it('uses parallel ranges when segments are enabled', async () => {
    const data = randomBytes(32 * 1024);
    const server = await makeServer(data);
    const cacheDir = await tempCache();
    const downloader = new AdaptiveUpdateDownloader(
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

    expect(server.rangeStarts).toHaveLength(4);
    expect((await fs.readFile(filePath)).equals(data)).toBe(true);
  });

  it('uses a single request when segments are disabled', async () => {
    const data = randomBytes(16 * 1024);
    const server = await makeServer(data);
    const cacheDir = await tempCache();
    const downloader = new AdaptiveUpdateDownloader(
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
      1,
    );

    expect(server.rangeStarts).toHaveLength(0);
    expect((await fs.readFile(filePath)).equals(data)).toBe(true);
  });

  it('keeps a legacy single partial file instead of restarting with segments', async () => {
    const data = randomBytes(24 * 1024);
    const server = await makeServer(data);
    const cacheDir = await tempCache();
    const prefix = data.subarray(0, 4096);
    await fs.writeFile(path.join(cacheDir, 'Setup.exe.part'), prefix);
    const downloader = new AdaptiveUpdateDownloader(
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

    expect(server.rangeStarts).toEqual([4096]);
    expect((await fs.readFile(filePath)).equals(data)).toBe(true);
  });
});
