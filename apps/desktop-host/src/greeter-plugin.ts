import type { Context } from 'cordis';
import type { KernelPluginConfig } from '@workbench/kernel';

export function greeterPlugin(
  _ctx: Context,
  config: KernelPluginConfig,
): void {
  const service = config.getService('demo.greeting') as
    | { greeting?: string }
    | undefined;

  if (!service) {
    throw new Error('missing service: demo.greeting');
  }

  config.register('app.greet', (params) => ({
    greeting: service.greeting ?? 'hello',
    params,
    from: 'greeter',
  }));
}
