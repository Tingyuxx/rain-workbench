import { describe, expect, it } from 'vitest';
import {
  buildChatUrl,
  normalizeBaseUrl,
  testAiConnection,
} from '../../apps/desktop/src/main/ai/ai-client';

describe('AI 客户端 URL 处理', () => {
  it('去掉尾部斜杠和误填的 /chat/completions', () => {
    expect(normalizeBaseUrl(' https://api.example.com/v1/ ')).toBe(
      'https://api.example.com/v1',
    );
    expect(
      normalizeBaseUrl('https://api.example.com/v1/chat/completions'),
    ).toBe('https://api.example.com/v1');
  });

  it('拼接 chat/completions 地址', () => {
    expect(buildChatUrl('https://api.example.com/v1')).toBe(
      'https://api.example.com/v1/chat/completions',
    );
  });
});

describe('AI 连通测试', () => {
  it('成功时带上鉴权与模型，并返回耗时', async () => {
    let capturedUrl = '';
    let capturedInit: RequestInit | undefined;
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedInit = init;
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;

    const result = await testAiConnection(fetchImpl, {
      baseUrl: 'https://api.example.com/v1',
      model: 'deepseek-chat',
      timeoutMs: 1000,
      apiKey: 'sk-1',
    });

    expect(result.ok).toBe(true);
    expect(result.model).toBe('deepseek-chat');
    expect(capturedUrl).toBe(
      'https://api.example.com/v1/chat/completions',
    );
    const headers = capturedInit?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk-1');
    expect(String(capturedInit?.body)).toContain('"model":"deepseek-chat"');
  });

  it('非 2xx 带状态码与响应体', async () => {
    const fetchImpl = (async () =>
      new Response('invalid credentials', {
        status: 401,
      })) as unknown as typeof fetch;

    await expect(
      testAiConnection(fetchImpl, {
        baseUrl: 'https://api.example.com/v1',
        model: 'm',
        timeoutMs: 1000,
        apiKey: 'k',
      }),
    ).rejects.toThrow('HTTP 401：invalid credentials');
  });

  it('错误响应体中的 Key 会被脱敏', async () => {
    const fetchImpl = (async () =>
      new Response('invalid key sk-SECRET', {
        status: 401,
      })) as unknown as typeof fetch;

    let message = '';
    try {
      await testAiConnection(fetchImpl, {
        baseUrl: 'https://api.example.com/v1',
        model: 'm',
        timeoutMs: 1000,
        apiKey: 'sk-SECRET',
      });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toContain('HTTP 401');
    expect(message).toContain('***');
    expect(message).not.toContain('sk-SECRET');
  });

  it('网络错误转成可读文案', async () => {
    const fetchImpl = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;

    await expect(
      testAiConnection(fetchImpl, {
        baseUrl: 'https://api.example.com/v1',
        model: 'm',
        timeoutMs: 1000,
        apiKey: 'k',
      }),
    ).rejects.toThrow('网络错误');
  });

  it('超时中断', async () => {
    const fetchImpl = ((_input: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      })) as unknown as typeof fetch;

    await expect(
      testAiConnection(fetchImpl, {
        baseUrl: 'https://api.example.com/v1',
        model: 'm',
        timeoutMs: 20,
        apiKey: 'k',
      }),
    ).rejects.toThrow('请求超时');
  });
});
