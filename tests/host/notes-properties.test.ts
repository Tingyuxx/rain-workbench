import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NotesStore } from '../../apps/desktop-host/src/notes-store';

let tempDir: string;
let store: NotesStore;

beforeEach(async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-props-'));
  store = new NotesStore(tempDir);
  await store.init();
});

afterEach(async () => {
  await fs.rm(tempDir, { recursive: true, force: true });
});

describe('notes properties', () => {
  it('saves and reads custom scalar properties', async () => {
    const note = await store.create('项目笔记');
    await store.save({
      id: note.id,
      title: '项目笔记',
      tags: [],
      body: '正文',
      properties: { 项目: '工作台', 状态: '进行中' },
    });

    const read = await store.read(note.id);
    expect(read.properties).toEqual({ 项目: '工作台', 状态: '进行中' });

    const file = await fs.readFile(
      path.join(store.dataDir, `${note.id}.md`),
      'utf8',
    );
    expect(file).toContain('项目: 工作台');
  });

  it('removes deleted scalar keys but keeps complex frontmatter', async () => {
    const note = await store.create('混合属性');
    const filePath = path.join(store.dataDir, `${note.id}.md`);
    await fs.writeFile(
      filePath,
      `---\ntitle: 混合属性\ntags: []\ncreated: ${note.created}\nupdated: ${note.updated}\n旧键: 旧值\n嵌套:\n  a: 1\n---\n\n正文\n`,
      'utf8',
    );

    await store.save({
      id: note.id,
      title: '混合属性',
      tags: [],
      body: '正文',
      properties: { 新键: '新值' },
    });

    const read = await store.read(note.id);
    expect(read.properties).toEqual({ 新键: '新值' });
    const file = await fs.readFile(filePath, 'utf8');
    expect(file).not.toContain('旧键');
    expect(file).toContain('嵌套:');
    expect(file).toContain('a: 1');
  });

  it('preserves unmanaged keys and scalar types when untouched', async () => {
    const note = await store.create('兼容');
    const filePath = path.join(store.dataDir, `${note.id}.md`);
    await fs.writeFile(
      filePath,
      `---\ntitle: 兼容\ntags: []\ncreated: ${note.created}\nupdated: ${note.updated}\n旧键: 旧值\n数字: 42\n长值: ${'a'.repeat(1500)}\n点.键: x\n---\n\n正文\n`,
      'utf8',
    );

    await store.save({
      id: note.id,
      title: '兼容',
      tags: [],
      body: '正文',
      properties: { 旧键: '旧值', 数字: '42' },
    });

    const file = await fs.readFile(filePath, 'utf8');
    expect(file).toContain('数字: 42');
    expect(file).toContain('点.键: x');
    expect(file).toContain('长值:');
    expect((await store.read(note.id)).properties).toEqual({
      旧键: '旧值',
      数字: '42',
    });
  });

  it('keeps scalar properties when properties is omitted and clears them when empty', async () => {
    const note = await store.create('语义');
    await store.save({
      id: note.id,
      title: '语义',
      tags: [],
      body: '',
      properties: { 保留: '是' },
    });

    await store.save({ id: note.id, title: '语义', tags: [], body: '' });
    expect((await store.read(note.id)).properties).toEqual({ 保留: '是' });

    await store.save({
      id: note.id,
      title: '语义',
      tags: [],
      body: '',
      properties: {},
    });
    expect((await store.read(note.id)).properties).toEqual({});
  });

  it('rejects reserved, invalid and excessive keys', async () => {
    const note = await store.create('校验');
    const base = { id: note.id, title: '校验', tags: [], body: '' };

    await expect(
      store.save({ ...base, properties: { title: 'x' } }),
    ).rejects.toThrow('保留字段');
    await expect(
      store.save({ ...base, properties: { 'bad key!': 'x' } }),
    ).rejects.toThrow('无效的属性名');

    const many: Record<string, string> = {};
    for (let index = 0; index < 51; index += 1) many[`k${index}`] = 'v';
    await expect(
      store.save({ ...base, properties: many }),
    ).rejects.toThrow('不能超过 50 个');
  });

  it('filters search results by property key and value', async () => {
    const first = await store.create('甲');
    const second = await store.create('乙');
    await store.save({
      id: first.id,
      title: '甲',
      tags: [],
      body: '',
      properties: { 项目: '工作台' },
    });
    await store.save({
      id: second.id,
      title: '乙',
      tags: [],
      body: '',
      properties: { 项目: '博客' },
    });

    const byKey = await store.search('', '', '项目');
    expect(byKey.map((note) => note.title).sort()).toEqual(['乙', '甲']);

    const byValue = await store.search('', '', '项目', '工作');
    expect(byValue.map((note) => note.title)).toEqual(['甲']);

    const missing = await store.search('', '', '不存在');
    expect(missing).toEqual([]);
  });
});
