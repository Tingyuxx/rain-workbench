import { describe, expect, it } from 'vitest';
import type { RpcResponse } from '@workbench/shared/protocol/envelope';
import {
  handleLocalAi,
  type LocalAiDeps,
} from '../../apps/desktop/src/main/ai/ai-local';
import type { SecretStore } from '../../apps/desktop/src/main/ai/ai-secret';

function makeDeps(fetchImpl?: typeof fetch) {
  let config = { baseUrl: '', model: '', timeoutMs: 30000 };
  let key: string | null = null;

  const secret = {
    get: () => key,
    has: () => key !== null,
    set: (value: string) => {
      key = value.length > 0 ? value : null;
    },
    clear: () => {
      key = null;
    },
  } as unknown as SecretStore;

  const callHost = async (
    method: string,
    params?: unknown,
  ): Promise<RpcResponse> => {
    if (method === 'ai.config.get') {
      return { id: 'host', result: { ...config } };
    }
    if (method === 'ai.config.set') {
      config = { ...config, ...(params as Partial<typeof config>) };
      return { id: 'host', result: { ...config } };
    }
    return { id: 'host', error: { code: -32601, message: 'unknown' } };
  };

  return { deps: { callHost, secret, fetchImpl } as LocalAiDeps };
}

function resultOf<T>(response: RpcResponse): T {
  if ('error' in response && response.error) {
    throw new Error(response.error.message);
  }
  return (response as { id: string; result: T }).result;
}

function errorOf(response: RpcResponse): string {
  return 'error' in response && response.error ? response.error.message : '';
}

describe('主进程 AI 方法', () => {
  it('getConfig 未配置 Key 时 hasKey 为 false', async () => {
    const { deps } = makeDeps();
    const view = resultOf<{ hasKey: boolean; timeoutMs: number }>(
      await handleLocalAi('ai.getConfig', {}, deps),
    );

    expect(view.hasKey).toBe(false);
    expect(view.timeoutMs).toBe(30000);
  });

  it('setConfig 保存非敏感配置与 Key', async () => {
    const { deps } = makeDeps();
    const view = resultOf<{
      baseUrl: string;
      model: string;
      hasKey: boolean;
    }>(
      await handleLocalAi(
        'ai.setConfig',
        { baseUrl: 'https://api.example.com/v1', model: 'm', apiKey: 'sk-1' },
        deps,
      ),
    );

    expect(view.baseUrl).toBe('https://api.example.com/v1');
    expect(view.model).toBe('m');
    expect(view.hasKey).toBe(true);
  });

  it('setConfig 拒绝非 http(s) 的 Base URL 与空白模型', async () => {
    const { deps } = makeDeps();
    await expect(
      handleLocalAi('ai.setConfig', { baseUrl: 'file:///etc/passwd' }, deps),
    ).rejects.toThrow('http/https');
    await expect(
      handleLocalAi('ai.setConfig', { baseUrl: 'javascript:alert(1)' }, deps),
    ).rejects.toThrow('http/https');
    await expect(
      handleLocalAi('ai.setConfig', { model: '   ' }, deps),
    ).rejects.toThrow('模型不能为空');
  });

  it('testConnection 缺 Key 时返回参数错误', async () => {
    const { deps } = makeDeps();
    await handleLocalAi(
      'ai.setConfig',
      { baseUrl: 'https://api.example.com/v1', model: 'm' },
      deps,
    );

    const response = await handleLocalAi('ai.testConnection', {}, deps);
    expect(errorOf(response)).toContain('API Key');
  });

  it('testConnection 成功返回结果', async () => {
    const fetchImpl = (async () =>
      new Response('{}', { status: 200 })) as unknown as typeof fetch;
    const { deps } = makeDeps(fetchImpl);

    await handleLocalAi(
      'ai.setConfig',
      { baseUrl: 'https://api.example.com/v1', model: 'm', apiKey: 'sk-1' },
      deps,
    );
    const result = resultOf<{ ok: boolean; model: string }>(
      await handleLocalAi('ai.testConnection', {}, deps),
    );

    expect(result.ok).toBe(true);
    expect(result.model).toBe('m');
  });

  it('未启用 AI 配置时 testConnection 先报 Base URL', async () => {
    const { deps } = makeDeps();
    const response = await handleLocalAi('ai.testConnection', {}, deps);
    expect(errorOf(response)).toContain('Base URL');
  });
});
