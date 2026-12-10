import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NotesStore } from '../../apps/desktop-host/src/notes-store';
import { notesStorePlugin } from '../../apps/desktop-host/src/notes-plugin';

let tempDir: string;
let store: NotesStore;

beforeEach(async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-notes-'));
  store = new NotesStore(tempDir);
  await store.init();
});

afterEach(async () => {
  await fs.rm(tempDir, { recursive: true, force: true });
});

describe('notes store', () => {
  it('creates, lists and reads a note', async () => {
    const created = await store.create('第一篇');
    expect(created.title).toBe('第一篇');

    const list = await store.list();
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe(created.id);
    expect(list[0].title).toBe('第一篇');

    const read = await store.read(created.id);
    expect(read.body).toBe('');
  });

  it('saves markdown body and frontmatter, deduplicating tags', async () => {
    const created = await store.create();
    const saved = await store.save({
      id: created.id,
      title: '第一篇',
      tags: ['工作', '工作', '待办'],
      body: '# 第一篇\n\n正文 **内容**',
    });

    expect(saved.tags).toEqual(['工作', '待办']);
    expect(saved.excerpt).toContain('正文');

    const file = path.join(store.dataDir, `${created.id}.md`);
    const content = await fs.readFile(file, 'utf8');
    expect(content.startsWith('---\n')).toBe(true);
    expect(content).toContain('title: 第一篇');
    expect(content).toContain('工作');
    expect(content).toContain('待办');
    expect(content).toContain('正文 **内容**');

    const read = await store.read(created.id);
    expect(read.title).toBe('第一篇');
    expect(read.tags).toEqual(['工作', '待办']);
    expect(read.body).toContain('正文 **内容**');
  });

  it('searches title, body and tags', async () => {
    const first = await store.create();
    await store.save({
      id: first.id,
      title: '周报',
      tags: ['工作'],
      body: '本周完成了插件链路',
    });
    const second = await store.create();
    await store.save({
      id: second.id,
      title: '读书笔记',
      tags: ['学习'],
      body: '记录一段想法',
    });

    expect((await store.search('插件')).map((note) => note.id)).toEqual([
      first.id,
    ]);
    expect((await store.search('', '学习')).map((note) => note.id)).toEqual([
      second.id,
    ]);
    expect((await store.search('笔记')).map((note) => note.id)).toEqual([
      second.id,
    ]);
  });

  it('deletes a note', async () => {
    const created = await store.create('待删除');
    await store.delete(created.id);

    expect(await store.list()).toEqual([]);
    await expect(store.read(created.id)).rejects.toThrow();
  });

  it('rejects invalid note ids and path traversal', async () => {
    await expect(store.read('../evil')).rejects.toThrow('无效的笔记 id');
    await expect(
      store.save({
        id: '../../evil',
        title: 'x',
        tags: [],
        body: 'x',
      }),
    ).rejects.toThrow('无效的笔记 id');
  });

  it('falls back when frontmatter is missing or malformed', async () => {
    const first = '00000000-0000-4000-8000-000000000001';
    const second = '00000000-0000-4000-8000-000000000002';
    await fs.writeFile(
      path.join(store.dataDir, `${first}.md`),
      '# 无 frontmatter\n\n正文',
      'utf8',
    );
    await fs.writeFile(
      path.join(store.dataDir, `${second}.md`),
      '---\n: bad yaml\n---\n# 损坏 frontmatter\n\n正文',
      'utf8',
    );

    expect((await store.read(first)).title).toBe('无 frontmatter');
    expect((await store.read(second)).title).toBe('损坏 frontmatter');
    expect((await store.read(first)).tags).toEqual([]);
  });

  it('parses frontmatter that starts with a UTF-8 BOM', async () => {
    const id = '00000000-0000-4000-8000-0000000000b0';
    await fs.writeFile(
      path.join(store.dataDir, `${id}.md`),
      `\uFEFF---\ntitle: 带 BOM\n---\n\n正文`,
      'utf8',
    );

    const note = await store.read(id);
    expect(note.title).toBe('带 BOM');
    expect(note.body).toBe('正文');
  });

  it('keeps body intact when it starts with a horizontal rule', async () => {
    const id = '00000000-0000-4000-8000-0000000000b1';
    const content = '---\n这是正文\n---\n更多内容';
    await fs.writeFile(path.join(store.dataDir, `${id}.md`), content, 'utf8');

    const note = await store.read(id);
    expect(note.body).toBe(content);
    expect(note.title).toBe('未命名笔记');
  });

  it('preserves unknown frontmatter keys when saving', async () => {
    const id = '00000000-0000-4000-8000-0000000000b2';
    const file = path.join(store.dataDir, `${id}.md`);
    await fs.writeFile(
      file,
      `---\ntitle: 原标题\ntags: []\ncreated: 2026-12-01T00:00:00.000Z\nupdated: 2026-12-01T00:00:00.000Z\ncustom: keep-me\n---\n\n正文`,
      'utf8',
    );

    await store.save({ id, title: '新标题', tags: [], body: '新正文' });

    const content = await fs.readFile(file, 'utf8');
    expect(content).toContain('custom: keep-me');
    expect(content).toContain('title: 新标题');
  });

  it('serializes concurrent saves for the same note', async () => {
    const created = await store.create();
    const bodies = ['版本 A', '版本 B', '版本 C'];

    await Promise.all(
      bodies.map((body) =>
        store.save({ id: created.id, title: '并发', tags: [], body }),
      ),
    );

    const note = await store.read(created.id);
    expect(bodies).toContain(note.body.trim());
    const entries = await fs.readdir(store.dataDir);
    expect(entries.some((name) => name.endsWith('.tmp'))).toBe(false);
  });

  it('uses the newer of frontmatter date and file mtime', async () => {
    const id = '00000000-0000-4000-8000-0000000000b3';
    const future = '2099-01-01T00:00:00.000Z';
    await fs.writeFile(
      path.join(store.dataDir, `${id}.md`),
      `---\ntitle: 时间\ntags: []\nupdated: ${future}\n---\n\n正文`,
      'utf8',
    );

    expect((await store.read(id)).updated).toBe(future);
  });

  it('cleans stale temporary files during init', async () => {
    const stale = path.join(store.dataDir, '.stale.tmp');
    await fs.writeFile(stale, 'partial', 'utf8');

    const fresh = new NotesStore(tempDir);
    await fresh.init();

    await expect(fs.access(stale)).rejects.toThrow();
  });

  it('computes backlinks and outgoing wiki links', async () => {
    const plan = await store.create();
    await store.save({
      id: plan.id,
      title: '项目计划',
      tags: [],
      body: '# 项目计划\n\n正文',
    });
    const meeting = await store.create();
    await store.save({
      id: meeting.id,
      title: '会议记录',
      tags: [],
      body: '参见 [[项目计划]] 和 [[不存在]]',
    });

    const planLinks = await store.links(plan.id);
    expect(planLinks.backlinks.map((note) => note.id)).toEqual([meeting.id]);

    const meetingLinks = await store.links(meeting.id);
    expect(meetingLinks.outgoing).toEqual([
      { title: '项目计划', id: plan.id, ambiguous: false },
      { title: '不存在', id: null, ambiguous: false },
    ]);
  });

  it('matches wiki links case-insensitively and deduplicates', async () => {
    const plan = await store.create();
    await store.save({
      id: plan.id,
      title: 'Project Plan',
      tags: [],
      body: '',
    });
    const source = await store.create();
    await store.save({
      id: source.id,
      title: '引用',
      tags: [],
      body: '[[ project plan ]] 与 [[Project Plan]] 与 [[  Project   Plan  ]]',
    });

    const links = await store.links(source.id);
    expect(links.outgoing).toEqual([{ title: 'project plan', id: plan.id, ambiguous: false }]);
  });

  it('treats duplicate note titles as ambiguous', async () => {
    const first = await store.create();
    await store.save({ id: first.id, title: '重名', tags: [], body: '' });
    const second = await store.create();
    await store.save({ id: second.id, title: '重名', tags: [], body: '' });
    const source = await store.create();
    await store.save({
      id: source.id,
      title: '来源',
      tags: [],
      body: '[[重名]]',
    });

    expect((await store.links(source.id)).outgoing).toEqual([
      { title: '重名', id: null, ambiguous: true },
    ]);
    expect(await store.resolveTitle('重名')).toEqual({
      id: null,
      ambiguous: true,
    });
  });

  it('excludes self references from backlinks', async () => {
    const note = await store.create();
    await store.save({
      id: note.id,
      title: '自引用',
      tags: [],
      body: '[[自引用]]',
    });

    expect((await store.links(note.id)).backlinks).toEqual([]);
  });

  it('resolves note ids by exact title', async () => {
    const plan = await store.create();
    await store.save({ id: plan.id, title: '项目计划', tags: [], body: '' });

    expect(await store.resolveTitle(' 项目计划 ')).toEqual({
      id: plan.id,
      ambiguous: false,
    });
    expect(await store.resolveTitle('项目')).toEqual({
      id: null,
      ambiguous: false,
    });
  });

  it('ignores wiki links inside code blocks and inline code', async () => {
    const plan = await store.create();
    await store.save({ id: plan.id, title: '示例', tags: [], body: '' });
    const source = await store.create();
    await store.save({
      id: source.id,
      title: '代码',
      tags: [],
      body: [
        '```md',
        '[[示例]]',
        '```',
        '',
        '行内 `[[示例]]` 不算，正文 [[示例]] 才算。',
      ].join('\n'),
    });

    expect((await store.links(source.id)).outgoing).toEqual([
      { title: '示例', id: plan.id, ambiguous: false },
    ]);
  });

  it('does not leave temporary files after saving', async () => {
    const created = await store.create();
    await store.save({
      id: created.id,
      title: '原子写入',
      tags: [],
      body: '正文',
    });

    const entries = await fs.readdir(store.dataDir);
    expect(entries.some((name) => name.endsWith('.tmp'))).toBe(false);
  });

  it('registers notes.* handlers with the plugin wrapper', async () => {
    const handlers = new Map<string, (params?: unknown) => unknown>();
    const config = {
      dataDir: tempDir,
      register: (method: string, handler: (params?: unknown) => unknown) => {
        handlers.set(method, handler);
        return () => {};
      },
      provideService: () => () => {},
      getService: () => undefined,
    };

    await notesStorePlugin({} as never, config as never);

    expect([...handlers.keys()]).toEqual([
      'notes.info',
      'notes.list',
      'notes.read',
      'notes.create',
      'notes.save',
      'notes.delete',
      'notes.search',
      'notes.links',
      'notes.resolve',
      'notes.templates',
      'notes.setProperty',
      'notes.tasks',
      'notes.history',
    ]);

    const created = (await handlers.get('notes.create')!({
      title: '插件创建',
    })) as { id: string; title: string };
    expect(created.title).toBe('插件创建');
    const listed = (await handlers.get('notes.list')!()) as {
      notes: Array<{ id: string }>;
    };
    expect(listed.notes).toHaveLength(1);
    expect(await handlers.get('notes.read')!({ id: created.id })).toMatchObject(
      { title: '插件创建' },
    );
  });

  it('把仅含自定义属性的 frontmatter 当元数据，而不是正文', async () => {
    const created = await store.create();
    const file = path.join(store.dataDir, `${created.id}.md`);
    await fs.writeFile(file, '---\n项目: 工作台\n---\n\n正文', 'utf8');

    const read = await store.read(created.id);
    expect(read.properties).toEqual({ 项目: '工作台' });

    await store.save({
      id: created.id,
      title: read.title,
      tags: read.tags,
      body: read.body,
      properties: read.properties,
    });
    const content = await fs.readFile(file, 'utf8');
    expect(content.match(/^---$/gm)).toHaveLength(2);
  });

  it('拒绝读取非法 UTF-8 的笔记，避免替换后写回损坏', async () => {
    const created = await store.create();
    const file = path.join(store.dataDir, `${created.id}.md`);
    await fs.writeFile(file, Buffer.from([0xff, 0xfe, 0x00]));

    await expect(store.read(created.id)).rejects.toThrow('UTF-8');
  });

  it('frontmatter 解析失败时保存不再叠加旧块', async () => {
    const created = await store.create();
    const file = path.join(store.dataDir, `${created.id}.md`);
    await fs.writeFile(file, '---\nfoo: [unclosed\n---\n\n正文', 'utf8');

    const read = await store.read(created.id);
    expect(read.unparsedFrontmatter).toBe(true);

    await store.save({
      id: created.id,
      title: read.title,
      tags: read.tags,
      body: `${read.body}\n补充`,
      properties: read.properties,
    });
    const content = await fs.readFile(file, 'utf8');
    expect(content.match(/^---$/gm)).toHaveLength(2);
    expect(content).toContain('补充');
  });
});
