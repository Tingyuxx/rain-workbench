import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AiSessionStore } from '../../apps/desktop/src/main/ai/session-store';

describe('AiSessionStore', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-ai-session-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('追加并读取消息', async () => {
    const store = new AiSessionStore(dir);
    const id = store.create();

    await store.append(id, { role: 'user', text: '你好', at: 1 });
    await store.append(id, {
      role: 'assistant',
      text: '在的',
      at: 2,
      model: 'fake',
    });

    expect(await store.load(id)).toEqual([
      { role: 'user', text: '你好', at: 1 },
      { role: 'assistant', text: '在的', at: 2, model: 'fake' },
    ]);
  });

  it('列表按更新时间倒序并取首条用户消息作标题', async () => {
    const store = new AiSessionStore(dir);
    const first = store.create();
    await store.append(first, { role: 'user', text: '第一个会话', at: 1 });
    await new Promise((resolve) => setTimeout(resolve, 20));

    const second = store.create();
    await store.append(second, { role: 'user', text: '第二个会话', at: 2 });
    await store.append(second, { role: 'assistant', text: '好', at: 3 });

    const sessions = await store.list();
    expect(sessions.map((session) => session.id)).toEqual([second, first]);
    expect(sessions[0]).toMatchObject({
      title: '第二个会话',
      messageCount: 2,
    });
  });

  it('拒绝非法会话 id', async () => {
    const store = new AiSessionStore(dir);
    await expect(
      store.append('../escape', { role: 'user', text: 'x', at: 1 }),
    ).rejects.toThrow('无效的会话 id');
  });

  it('跳过损坏行', async () => {
    const store = new AiSessionStore(dir);
    const id = store.create();
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, `${id}.jsonl`),
      `${JSON.stringify({ role: 'user', text: '好', at: 1 })}\nnot-json\n`,
      'utf8',
    );

    expect(await store.load(id)).toEqual([
      { role: 'user', text: '好', at: 1 },
    ]);
  });

  it('不存在的会话返回空数组', async () => {
    const store = new AiSessionStore(dir);
    expect(await store.load(store.create())).toEqual([]);
  });
});
