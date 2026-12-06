import type { Context } from 'cordis';
import type { KernelPluginConfig } from '@workbench/kernel';

export function pingPlugin(
  _ctx: Context,
  config: KernelPluginConfig,
): void {
  config.register('app.ping', (params) => ({
    pong: true,
    params,
    at: new Date().toISOString(),
  }));
}
