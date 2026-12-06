import type { Context } from 'cordis';
import type { KernelPluginConfig } from '@workbench/kernel';

export function pingPlugin(
  _ctx: Context,
  config: KernelPluginConfig,
): void {
  const greeting =
    typeof config.greeting === 'string' ? config.greeting : 'hello';

  config.provideService('demo.greeting', { greeting });

  config.register('app.ping', (params) => ({
    pong: true,
    params,
    greeting,
    at: new Date().toISOString(),
  }));
}
