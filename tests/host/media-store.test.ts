import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MediaStore } from '../../apps/desktop-host/src/media-store';

const pngBase64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';

let tempDir: string;
let store: MediaStore;

beforeEach(async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-media-'));
  store = new MediaStore(tempDir);
  await store.init();
});

afterEach(async () => {
  store.close();
  await fs.rm(tempDir, { recursive: true, force: true });
});

describe('media store', () => {
  it('imports an image, writes a file and lists it', async () => {
    const asset = await store.import({
      kind: 'image',
      name: '截图 2026.png',
      mime: 'image/png',
      data: pngBase64,
    });

    expect(asset.kind).toBe('image');
    expect(asset.title).toBe('截图 2026');
    expect(asset.url).toMatch(/^workbench-media:\/\/asset\/images\//);
    expect((await fs.stat(path.join(store.dataDir, decodeURIComponent(asset.url.split('/asset/')[1])))).isFile()).toBe(true);

    const list = await store.list('image');
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe(asset.id);
  });

  it('deduplicates identical content', async () => {
    const first = await store.import({
      kind: 'image',
      name: 'a.png',
      mime: 'image/png',
      data: pngBase64,
    });
    const second = await store.import({
      kind: 'image',
      name: 'b.png',
      mime: 'image/png',
      data: pngBase64,
    });

    expect(second.id).toBe(first.id);
    expect(await store.list()).toHaveLength(1);
  });

  it('keeps image and video libraries separate', async () => {
    await store.import({
      kind: 'image',
      name: 'a.png',
      mime: 'image/png',
      data: pngBase64,
    });
    const video = await store.import({
      kind: 'video',
      name: '片段.mp4',
      mime: 'video/mp4',
      data: Buffer.from('fake video').toString('base64'),
    });

    expect((await store.list('image')).map((item) => item.kind)).toEqual([
      'image',
    ]);
    expect((await store.list('video')).map((item) => item.id)).toEqual([
      video.id,
    ]);
    expect(video.url).toMatch(/^workbench-media:\/\/asset\/videos\//);
  });

  it('rejects unsupported or mismatched mime types', async () => {
    await expect(
      store.import({
        kind: 'image',
        name: 'a.txt',
        mime: 'text/plain',
        data: pngBase64,
      }),
    ).rejects.toThrow('不支持的媒体类型');

    await expect(
      store.import({
        kind: 'image',
        name: 'a.mp4',
        mime: 'video/mp4',
        data: pngBase64,
      }),
    ).rejects.toThrow('媒体类型与分类不匹配');
  });

  it('deletes the row and file', async () => {
    const asset = await store.import({
      kind: 'image',
      name: 'a.png',
      mime: 'image/png',
      data: pngBase64,
    });
    const file = path.join(store.dataDir, decodeURIComponent(asset.url.split('/asset/')[1]));

    await store.delete(asset.id);

    expect(await store.list()).toEqual([]);
    await expect(fs.stat(file)).rejects.toThrow();
  });
});
