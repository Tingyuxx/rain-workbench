import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AiStreamEvent } from '@workbench/shared/ai/chat';
import type { RpcResponse } from '@workbench/shared/protocol/envelope';
import {
  createChatService,
  type ChatService,
} from '../../apps/desktop/src/main/ai/chat-service';
import type { SecretStore } from '../../apps/desktop/src/main/ai/ai-secret';
import { AiSessionStore } from '../../apps/desktop/src/main/ai/session-store';

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(stream, { status: 200 });
}

async function until(
  check: () => boolean,
  timeoutMs = 2000,
): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function resultOf<T>(response: RpcResponse): T {
  if ('error' in response && response.error) {
    throw new Error(response.error.message);
  }
  return (response as { id: string; result: T }).result;
}

describe('chat service', () => {
  let dir: string;
  let service: ChatService;
  let makeService: (fetchImpl: typeof fetch) => ChatService;
  let sessions: AiSessionStore;
  let events: AiStreamEvent[];
  let apiKey: string | null;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-ai-chat-'));
    sessions = new AiSessionStore(dir);
    events = [];
    apiKey = 'sk-12345678';

    const callHost = async (method: string): Promise<RpcResponse> => {
      if (method === 'ai.config.get') {
        return {
          id: 'host',
          result: {
            baseUrl: 'https://api.example.com/v1',
            model: 'fake-model',
            timeoutMs: 1000,
          },
        };
      }
      return { id: 'host', error: { code: -32601, message: 'unknown' } };
    };

    const secret = {
      get: () => apiKey,
      has: () => apiKey !== null,
      set: () => {},
      clear: () => {},
    } as unknown as SecretStore;

    const okFetch = (async () =>
      sseResponse([
        'data: {"choices":[{"delta":{"content":"你好"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"，世界"},"finish_reason":"stop"}]}\n\n',
        'data: [DONE]\n\n',
      ])) as unknown as typeof fetch;

    makeService = (fetchImpl) =>
      createChatService({
        callHost,
        secret,
        sessions,
        fetchImpl,
        emit: (event) => events.push(event),
      });
    service = makeService(okFetch);
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('发起对话并流式产出、保存会话', async () => {
    const response = await service.handle('ai.chat', { text: '你好' });
    const { sessionId } = resultOf<{ sessionId: string }>(response);

    await until(() =>
      events.some(
        (event) => event.type === 'done' && event.sessionId === sessionId,
      ),
    );

    expect(events[0]).toEqual({ type: 'start', sessionId });
    const deltas = events.filter(
      (event) => event.type === 'delta' && event.sessionId === sessionId,
    );
    expect(
      deltas
        .map((event) => (event.type === 'delta' ? event.text : ''))
        .join(''),
    ).toBe('你好，世界');
    // 同一批收到的多个 token 合并成一次增量推送
    expect(deltas).toHaveLength(1);

    const messages = await sessions.load(sessionId);
    expect(messages.map((message) => message.role)).toEqual([
      'user',
      'assistant',
    ]);
    expect(messages[1].text).toBe('你好，世界');

    const list = resultOf<{ sessions: Array<{ id: string; title: string }> }>(
      await service.handle('ai.sessions', {}),
    );
    expect(list.sessions).toHaveLength(1);
    expect(list.sessions[0]).toMatchObject({ id: sessionId, title: '你好' });

    const loaded = resultOf<{ messages: Array<{ text: string }> }>(
      await service.handle('ai.session', { id: sessionId }),
    );
    expect(loaded.messages.at(-1)?.text).toBe('你好，世界');
  });

  it('未保存 Key 时拒绝对话', async () => {
    apiKey = null;
    const response = await service.handle('ai.chat', { text: '你好' });

    expect('error' in response && response.error?.message).toContain(
      'API Key',
    );
  });

  it('空消息被拒绝', async () => {
    const response = await service.handle('ai.chat', { text: '   ' });
    expect('error' in response && response.error?.message).toContain(
      '消息不能为空',
    );
  });

  it('同一会话并发请求被拒绝，停止后不再产出', async () => {
    let aborted = false;
    let fetchStarted = (): void => {};
    const started = new Promise<void>((resolve) => {
      fetchStarted = resolve;
    });
    const hangingFetch = ((_input: unknown, init?: RequestInit) => {
      fetchStarted();
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          aborted = true;
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      });
    }) as unknown as typeof fetch;
    const slow = makeService(hangingFetch);

    const first = await slow.handle('ai.chat', { text: '第一句' });
    const { sessionId } = resultOf<{ sessionId: string }>(first);

    const second = await slow.handle('ai.chat', {
      sessionId,
      text: '第二句',
    });
    expect('error' in second && second.error?.message).toContain(
      '正在回复',
    );

    await started;
    await slow.handle('ai.stop', { sessionId });
    await until(() =>
      events.some(
        (event) => event.type === 'error' && event.sessionId === sessionId,
      ),
    );
    expect(aborted).toBe(true);
    expect(
      events.some(
        (event) => event.type === 'done' && event.sessionId === sessionId,
      ),
    ).toBe(false);
  });

  it('非法会话 id 被拒绝', async () => {
    const response = await service.handle('ai.session', { id: '../x' });
    expect('error' in response && response.error?.message).toContain(
      '无效的会话 id',
    );
  });
});
