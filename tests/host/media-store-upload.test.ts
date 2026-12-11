import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MediaStore } from '../../apps/desktop-host/src/media-store';
import { pngData } from './media-test-data';

let tempDir: string;
let store: MediaStore;

async function beginImage(
  name = '分片.png',
  mime = 'image/png',
): Promise<string> {
  const { uploadId } = await store.importBegin({ kind: 'image', name, mime });
  return uploadId;
}

function uploadsDir(): string {
  return path.join(store.dataDir, '.uploads');
}

beforeEach(async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-media-up-'));
  store = new MediaStore(tempDir, path.join(tempDir, 'notes'));
  await store.init();
});

afterEach(async () => {
  store.close();
  await fs.rm(tempDir, { recursive: true, force: true });
});

describe('media chunked import', () => {
  it('imports from multiple chunks and deduplicates', async () => {
    const bytes = Buffer.from(pngData('chunked import'), 'base64');
    const uploadId = await beginImage();

    const split = Math.ceil(bytes.length / 2);
    await store.importChunk({
      uploadId,
      data: bytes.subarray(0, split).toString('base64'),
    });
    await store.importChunk({
      uploadId,
      data: bytes.subarray(split).toString('base64'),
    });
    const asset = await store.importFinish({ uploadId });

    expect(asset.kind).toBe('image');
    expect(asset.size).toBe(bytes.length);
    expect(asset.sha256).toHaveLength(64);
    const file = path.join(
      store.dataDir,
      decodeURIComponent(asset.url.split('/asset/')[1]),
    );
    expect((await fs.stat(file)).size).toBe(bytes.length);

    // 同样内容再次分片导入应命中查重
    const again = await beginImage('另一份.png');
    await store.importChunk({
      uploadId: again,
      data: bytes.toString('base64'),
    });
    const duplicate = await store.importFinish({ uploadId: again });
    expect(duplicate.id).toBe(asset.id);
    expect(await store.list('image')).toHaveLength(1);
    expect(await fs.readdir(uploadsDir()).catch(() => [])).toEqual([]);
  });

  it('rejects mismatched content and cleans the temp file', async () => {
    const uploadId = await beginImage();
    await store.importChunk({
      uploadId,
      data: Buffer.from('not a png').toString('base64'),
    });

    await expect(store.importFinish({ uploadId })).rejects.toThrow(
      '文件内容与声明类型不匹配',
    );
    expect(await store.list('image')).toHaveLength(0);
    expect(await fs.readdir(uploadsDir()).catch(() => [])).toEqual([]);
  });

  it('aborts an upload and removes its temp file', async () => {
    const uploadId = await beginImage();
    await store.importChunk({
      uploadId,
      data: Buffer.from(pngData('aborted'), 'base64').toString('base64'),
    });
    expect(await fs.readdir(uploadsDir())).toHaveLength(1);

    await store.importAbort({ uploadId });
    expect(await fs.readdir(uploadsDir()).catch(() => [])).toEqual([]);
    await expect(store.importFinish({ uploadId })).rejects.toThrow(
      '导入会话不存在',
    );
    // 重复取消不报错
    await expect(store.importAbort({ uploadId })).resolves.toBeUndefined();
  });

  it('deduplicates when two uploads finish concurrently', async () => {
    const bytes = Buffer.from(pngData('concurrent'), 'base64');
    const data = bytes.toString('base64');
    const first = await beginImage('一.png');
    const second = await beginImage('二.png');
    await store.importChunk({ uploadId: first, data });
    await store.importChunk({ uploadId: second, data });

    const [a, b] = await Promise.all([
      store.importFinish({ uploadId: first }),
      store.importFinish({ uploadId: second }),
    ]);
    expect(a.id).toBe(b.id);
    expect(await store.list('image')).toHaveLength(1);
    expect(await fs.readdir(uploadsDir()).catch(() => [])).toEqual([]);
  });

  it('rejects an empty file and cleans up', async () => {
    const uploadId = await beginImage();
    await expect(store.importFinish({ uploadId })).rejects.toThrow(
      '媒体内容为空',
    );
    expect(await fs.readdir(uploadsDir()).catch(() => [])).toEqual([]);
  });

  it('aborts the session when a chunk is too large', async () => {
    const uploadId = await beginImage();
    const oversized = Buffer.alloc(4 * 1024 * 1024 + 1).toString('base64');
    await expect(
      store.importChunk({ uploadId, data: oversized }),
    ).rejects.toThrow('导入分片过大');
    await expect(store.importFinish({ uploadId })).rejects.toThrow(
      '导入会话不存在',
    );
    expect(await fs.readdir(uploadsDir()).catch(() => [])).toEqual([]);
  });

  it('rejects new chunks after finish', async () => {
    const uploadId = await beginImage();
    await store.importChunk({
      uploadId,
      data: Buffer.from(pngData('closed'), 'base64').toString('base64'),
    });
    await store.importFinish({ uploadId });
    await expect(
      store.importChunk({ uploadId, data: 'YQ==' }),
    ).rejects.toThrow('导入会话不存在');
  });

  it('limits concurrent upload sessions', async () => {
    const ids: string[] = [];
    for (let index = 0; index < 4; index += 1) {
      ids.push(await beginImage(`并发-${index}.png`));
    }
    await expect(beginImage('超额.png')).rejects.toThrow(
      '同时进行的导入过多',
    );
    for (const id of ids) await store.importAbort({ uploadId: id });
  });

  it('drops unfinished uploads when the app restarts', async () => {
    const uploadId = await beginImage();
    await store.importChunk({
      uploadId,
      data: Buffer.from(pngData('restart'), 'base64').toString('base64'),
    });
    store.close();

    const reopened = new MediaStore(tempDir, path.join(tempDir, 'notes'));
    try {
      await reopened.init();
      expect(await fs.readdir(uploadsDir()).catch(() => [])).toEqual([]);
    } finally {
      reopened.close();
    }
  });
});
