import { z } from 'zod';
import {
  ErrorCodes,
  fail,
  ok,
  type RpcResponse,
} from '@workbench/shared/protocol/envelope';
import { testAiConnection } from './ai-client';
import type { SecretStore } from './ai-secret';

export const LOCAL_AI_METHODS = new Set([
  'ai.getConfig',
  'ai.setConfig',
  'ai.testConnection',
]);

export interface AiBaseConfig {
  baseUrl: string;
  model: string;
  timeoutMs: number;
}

export interface AiConfigView extends AiBaseConfig {
  hasKey: boolean;
}

export interface LocalAiDeps {
  callHost: (method: string, params?: unknown) => Promise<RpcResponse>;
  secret: SecretStore;
  fetchImpl?: typeof fetch;
}

function isHttpUrl(value: string): boolean {
  if (value === '') return true;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

const baseUrlSchema = z
  .string()
  .max(500)
  .refine(isHttpUrl, 'Base URL 仅支持 http/https');

const modelSchema = z
  .string()
  .max(200)
  .refine((value) => value === '' || value.trim().length > 0, '模型不能为空');

const setConfigSchema = z.object({
  baseUrl: baseUrlSchema.optional(),
  model: modelSchema.optional(),
  timeoutMs: z.number().int().min(5000).max(120000).optional(),
  apiKey: z.string().max(500).optional(),
});

async function callHostResult<T>(
  deps: LocalAiDeps,
  method: string,
  params?: unknown,
): Promise<T> {
  const response = await deps.callHost(method, params);
  if ('error' in response && response.error) {
    throw new Error(response.error.message);
  }
  return (response as { id: string; result: T }).result;
}

async function readConfig(deps: LocalAiDeps): Promise<AiConfigView> {
  const base = await callHostResult<AiBaseConfig>(deps, 'ai.config.get', {});
  return { ...base, hasKey: deps.secret.has() };
}

export async function handleLocalAi(
  method: string,
  params: unknown,
  deps: LocalAiDeps,
): Promise<RpcResponse> {
  if (method === 'ai.getConfig') {
    return ok('main', await readConfig(deps));
  }

  if (method === 'ai.setConfig') {
    let input: z.infer<typeof setConfigSchema>;
    try {
      input = setConfigSchema.parse(params ?? {});
    } catch (error) {
      if (error instanceof z.ZodError) {
        throw new Error(error.issues[0]?.message ?? '参数无效', {
          cause: error,
        });
      }
      throw error;
    }
    const patch: Record<string, unknown> = {};
    if (input.baseUrl !== undefined) patch.baseUrl = input.baseUrl;
    if (input.model !== undefined) patch.model = input.model;
    if (input.timeoutMs !== undefined) patch.timeoutMs = input.timeoutMs;
    if (Object.keys(patch).length > 0) {
      await callHostResult(deps, 'ai.config.set', patch);
    }
    if (typeof input.apiKey === 'string' && input.apiKey.length > 0) {
      deps.secret.set(input.apiKey);
    }
    return ok('main', await readConfig(deps));
  }

  if (method === 'ai.testConnection') {
    const base = await callHostResult<AiBaseConfig>(deps, 'ai.config.get', {});
    if (!base.baseUrl) {
      return fail('main', ErrorCodes.InvalidParams, '请先填写 Base URL');
    }
    if (!isHttpUrl(base.baseUrl)) {
      return fail('main', ErrorCodes.InvalidParams, 'Base URL 仅支持 http/https');
    }
    if (!base.model) {
      return fail('main', ErrorCodes.InvalidParams, '请先填写模型');
    }
    const apiKey = deps.secret.get();
    if (!apiKey) {
      return fail('main', ErrorCodes.InvalidParams, '请先保存 API Key');
    }
    const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
    if (!fetchImpl) {
      return fail('main', ErrorCodes.Internal, '当前环境不支持网络请求');
    }
    const result = await testAiConnection(fetchImpl, {
      baseUrl: base.baseUrl,
      model: base.model,
      timeoutMs: base.timeoutMs,
      apiKey,
    });
    return ok('main', result);
  }

  return fail('main', ErrorCodes.MethodNotFound, `unknown ai method: ${method}`);
}
