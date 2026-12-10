import { describe, expect, it } from 'vitest';
import { streamChat } from '../../apps/desktop/src/main/ai/llm-stream';

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

const baseConfig = {
  baseUrl: 'https://api.example.com/v1',
  model: 'm',
  timeoutMs: 1000,
  apiKey: 'sk-12345678',
};

describe('streamChat', () => {
  it('解析文本增量与结束原因', async () => {
    const deltas: string[] = [];
    const fetchImpl = (async () =>
      sseResponse([
        'data: {"choices":[{"delta":{"content":"你"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"好"},"finish_reason":"stop"}]}\n\n',
        'data: [DONE]\n\n',
      ])) as unknown as typeof fetch;

    const result = await streamChat(
      fetchImpl,
      baseConfig,
      [{ role: 'user', content: 'hi' }],
      { onDelta: (delta) => deltas.push(delta) },
    );

    expect(deltas.join('')).toBe('你好');
    expect(result).toEqual({ text: '你好', finishReason: 'stop' });
  });

  it('兼容 \\r\\n 与分片跨块', async () => {
    const fetchImpl = (async () =>
      sseResponse([
        'data: {"choices":[{"delta":{"content":"你"}}]}\r\n',
        '\r\n',
        'data: {"choices":[{"delta":{"content":"好"}}]}\n\n',
        'data: [DONE]\n\n',
      ])) as unknown as typeof fetch;

    const result = await streamChat(
      fetchImpl,
      baseConfig,
      [{ role: 'user', content: 'hi' }],
      { onDelta: () => {} },
    );

    expect(result.text).toBe('你好');
  });

  it('HTTP 错误带状态码并脱敏 Key', async () => {
    const fetchImpl = (async () =>
      new Response('invalid sk-SECRET-KEY', {
        status: 401,
      })) as unknown as typeof fetch;

    let message = '';
    try {
      await streamChat(
        fetchImpl,
        { ...baseConfig, apiKey: 'sk-SECRET-KEY' },
        [{ role: 'user', content: 'hi' }],
        { onDelta: () => {} },
      );
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toContain('HTTP 401');
    expect(message).toContain('***');
    expect(message).not.toContain('sk-SECRET-KEY');
  });

  it('已中止的信号不再发起请求', async () => {
    const controller = new AbortController();
    controller.abort();
    let called = false;
    const fetchImpl = (async () => {
      called = true;
      return new Response('');
    }) as unknown as typeof fetch;

    await expect(
      streamChat(
        fetchImpl,
        baseConfig,
        [{ role: 'user', content: 'hi' }],
        { onDelta: () => {} },
        controller.signal,
      ),
    ).rejects.toThrow('已停止');
    expect(called).toBe(false);
  });

  it('中止时抛出已停止', async () => {
    const controller = new AbortController();
    const fetchImpl = ((_input: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      })) as unknown as typeof fetch;

    const running = streamChat(
      fetchImpl,
      baseConfig,
      [{ role: 'user', content: 'hi' }],
      { onDelta: () => {} },
      controller.signal,
    );
    controller.abort();

    await expect(running).rejects.toThrow('已停止');
  });

  it('body 中途挂起会按空闲超时中止', async () => {
    const fetchImpl = ((_input: unknown, init?: RequestInit) => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          // 故意不发数据；中止信号到来时让 read 抛 AbortError
          init?.signal?.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            controller.error(error);
          });
        },
      });
      return Promise.resolve(new Response(stream));
    }) as unknown as typeof fetch;

    await expect(
      streamChat(
        fetchImpl,
        { ...baseConfig, timeoutMs: 20 },
        [{ role: 'user', content: 'hi' }],
        { onDelta: () => {} },
      ),
    ).rejects.toThrow('请求超时');
  });

  it('缺少 [DONE]/finish_reason 时判定为不完整', async () => {
    const fetchImpl = (async () =>
      sseResponse([
        'data: {"choices":[{"delta":{"content":"半截"}}]}\n\n',
      ])) as unknown as typeof fetch;

    await expect(
      streamChat(
        fetchImpl,
        baseConfig,
        [{ role: 'user', content: 'hi' }],
        { onDelta: () => {} },
      ),
    ).rejects.toThrow('连接提前结束');
  });

  it('服务端 error 块会被当作失败并脱敏', async () => {
    const fetchImpl = (async () =>
      sseResponse([
        'data: {"error":{"message":"boom sk-SECRET-KEY"}}\n\n',
      ])) as unknown as typeof fetch;

    let message = '';
    try {
      await streamChat(
        fetchImpl,
        { ...baseConfig, apiKey: 'sk-SECRET-KEY' },
        [{ role: 'user', content: 'hi' }],
        { onDelta: () => {} },
      );
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toContain('服务端错误');
    expect(message).toContain('***');
    expect(message).not.toContain('sk-SECRET-KEY');
  });
});
