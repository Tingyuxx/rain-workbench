import { Context, type Component } from 'cordis';

export type KernelHandler = (params?: unknown) => unknown | Promise<unknown>;

export interface KernelPluginConfig {
  register: (method: string, handler: KernelHandler) => () => void;
  provideService: (name: string, value: unknown) => () => void;
  getService: (name: string) => unknown;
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
  const services = new Map<string, unknown>();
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

  const provideService = (
    name: string,
    value: unknown,
  ): (() => void) => {
    if (services.has(name)) {
      throw new Error(`duplicate service: ${name}`);
    }

    services.set(name, value);
    const dispose = () => {
      services.delete(name);
      disposers.delete(dispose);
    };
    disposers.add(dispose);
    return dispose;
  };

  const getService = (name: string): unknown => services.get(name);

  const load = async (
    plugin: KernelPlugin,
    config: Record<string, unknown> = {},
  ): Promise<void> => {
    try {
      await ctx.use(plugin, {
        ...config,
        register,
        provideService,
        getService,
      } as never);
    } catch (error) {
      handlers.clear();
      services.clear();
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
    services.clear();
    await ctx.fiber.dispose();
  };

  return { ctx, load, invoke, dispose };
}
