import { z } from 'zod';
import type { Context } from 'cordis';
import type { KernelPluginConfig } from '@workbench/kernel';
import type { PluginConfigService } from './plugin-config';

const DEFAULT_TIMEOUT_MS = 30000;

const configSetSchema = z.object({
  baseUrl: z
    .string()
    .max(500)
    .refine(
      (value) => value === '' || /^https?:\/\//i.test(value),
      'Base URL 仅支持 http/https',
    )
    .optional(),
  model: z
    .string()
    .max(200)
    .refine((value) => value === '' || value.trim().length > 0, '模型不能为空')
    .optional(),
  timeoutMs: z.number().int().min(5000).max(120000).optional(),
});

export interface AiBaseConfig {
  baseUrl: string;
  model: string;
  timeoutMs: number;
}

// AI 基础插件：只保存非敏感的模型配置；API Key 与网络请求在主进程处理。
export async function aiCorePlugin(
  _ctx: Context,
  config: KernelPluginConfig,
): Promise<void> {
  const service = config.configService as PluginConfigService | undefined;
  if (!service) throw new Error('ai-core: 缺少 configService');

  function read(): AiBaseConfig {
    const values = (service!.get() ?? {}) as Record<string, unknown>;
    return {
      baseUrl: typeof values.baseUrl === 'string' ? values.baseUrl : '',
      model: typeof values.model === 'string' ? values.model : '',
      timeoutMs:
        typeof values.timeoutMs === 'number'
          ? values.timeoutMs
          : DEFAULT_TIMEOUT_MS,
    };
  }

  config.register('ai.config.get', async () => read());

  config.register('ai.config.set', async (params) => {
    const input = configSetSchema.parse(params ?? {});
    if (input.baseUrl !== undefined) service!.set('baseUrl', input.baseUrl);
    if (input.model !== undefined) service!.set('model', input.model);
    if (input.timeoutMs !== undefined) service!.set('timeoutMs', input.timeoutMs);
    return read();
  });
}
