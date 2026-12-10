import type { Context } from 'cordis';
import { describe, expect, it } from 'vitest';
import {
  createKernel,
  type KernelPluginConfig,
} from '@workbench/kernel';

describe('WorkbenchKernel', () => {
  it('loads a Cordis plugin and invokes a registered method', async () => {
    const kernel = await createKernel();

    await kernel.load({
      name: 'demo',
      apply(_ctx: Context, config: KernelPluginConfig) {
        config.register('app.ping', (params: unknown) => ({
          pong: true,
          params,
        }));
      },
    });

    await expect(kernel.invoke('app.ping', { x: 1 })).resolves.toEqual({
      pong: true,
      params: { x: 1 },
    });

    await kernel.dispose();
  });

  it('tracks which plugin registered each method', async () => {
    const kernel = await createKernel();

    await kernel.load(
      {
        name: 'owner-demo',
        apply(_ctx: Context, config: KernelPluginConfig) {
          config.register('demo.owned', () => 1);
        },
      },
      { owner: 'demo-plugin' },
    );

    expect(kernel.methodOwner('demo.owned')).toBe('demo-plugin');
    expect(kernel.methodOwner('demo.missing')).toBeUndefined();
    await kernel.dispose();
  });

  it('rejects unknown methods', async () => {
    const kernel = await createKernel();
    await expect(kernel.invoke('missing')).rejects.toThrow(
      'unknown method: missing',
    );
    await kernel.dispose();
  });

  it('clears handlers after dispose', async () => {
    const kernel = await createKernel();

    await kernel.load({
      name: 'demo',
      apply(_ctx: Context, config: KernelPluginConfig) {
        config.register('app.ping', (params: unknown) => params);
      },
    });

    await kernel.dispose();

    await expect(kernel.invoke('app.ping')).rejects.toThrow(
      'unknown method: app.ping',
    );
  });

  it('rejects duplicate handler registrations', async () => {
    const kernel = await createKernel();

    await expect(
      kernel.load({
        name: 'duplicate',
        apply(_ctx: Context, config: KernelPluginConfig) {
          config.register('dup', () => 1);
          config.register('dup', () => 2);
        },
      }),
    ).rejects.toThrow('duplicate handler: dup');

    await kernel.dispose();
  });

  it('cleans up handlers when plugin loading fails', async () => {
    const kernel = await createKernel();

    await expect(
      kernel.load({
        name: 'failing',
        apply(_ctx: Context, config: KernelPluginConfig) {
          config.register('leaked', () => 1);
          throw new Error('load failed');
        },
      }),
    ).rejects.toThrow('load failed');

    await expect(kernel.invoke('leaked')).rejects.toThrow(
      'unknown method: leaked',
    );

    await kernel.dispose();
  });

  it('provides and resolves services, clearing them on dispose', async () => {
    const kernel = await createKernel();

    await kernel.load({
      name: 'provider',
      apply(_ctx: Context, config: KernelPluginConfig) {
        config.provideService('demo.value', 42);
      },
    });

    await kernel.load({
      name: 'consumer',
      apply(_ctx: Context, config: KernelPluginConfig) {
        config.register('demo.get', () => config.getService('demo.value'));
      },
    });

    await expect(kernel.invoke('demo.get')).resolves.toBe(42);

    await kernel.dispose();
    await expect(kernel.invoke('demo.get')).rejects.toThrow(
      'unknown method: demo.get',
    );
  });

  it('keeps earlier handlers when a later plugin fails to load', async () => {
    const kernel = await createKernel();

    await kernel.load({
      name: 'ok',
      apply(_ctx: Context, config: KernelPluginConfig) {
        config.register('app.ok', () => 'ok');
      },
    });

    await expect(
      kernel.load({
        name: 'broken',
        apply() {
          throw new Error('boom');
        },
      }),
    ).rejects.toThrow('boom');

    await expect(kernel.invoke('app.ok')).resolves.toBe('ok');
    await kernel.dispose();
  });
});
