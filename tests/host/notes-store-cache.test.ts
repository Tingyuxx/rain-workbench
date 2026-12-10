import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotesStore } from '../../apps/desktop-host/src/notes-store';

let tempDir: string;
let store: NotesStore;

beforeEach(async () => {
  tempDir = await fs.mkdtemp(
    path.join(os.tmpdir(), 'workbench-notes-cache-'),
  );
  store = new NotesStore(tempDir);
  await store.init();
});

afterEach(async () => {
  await fs.rm(tempDir, { recursive: true, force: true });
});

describe('notes store cache', () => {
  it('reflects external edits in cached listings', async () => {
    const created = await store.create('缓存原值');
    // 先读一次建立缓存
    expect((await store.list()).map((note) => note.title)).toEqual(['缓存原值']);

    // 外部编辑：内容长度与默认序列化不同，mtime/size 变化应触发重读
    const file = path.join(store.dataDir, `${created.id}.md`);
    await fs.writeFile(file, '---\ntitle: 外部改\n---\n\n外部正文', 'utf8');

    const list = await store.list();
    expect(list).toHaveLength(1);
    expect(list[0].title).toBe('外部改');
    expect((await store.search('外部正文')).map((note) => note.id)).toEqual([
      created.id,
    ]);
  });

  it('picks up newly added files in cached listings', async () => {
    // 先建立空缓存
    await store.list();
    const id = '00000000-0000-4000-8000-0000000000c1';
    await fs.writeFile(
      path.join(store.dataDir, `${id}.md`),
      '---\ntitle: 新增\n---\n\n新增正文',
      'utf8',
    );

    const list = await store.list();
    expect(list.map((note) => note.id)).toEqual([id]);
  });

  it('reflects save and delete immediately in cached listings', async () => {
    const created = await store.create();
    // 预热缓存，确保后续从缓存读取
    await store.list();

    await store.save({
      id: created.id,
      title: '保存后',
      tags: ['工作'],
      body: '新正文',
    });
    const saved = await store.list();
    expect(saved[0]).toMatchObject({ title: '保存后', tags: ['工作'] });

    await store.delete(created.id);
    expect(await store.list()).toEqual([]);
  });

  it('detects same-size external edits via mtime', async () => {
    const created = await store.create('缓存原值');
    // 预热缓存
    await store.list();

    const file = path.join(store.dataDir, `${created.id}.md`);
    const original = await fs.readFile(file, 'utf8');
    // 等长替换：只变内容不变大小，必须靠 mtime 触发重读
    const edited = original.replace('缓存原值', '缓存新值');
    expect(edited.length).toBe(original.length);
    await fs.writeFile(file, edited, 'utf8');
    const future = new Date(Date.now() + 5_000);
    await fs.utimes(file, future, future);

    const list = await store.list();
    expect(list[0].title).toBe('缓存新值');
  });

  it('shares one directory scan across concurrent readers', async () => {
    await store.create('甲');
    await store.create('乙');
    const statSpy = vi.spyOn(fs, 'stat');

    try {
      await Promise.all([store.list(), store.all(), store.search('')]);
      // 两个文件各一次目录 stat + 各一次读取 stat；重复扫描会成倍增长
      expect(statSpy).toHaveBeenCalledTimes(4);
    } finally {
      statSpy.mockRestore();
    }
  });

  it('drops externally deleted files from cache', async () => {
    const created = await store.create('将删除');
    expect(await store.list()).toHaveLength(1);

    await fs.unlink(path.join(store.dataDir, `${created.id}.md`));

    expect(await store.list()).toEqual([]);
  });

  it('reads a single note directly without cache', async () => {
    const created = await store.create('旧标题');
    // 预热缓存
    await store.list();

    const file = path.join(store.dataDir, `${created.id}.md`);
    await fs.writeFile(file, '---\ntitle: 新标题\n---\n\n新正文', 'utf8');

    const note = await store.read(created.id);
    expect(note.title).toBe('新标题');
    expect(note.body).toBe('新正文');
  });

  it('detects an external rewrite with same mtime and size via ctime', async () => {
    const created = await store.create('缓存原值A');
    await store.list();

    const file = path.join(store.dataDir, `${created.id}.md`);
    const before = await fs.stat(file);
    const contentA = await fs.readFile(file, 'utf8');
    const contentB = contentA.replace('缓存原值A', '缓存原值B');
    expect(contentB).not.toBe(contentA);
    expect(Buffer.byteLength(contentB)).toBe(Buffer.byteLength(contentA));

    await fs.writeFile(file, contentB, 'utf8');
    await fs.utimes(file, before.atime, before.mtime);

    const list = await store.list();
    expect(list[0].title).toBe('缓存原值B');
  });
});
