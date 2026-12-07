import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MediaStore } from '../../apps/desktop-host/src/media-store';
import { manageTags } from '../../apps/desktop-host/src/media-tags';

let tempDir: string;
let store: MediaStore;

function fakeImage(name: string): {
  kind: 'image';
  name: string;
  mime: string;
  data: string;
} {
  return {
    kind: 'image',
    name,
    mime: 'image/png',
    data: Buffer.from(`content-${name}`).toString('base64'),
  };
}

beforeEach(async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-tags-'));
  store = new MediaStore(tempDir, path.join(tempDir, 'notes'));
  await store.init();
});

afterEach(async () => {
  store.close();
  await fs.rm(tempDir, { recursive: true, force: true });
});

describe('media tags', () => {
  it('summarizes tag counts sorted by frequency', async () => {
    const a = await store.import(fakeImage('a.png'));
    const b = await store.import(fakeImage('b.png'));
    const c = await store.import(fakeImage('c.png'));
    await store.update({ id: a.id, tags: ['风景', '旅行'] });
    await store.update({ id: b.id, tags: ['风景'] });
    await store.update({ id: c.id, tags: ['人物'] });

    const result = await manageTags(store, { action: 'summary' });

    expect(result).toEqual({
      tags: [
        { tag: '风景', count: 2 },
        { tag: '旅行', count: 1 },
        { tag: '人物', count: 1 },
      ],
    });
  });

  it('renames a tag across assets and merges duplicates', async () => {
    const a = await store.import(fakeImage('a.png'));
    const b = await store.import(fakeImage('b.png'));
    await store.update({ id: a.id, tags: ['旧名', '通用'] });
    await store.update({ id: b.id, tags: ['旧名'] });

    const result = await manageTags(store, {
      action: 'rename',
      from: '旧名',
      to: '通用',
    });

    expect(result).toEqual({ updated: 2 });
    const list = await store.list();
    expect(list.find((item) => item.id === a.id)?.tags).toEqual(['通用']);
    expect(list.find((item) => item.id === b.id)?.tags).toEqual(['通用']);
  });

  it('returns zero when renaming a tag to itself', async () => {
    const a = await store.import(fakeImage('a.png'));
    await store.update({ id: a.id, tags: ['风景'] });

    const result = await manageTags(store, {
      action: 'rename',
      from: '风景',
      to: '风景',
    });

    expect(result).toEqual({ updated: 0 });
  });

  it('deletes a tag from all assets', async () => {
    const a = await store.import(fakeImage('a.png'));
    const b = await store.import(fakeImage('b.png'));
    await store.update({ id: a.id, tags: ['待删', '保留'] });
    await store.update({ id: b.id, tags: ['待删'] });

    const result = await manageTags(store, { action: 'delete', tag: '待删' });

    expect(result).toEqual({ updated: 2 });
    const list = await store.list();
    expect(list.find((item) => item.id === a.id)?.tags).toEqual(['保留']);
    expect(list.find((item) => item.id === b.id)?.tags).toEqual([]);
  });

  it('only touches tags of the requested kind', async () => {
    const image = await store.import(fakeImage('a.png'));
    const video = await store.import({
      kind: 'video',
      name: 'v.mp4',
      mime: 'video/mp4',
      data: Buffer.from('video-content').toString('base64'),
    });
    await store.update({ id: image.id, tags: ['图片标签'] });
    await store.update({ id: video.id, tags: ['视频标签'] });

    const summary = await manageTags(store, {
      action: 'summary',
      kind: 'image',
    });
    expect(summary).toEqual({ tags: [{ tag: '图片标签', count: 1 }] });

    const renamed = await manageTags(store, {
      action: 'rename',
      kind: 'image',
      from: '图片标签',
      to: '改名',
    });
    expect(renamed).toEqual({ updated: 1 });
    const list = await store.list();
    expect(list.find((item) => item.id === image.id)?.tags).toEqual(['改名']);
    expect(list.find((item) => item.id === video.id)?.tags).toEqual([
      '视频标签',
    ]);
  });

  it('rejects rename and delete without required fields', async () => {
    await expect(
      manageTags(store, { action: 'rename', from: '风景' }),
    ).rejects.toThrow('缺少标签');
    await expect(manageTags(store, { action: 'delete' })).rejects.toThrow(
      '缺少标签',
    );
  });
});
