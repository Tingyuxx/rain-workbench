import { Context, type Component } from 'cordis';

export type KernelHandler = (params?: unknown) => unknown | Promise<unknown>;

export interface KernelPluginConfig {
  register: (method: string, handler: KernelHandler) => () => void;
  [key: string]: unknown;
}

export type KernelPlugin = Component;

export interface WorkbenchKernel {
  readonly ctx: Context;
  load(plugin: KernelPlugin, config?: Record<string, unknown>): Promise<void>;
  invoke(method: string, params?: unknown): Promise<unknown>;
  dispose(): Promise<void>;
}

export async function createKernel(): Promise<WorkbenchKernel> {
  const ctx = new Context();
  const handlers = new Map<string, KernelHandler>();
  const disposers = new Set<() => void>();

  const register = (
    method: string,
    handler: KernelHandler,
  ): (() => void) => {
    if (handlers.has(method)) {
      throw new Error(`duplicate handler: ${method}`);
    }

    handlers.set(method, handler);
    const dispose = () => {
      handlers.delete(method);
      disposers.delete(dispose);
    };
    disposers.add(dispose);
    return dispose;
  };

  const load = async (
    plugin: KernelPlugin,
    config: Record<string, unknown> = {},
  ): Promise<void> => {
    try {
      await ctx.use(plugin, { ...config, register } as never);
    } catch (error) {
      handlers.clear();
      disposers.clear();
      throw error;
    }
  };

  const invoke = async (
    method: string,
    params?: unknown,
  ): Promise<unknown> => {
    const handler = handlers.get(method);
    if (!handler) {
      throw new Error(`unknown method: ${method}`);
    }
    return handler(params);
  };

  const dispose = async (): Promise<void> => {
    for (const disposer of disposers) {
      disposer();
    }
    disposers.clear();
    handlers.clear();
    await ctx.fiber.dispose();
  };

  return { ctx, load, invoke, dispose };
}
