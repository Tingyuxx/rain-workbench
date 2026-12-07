import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NotesStore } from '../../apps/desktop-host/src/notes-store';
import {
  extractTasks,
  listTasks,
  toggleTask,
  toggleTaskInBody,
} from '../../apps/desktop-host/src/notes-tasks';

describe('task parsing', () => {
  it('parses open and done tasks with different list markers', () => {
    const body = [
      '- [ ] 写方案',
      '* [x] 评审',
      '  + [X] 修复',
      '普通段落',
      '- 普通列表',
    ].join('\n');

    expect(extractTasks(body)).toEqual([
      { index: 0, text: '写方案', done: false },
      { index: 1, text: '评审', done: true },
      { index: 2, text: '修复', done: true },
    ]);
  });

  it('skips tasks inside fenced and inline code', () => {
    const body = [
      '- [ ] 真任务',
      '```md',
      '- [x] 代码里的任务',
      '```',
      '示例 `- [ ] 行内代码`',
      '~~~',
      '- [ ] another',
      '~~~',
      '- [x] 完成',
    ].join('\n');

    expect(extractTasks(body).map((task) => task.text)).toEqual([
      '真任务',
      '完成',
    ]);
  });

  it('toggles the nth task and reports the new state', () => {
    const body = ['- [ ] 一', '- [x] 二', '- [ ] 三'].join('\n');
    const first = toggleTaskInBody(body, 0);
    expect(first).toEqual({
      body: ['- [x] 一', '- [x] 二', '- [ ] 三'].join('\n'),
      done: true,
    });

    const second = toggleTaskInBody(body, 1);
    expect(second.done).toBe(false);
    expect(second.body).toContain('- [ ] 二');
  });

  it('throws for a missing task index', () => {
    expect(() => toggleTaskInBody('- [ ] 一', 3)).toThrow('任务不存在');
  });

  it('ignores empty tasks in both listing and toggling', () => {
    const body = ['- [ ] ', '- [ ] 真任务'].join('\n');
    expect(extractTasks(body).map((task) => task.text)).toEqual(['真任务']);

    const toggled = toggleTaskInBody(body, 0);
    expect(toggled.body.split('\n')[0]).toBe('- [ ] ');
    expect(toggled.body).toContain('- [x] 真任务');
  });
});

describe('task store integration', () => {
  let tempDir: string;
  let store: NotesStore;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-tasks-'));
    store = new NotesStore(tempDir);
    await store.init();
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('lists tasks across notes and toggles them on disk', async () => {
    const a = await store.create('甲', '- [ ] 任务一');
    const b = await store.create('乙', '- [x] 任务二\n- [ ] 任务三');
    await store.save({
      id: a.id,
      title: '甲',
      tags: ['工作'],
      body: '- [ ] 任务一',
      properties: { 项目: '工作台' },
    });

    const tasks = await listTasks(store);
    expect(
      tasks
        .map((task) => `${task.noteTitle}:${task.text}:${task.done}`)
        .sort(),
    ).toEqual(['乙:任务三:false', '乙:任务二:true', '甲:任务一:false']);

    await expect(
      toggleTask(store, {
        action: 'toggle',
        noteId: a.id,
        index: 0,
        text: '不是这条',
      }),
    ).rejects.toThrow('任务内容已变化');

    await toggleTask(store, {
      action: 'toggle',
      noteId: a.id,
      index: 0,
      text: '任务一',
    });

    const read = await store.read(a.id);
    expect(read.body).toContain('- [x] 任务一');
    expect(read.properties).toEqual({ 项目: '工作台' });
    expect(read.tags).toEqual(['工作']);
    expect(b.id).not.toBe(a.id);
  });
});
