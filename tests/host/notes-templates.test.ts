import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NoteTemplates } from '../../apps/desktop-host/src/notes-templates';

let tempDir: string;
let templates: NoteTemplates;

beforeEach(async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-tpl-'));
  templates = new NoteTemplates(path.join(tempDir, 'templates'));
});

afterEach(async () => {
  await fs.rm(tempDir, { recursive: true, force: true });
});

describe('note templates', () => {
  it('creates, lists, updates and deletes templates', async () => {
    const created = await templates.save({
      name: '会议',
      body: '# {{title}}\n',
    });
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/);

    let list = await templates.list();
    expect(list.map((item) => item.name)).toEqual(['会议']);

    const updated = await templates.save({
      id: created.id,
      name: '周会',
      body: '新正文',
    });
    expect(updated.created).toBe(created.created);
    expect(updated.updated >= created.updated).toBe(true);

    list = await templates.list();
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe('周会');

    await templates.delete(created.id);
    expect(await templates.list()).toEqual([]);
  });

  it('rejects empty names and invalid ids', async () => {
    await expect(templates.save({ name: '   ', body: '' })).rejects.toThrow(
      '名称不能为空',
    );
    await expect(templates.delete('../escape')).rejects.toThrow(
      '无效的模板 id',
    );
    await expect(
      templates.save({ id: '../x', name: 'a', body: '' }),
    ).rejects.toThrow('无效的模板 id');
  });

  it('skips corrupted template files', async () => {
    const dir = path.join(tempDir, 'templates');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(
      path.join(dir, '00000000-0000-4000-8000-000000000000.json'),
      '{ not json',
      'utf8',
    );
    await templates.save({ name: '正常模板', body: '' });

    const list = await templates.list();
    expect(list.map((item) => item.name)).toEqual(['正常模板']);
  });

  it('caps the number of templates', async () => {
    for (let index = 0; index < 50; index += 1) {
      await templates.save({ name: `模板${index}`, body: '' });
    }
    await expect(
      templates.save({ name: '超限', body: '' }),
    ).rejects.toThrow('上限 50');
  });
});
