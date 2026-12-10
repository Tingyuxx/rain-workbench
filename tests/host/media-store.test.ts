import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MediaStore } from '../../apps/desktop-host/src/media-store';
import { mp4Data, pngData } from './media-test-data';

const pngBase64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';

let tempDir: string;
let store: MediaStore;

beforeEach(async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-media-'));
  store = new MediaStore(tempDir, path.join(tempDir, 'notes'));
  await store.init();
  await fs.mkdir(path.join(tempDir, 'notes'), { recursive: true });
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
      data: mp4Data('fake video'),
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

  it('searches and updates tags, title and favorite', async () => {
    const asset = await store.import({
      kind: 'image',
      name: '海边日落.png',
      mime: 'image/png',
      data: pngBase64,
    });

    const updated = await store.update({
      id: asset.id,
      title: '海边',
      tags: ['旅行', '旅行 ', '风景'],
      favorite: true,
    });
    expect(updated.title).toBe('海边');
    expect(updated.tags).toEqual(['旅行', '风景']);
    expect(updated.favorite).toBe(true);

    expect((await store.search({ query: '旅行' })).map((item) => item.id)).toEqual([
      asset.id,
    ]);
    expect((await store.search({ tag: '风景' })).map((item) => item.id)).toEqual([
      asset.id,
    ]);
    expect((await store.search({ favorite: true })).map((item) => item.id)).toEqual([
      asset.id,
    ]);
    expect(await store.search({ query: '不存在' })).toEqual([]);
  });

  it('blocks deleting a media used by notes until forced', async () => {
    const asset = await store.import({
      kind: 'image',
      name: '图.png',
      mime: 'image/png',
      data: pngBase64,
    });
    await fs.writeFile(
      path.join(tempDir, 'notes', 'note-1.md'),
      `---\ntitle: 引用图片\n---\n\n![](${asset.url})`,
      'utf8',
    );

    expect(await store.usage(asset.id)).toEqual([
      { id: 'note-1', title: '引用图片' },
    ]);
    await expect(store.delete(asset.id)).rejects.toThrow('正被 1 篇笔记引用');

    await store.delete(asset.id, true);
    expect(await store.list()).toEqual([]);
  });

  it('collects usage for many assets in one pass', async () => {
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
      // 内容不同，避免被 sha256 去重成同一资产
      data: pngData('another-image'),
    });
    await fs.writeFile(
      path.join(tempDir, 'notes', 'note-a.md'),
      `---\ntitle: 甲\n---\n\n![](${first.url})`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tempDir, 'notes', 'note-b.md'),
      `---\ntitle: 乙\n---\n\n![](${second.url})`,
      'utf8',
    );

    const usage = await store.usageMany([first.id, second.id, 'missing-id']);
    expect(usage.get(first.id)).toEqual([{ id: 'note-a', title: '甲' }]);
    expect(usage.get(second.id)).toEqual([{ id: 'note-b', title: '乙' }]);
    expect(usage.has('missing-id')).toBe(false);

    // 批量删除预先检查过后可跳过内部重复扫描
    await store.delete(first.id, false, true);
    expect((await store.list()).map((item) => item.id)).toEqual([second.id]);
  });

  it('rolls back the whole batch when one update fails', async () => {
    const asset = await store.import({
      kind: 'image',
      name: 'a.png',
      mime: 'image/png',
      data: pngBase64,
    });

    await expect(
      store.updateMany([
        { id: asset.id, tags: ['旅行'] },
        { id: 'missing-id', tags: ['风景'] },
      ]),
    ).rejects.toThrow('媒体不存在');

    expect((await store.list())[0].tags).toEqual([]);
  });

  it('drops rows whose file disappeared and prunes orphan files', async () => {
    const asset = await store.import({
      kind: 'image',
      name: 'a.png',
      mime: 'image/png',
      data: pngBase64,
    });
    const file = path.join(
      store.dataDir,
      decodeURIComponent(asset.url.split('/asset/')[1]),
    );
    await fs.rm(file, { force: true });

    const orphanDir = path.join(store.dataDir, 'images', '2026', '01');
    await fs.mkdir(orphanDir, { recursive: true });
    const orphan = path.join(
      orphanDir,
      '00000000-0000-4000-8000-000000000001-stray.png',
    );
    await fs.writeFile(orphan, pngBase64, 'utf8');
    const keep = path.join(store.dataDir, 'images', 'readme.txt');
    await fs.writeFile(keep, '手动放入', 'utf8');

    const result = await store.reconcile();
    expect(result.removedRows).toBe(1);
    expect(result.removedFiles).toBe(1);
    expect(await store.list()).toEqual([]);
    await expect(fs.stat(orphan)).rejects.toThrow();
    expect((await fs.stat(keep)).isFile()).toBe(true);
  });

  it('deletes many rows and files at once', async () => {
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
      data: pngData('second'),
    });

    expect(await store.deleteMany([first.id, second.id, 'missing-id'])).toBe(2);
    expect(await store.list()).toEqual([]);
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

  it('stores thumbnail and duration on import', async () => {
    const thumb = `data:image/jpeg;base64,${Buffer.from('fake-thumb').toString('base64')}`;
    const asset = await store.import({
      kind: 'video',
      name: '片段.mp4',
      mime: 'video/mp4',
      data: mp4Data('fake video'),
      thumb,
      duration: 2.5,
    });

    expect(asset.thumbUrl).toMatch(
      /^workbench-media:\/\/asset\/thumbs\/videos\/.+\.jpg$/,
    );
    expect(asset.duration).toBe(2.5);
    const relative = decodeURIComponent(asset.thumbUrl!.split('/asset/')[1]);
    expect(
      (await fs.stat(path.join(store.dataDir, relative))).size,
    ).toBeGreaterThan(0);

    const [listed] = await store.list('video');
    expect(listed.thumbUrl).toBe(asset.thumbUrl);
    expect(listed.duration).toBe(2.5);
  });

  it('imports without a thumbnail', async () => {
    const asset = await store.import({
      kind: 'image',
      name: 'a.png',
      mime: 'image/png',
      data: pngBase64,
    });
    expect(asset.thumbUrl).toBeUndefined();
    expect(asset.duration).toBeUndefined();
  });

  it('removes the thumbnail when deleting', async () => {
    const thumb = `data:image/jpeg;base64,${Buffer.from('fake-thumb').toString('base64')}`;
    const asset = await store.import({
      kind: 'image',
      name: 'a.png',
      mime: 'image/png',
      data: pngBase64,
      thumb,
    });
    const relative = decodeURIComponent(asset.thumbUrl!.split('/asset/')[1]);
    const thumbFile = path.join(store.dataDir, relative);
    expect((await fs.stat(thumbFile)).isFile()).toBe(true);

    await store.delete(asset.id);
    await expect(fs.stat(thumbFile)).rejects.toThrow();
  });

  it('migrates a legacy database without thumbnail columns', async () => {
    const legacyDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'workbench-media-legacy-'),
    );
    const legacy = new MediaStore(legacyDir, path.join(legacyDir, 'notes'));
    try {
      const sqlite = process.getBuiltinModule(
        'node:sqlite',
      ) as typeof import('node:sqlite');
      await fs.mkdir(path.join(legacyDir, 'media'), { recursive: true });
      const db = new sqlite.DatabaseSync(
        path.join(legacyDir, 'media', 'media.db'),
      );
      db.exec(`
        CREATE TABLE assets (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          title TEXT NOT NULL,
          original_name TEXT NOT NULL,
          relative_path TEXT NOT NULL UNIQUE,
          mime TEXT NOT NULL,
          size INTEGER NOT NULL,
          sha256 TEXT NOT NULL,
          created TEXT NOT NULL,
          tags TEXT NOT NULL DEFAULT '[]',
          favorite INTEGER NOT NULL DEFAULT 0
        );
      `);
      // 迁移前就存在的旧行，用于验证空列能正确读出
      db.prepare(
        `INSERT INTO assets
          (id, kind, title, original_name, relative_path, mime, size, sha256, created, tags, favorite)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        'legacy-image',
        'image',
        '旧图',
        'old.png',
        'images/2020/01/old.png',
        'image/png',
        1,
        'legacy-sha',
        '2020-01-01T00:00:00.000Z',
        '[]',
        0,
      );
      db.close();

      // 旧数据库行对应的文件应存在，否则启动对账会把它当作无主行清理
      await fs.mkdir(path.join(legacyDir, 'media', 'images', '2020', '01'), {
        recursive: true,
      });
      await fs.writeFile(
        path.join(legacyDir, 'media', 'images', '2020', '01', 'old.png'),
        pngBase64,
        'utf8',
      );

      await legacy.init();
      const legacyRows = await legacy.list('image');
      expect(legacyRows).toHaveLength(1);
      expect(legacyRows[0].thumbUrl).toBeUndefined();
      expect(legacyRows[0].duration).toBeUndefined();

      const thumb = `data:image/jpeg;base64,${Buffer.from('fake-thumb').toString('base64')}`;
      const asset = await legacy.import({
        kind: 'image',
        name: 'a.png',
        mime: 'image/png',
        data: pngBase64,
        thumb,
        duration: 1,
      });
      expect(asset.thumbUrl).toBeDefined();
      expect(asset.duration).toBe(1);
    } finally {
      legacy.close();
      await fs.rm(legacyDir, { recursive: true, force: true });
    }
  });
});
