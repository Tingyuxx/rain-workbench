import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MediaStore } from '../../apps/desktop-host/src/media-store';
import { batchMedia } from '../../apps/desktop-host/src/media-batch';
import { pngData } from './media-test-data';

let tempDir: string;
let notesDir: string;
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
    data: pngData(name),
  };
}

beforeEach(async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-batch-'));
  notesDir = path.join(tempDir, 'notes');
  store = new MediaStore(tempDir, notesDir);
  await store.init();
  await fs.mkdir(notesDir, { recursive: true });
});

afterEach(async () => {
  store.close();
  await fs.rm(tempDir, { recursive: true, force: true });
});

describe('media batch', () => {
  it('adds a tag to all selected assets and dedupes ids', async () => {
    const a = await store.import(fakeImage('a.png'));
    const b = await store.import(fakeImage('b.png'));

    const result = await batchMedia(store, {
      ids: [a.id, b.id, a.id],
      action: 'addTag',
      tag: '旅行',
    });

    expect(result.updated).toBe(2);
    expect(result.blocked).toEqual([]);
    const list = await store.list();
    expect(list.map((item) => item.tags)).toEqual([['旅行'], ['旅行']]);
  });

  it('adds tags without duplicating or overwriting existing ones', async () => {
    const a = await store.import(fakeImage('a.png'));
    await store.update({ id: a.id, tags: ['风景'] });

    await batchMedia(store, {
      ids: [a.id],
      action: 'addTag',
      tag: '风景',
    });
    const same = await batchMedia(store, {
      ids: [a.id],
      action: 'addTag',
      tag: '风景',
    });

    expect(same.updated).toBe(0);
    expect((await store.list())[0].tags).toEqual(['风景']);
  });

  it('removes a tag from selected assets', async () => {
    const a = await store.import(fakeImage('a.png'));
    await store.update({ id: a.id, tags: ['旧标签', '保留'] });

    const result = await batchMedia(store, {
      ids: [a.id],
      action: 'removeTag',
      tag: '旧标签',
    });

    expect(result.updated).toBe(1);
    expect((await store.list())[0].tags).toEqual(['保留']);
  });

  it('favorites and unfavorites assets', async () => {
    const a = await store.import(fakeImage('a.png'));
    const b = await store.import(fakeImage('b.png'));

    await batchMedia(store, { ids: [a.id, b.id], action: 'favorite' });
    expect((await store.list()).every((item) => item.favorite)).toBe(true);

    await batchMedia(store, { ids: [a.id], action: 'unfavorite' });
    const list = await store.list();
    expect(list.find((item) => item.id === a.id)?.favorite).toBe(false);
    expect(list.find((item) => item.id === b.id)?.favorite).toBe(true);
  });

  it('blocks deleting assets referenced by notes unless forced', async () => {
    const a = await store.import(fakeImage('a.png'));
    await fs.writeFile(
      path.join(notesDir, 'note-1.md'),
      `---\ntitle: 引用笔记\n---\n![图](${a.url})\n`,
      'utf8',
    );

    const blocked = await batchMedia(store, {
      ids: [a.id],
      action: 'delete',
    });
    expect(blocked.updated).toBe(0);
    expect(blocked.blocked).toEqual([{ id: a.id, notes: 1 }]);
    expect(await store.list()).toHaveLength(1);

    const forced = await batchMedia(store, {
      ids: [a.id],
      action: 'delete',
      force: true,
    });
    expect(forced.updated).toBe(1);
    expect(await store.list()).toHaveLength(0);
  });

  it('deletes unreferenced assets and skips unknown ids', async () => {
    const a = await store.import(fakeImage('a.png'));

    const result = await batchMedia(store, {
      ids: [a.id, 'missing-id'],
      action: 'delete',
    });

    expect(result.updated).toBe(1);
    expect(await store.list()).toHaveLength(0);
  });

  it('rejects tag actions without a tag', async () => {
    const a = await store.import(fakeImage('a.png'));
    await expect(
      batchMedia(store, { ids: [a.id], action: 'addTag' }),
    ).rejects.toThrow('缺少标签');
  });
});
