import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NotesStore } from '../../apps/desktop-host/src/notes-store';

let tempDir: string;
let store: NotesStore;

beforeEach(async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-mentions-'));
  store = new NotesStore(tempDir);
  await store.init();
});

afterEach(async () => {
  await fs.rm(tempDir, { recursive: true, force: true });
});

describe('unlinked mentions', () => {
  it('finds plain mentions but excludes links, code and self', async () => {
    const target = await store.create('目标笔记', '自身内容');
    const linked = await store.create('链接者', '[[目标笔记]]');
    const mention = await store.create('提及者', '这里说到目标笔记但没有链接');
    const code = await store.create('代码示例', '```\n目标笔记\n```');

    const links = await store.links(target.id);
    expect(links.backlinks.map((note) => note.id)).toEqual([linked.id]);
    expect(links.mentions.map((note) => note.id)).toEqual([mention.id]);
    expect(links.mentions.some((note) => note.id === code.id)).toBe(false);
    expect(links.mentions.some((note) => note.id === target.id)).toBe(false);
  });

  it('skips titles shorter than two characters', async () => {
    const target = await store.create('A', '');
    await store.create('提及', '这里出现 A 但标题太短');
    expect((await store.links(target.id)).mentions).toEqual([]);
  });

  it('requires ASCII word boundaries for plain mentions', async () => {
    const target = await store.create('Note 1', '');
    const exact = await store.create('Exact', 'Please read Note 1 today');
    const longer = await store.create(
      'Longer',
      'See Note 10 and MyNote 1',
    );

    const ids = (await store.links(target.id)).mentions.map(
      (note) => note.id,
    );
    expect(ids).toContain(exact.id);
    expect(ids).not.toContain(longer.id);
  });
});
