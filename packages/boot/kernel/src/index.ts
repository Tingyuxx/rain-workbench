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
  /** 返回注册该方法的插件 id（load 时由 config.owner 指定） */
  methodOwner(method: string): string | undefined;
  dispose(): Promise<void>;
}

export async function createKernel(): Promise<WorkbenchKernel> {
  const ctx = new Context();
  const handlers = new Map<string, KernelHandler>();
  const services = new Map<string, unknown>();
  const owners = new Map<string, string>();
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
      owners.delete(method);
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
    // 只回滚本次加载的注册；任一插件失败不应清空此前已加载的插件
    const handlerSnapshot = new Map(handlers);
    const serviceSnapshot = new Map(services);
    const ownerSnapshot = new Map(owners);
    const disposerSnapshot = new Set(disposers);
    const owner = typeof config.owner === 'string' ? config.owner : undefined;
    // 包装 register 记录方法归属，供宿主校验插件 UI 的调用权限
    const registerWithOwner = (
      method: string,
      handler: KernelHandler,
    ): (() => void) => {
      const dispose = register(method, handler);
      if (owner) owners.set(method, owner);
      return () => {
        owners.delete(method);
        dispose();
      };
    };
    try {
      await ctx.use(plugin, {
        ...config,
        register: registerWithOwner,
        provideService,
        getService,
      } as never);
    } catch (error) {
      handlers.clear();
      for (const [name, handler] of handlerSnapshot) {
        handlers.set(name, handler);
      }
      services.clear();
      for (const [name, service] of serviceSnapshot) {
        services.set(name, service);
      }
      owners.clear();
      for (const [name, value] of ownerSnapshot) {
        owners.set(name, value);
      }
      disposers.clear();
      for (const disposer of disposerSnapshot) {
        disposers.add(disposer);
      }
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

  const methodOwner = (method: string): string | undefined =>
    owners.get(method);

  const dispose = async (): Promise<void> => {
    for (const disposer of disposers) {
      disposer();
    }
    disposers.clear();
    handlers.clear();
    owners.clear();
    services.clear();
    await ctx.fiber.dispose();
  };

  return { ctx, load, invoke, methodOwner, dispose };
}
