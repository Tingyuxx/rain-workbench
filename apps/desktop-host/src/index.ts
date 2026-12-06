import path from 'node:path';
import type { Context } from 'cordis';
import { z } from 'zod';
import { loadCompositionLayers } from '@workbench/app-boot';
import {
  createKernel,
  type KernelPlugin,
  type KernelPluginConfig,
} from '@workbench/kernel';
import { createRouter, handleRequest } from '@workbench/ipc';
import {
  resolveCompositionLayers,
  type PatchLayer,
} from '@workbench/shared/bundle/patch';
import {
  discoverBundles,
  readProfile,
  readUserPatch,
  toggleBundle,
  togglePlugin,
} from './profile-store';
import { demoUiPlugin } from './demo-ui-plugin';
import { greeterPlugin } from './greeter-plugin';
import { mediaStorePlugin } from './media-store';
import { notesStorePlugin } from './notes-store';
import { notesUiPlugin } from './notes-ui-plugin';
import { pingPlugin } from './ping-plugin';
import { WorkerSupervisor } from './worker-supervisor';

const pluginRegistry: Record<string, KernelPlugin> = {
  '@workbench/plugin-ping': pingPlugin,
  '@workbench/plugin-greeter': greeterPlugin,
  '@workbench/plugin-demo-ui': demoUiPlugin,
  '@workbench/plugin-notes-store': notesStorePlugin,
  '@workbench/plugin-notes-ui': notesUiPlugin,
  '@workbench/plugin-media-store': mediaStorePlugin,
};

const toggleSchema = z.object({
  id: z.string().min(1),
  enabled: z.boolean(),
});

const bundlesDir = process.env.WORKBENCH_BUNDLES_DIR;
const profileDir =
  process.env.WORKBENCH_PROFILE_DIR ??
  path.join(process.cwd(), '.workbench-profile');
const bundles = discoverBundles(bundlesDir);
const bundleIds = bundles.map((bundle) => bundle.id);
const workerSupervisor = new WorkerSupervisor();

type PluginConfigStore = Map<string, Record<string, unknown>>;

// 插件 id 用作数据目录名，只允许安全字符，防止路径穿越
const safeIdPattern = /^[A-Za-z0-9._-]+$/;

function isSafePluginId(id: string): boolean {
  return safeIdPattern.test(id) && id !== '.' && id !== '..';
}

function createLogger(pluginId: string) {
  const prefix = `[plugin:${pluginId}]`;
  return {
    info: (...args: unknown[]) => console.log(prefix, ...args),
    warn: (...args: unknown[]) => console.warn(prefix, ...args),
    error: (...args: unknown[]) => console.error(prefix, ...args),
  };
}

function createConfigService(store: PluginConfigStore, pluginId: string) {
  return {
    get: (key?: string) => {
      const values = store.get(pluginId) ?? {};
      return key === undefined ? values : values[key];
    },
    set: (key: string, value: unknown) => {
      const values = store.get(pluginId) ?? {};
      store.set(pluginId, { ...values, [key]: value });
    },
  };
}

function currentLayers(): {
  profile: ReturnType<typeof readProfile>;
  layers: PatchLayer[];
} {
  const profile = readProfile(profileDir, bundleIds);
  const userPatch = readUserPatch(profileDir);
  return {
    profile,
    layers: [
      ...bundles
        .filter((bundle) => profile.bundles.includes(bundle.id))
        .map((bundle) => ({
          source: bundle.id,
          entries: bundle.patch,
        })),
      { source: 'user', entries: userPatch },
    ],
  };
}

async function main(): Promise<void> {
  const kernel = await createKernel();
  const configStore: PluginConfigStore = new Map();
  const initial = currentLayers();

  const composition = await loadCompositionLayers(initial.layers, {
    canLoad: (row) => {
      const kind = row.kind ?? (row.ui ? 'ui' : 'host');
      if (kind === 'worker' || kind === 'ui') return true;
      return Boolean(pluginRegistry[row.name]);
    },
    load: async (row) => {
      const kind = row.kind ?? (row.ui ? 'ui' : 'host');
      const logger = createLogger(row.id);
      const configService = createConfigService(configStore, row.id);

      if (kind === 'worker') {
        const entry =
          typeof row.config.entry === 'string'
            ? row.config.entry
            : `${row.id}.js`;
        const handle = await workerSupervisor.start(
          row.id,
          path.resolve(__dirname, entry),
        );

        const adapter: KernelPlugin = {
          name: row.name,
          apply(_ctx: Context, pluginConfig: KernelPluginConfig) {
            for (const method of handle.methods) {
              pluginConfig.register(method, (params) =>
                workerSupervisor.call(row.id, method, params),
              );
            }
          },
        };

        await kernel.load(adapter, {
          ...row.config,
          logger,
          configService,
        });
        return;
      }

      const plugin =
        kind === 'ui'
          ? pluginRegistry[row.name] ?? demoUiPlugin
          : pluginRegistry[row.name];

      if (!plugin) {
        throw new Error(`plugin module not found: ${row.name}`);
      }

      if (!isSafePluginId(row.id)) {
        throw new Error(`plugin id 非法：${row.id}`);
      }

      await kernel.load(plugin, {
        ...row.config,
        logger,
        configService,
        dataDir: path.join(profileDir, 'data', row.id),
      });
    },
  });

  for (const diagnostic of composition.diagnostics) {
    const log = diagnostic.level === 'error' ? console.error : console.warn;
    log(`[bundle] ${diagnostic.message}`);
  }

  console.log(
    `[desktop-host] bundles: ${bundles.map((bundle) => bundle.id).join(', ') || '(none)'}; loaded ${composition.loaded.length} plugin(s), skipped ${composition.skipped.length}`,
  );

  const router = createRouter({
    'app.ping': (params) => kernel.invoke('app.ping', params),
    'app.greet': (params) => kernel.invoke('app.greet', params),
    'worker.echo': (params) => kernel.invoke('worker.echo', params),
    'worker.crash': (params) => kernel.invoke('worker.crash', params),
    'notes.info': (params) => kernel.invoke('notes.info', params),
    'notes.list': (params) => kernel.invoke('notes.list', params),
    'notes.read': (params) => kernel.invoke('notes.read', params),
    'notes.create': (params) => kernel.invoke('notes.create', params),
    'notes.save': (params) => kernel.invoke('notes.save', params),
    'notes.delete': (params) => kernel.invoke('notes.delete', params),
    'notes.search': (params) => kernel.invoke('notes.search', params),
    'notes.links': (params) => kernel.invoke('notes.links', params),
    'notes.resolve': (params) => kernel.invoke('notes.resolve', params),
    'media.import': (params) => kernel.invoke('media.import', params),
    'media.list': (params) => kernel.invoke('media.list', params),
    'media.search': (params) => kernel.invoke('media.search', params),
    'media.update': (params) => kernel.invoke('media.update', params),
    'media.usage': (params) => kernel.invoke('media.usage', params),
    'media.delete': (params) => kernel.invoke('media.delete', params),

    'bundle.list': () => {
      const profile = readProfile(profileDir, bundleIds);
      const userPatch = readUserPatch(profileDir);
      return {
        bundles: bundles.map((bundle) => ({
          id: bundle.id,
          name: bundle.name,
          enabled: profile.bundles.includes(bundle.id),
          pluginCount: resolveCompositionLayers([
            { source: bundle.id, entries: bundle.patch },
            { source: 'user', entries: userPatch },
          ]).rows.length,
        })),
      };
    },

    'plugin.list': () => {
      const { layers } = currentLayers();
      return {
        plugins: resolveCompositionLayers(layers).rows.map((row) => ({
          id: row.id,
          name: row.name,
          enabled: !row.disabled,
          config: row.config,
          ...(row.ui ? { ui: row.ui } : {}),
        })),
      };
    },

    'bundle.toggle': (params) => {
      const { id, enabled } = toggleSchema.parse(params);
      if (!bundleIds.includes(id)) {
        throw new Error(`unknown bundle: ${id}`);
      }
      toggleBundle(profileDir, bundles, id, enabled);
      return { ok: true, restartRequired: true };
    },

    'plugin.toggle': (params) => {
      const { id, enabled } = toggleSchema.parse(params);
      const { layers } = currentLayers();
      const rows = resolveCompositionLayers(layers).rows;
      if (!rows.some((row) => row.id === id)) {
        throw new Error(`unknown plugin: ${id}`);
      }
      togglePlugin(profileDir, id, enabled);
      return { ok: true, restartRequired: true };
    },
  });

  async function shutdown(): Promise<void> {
    await workerSupervisor.stopAll();
    await kernel.dispose();
  }

  process.on('message', async (message: any) => {
    try {
      if (message?.type === 'shutdown') {
        try {
          await shutdown();
        } finally {
          process.exit(0);
        }
      }

      if (message?.type !== 'rpc') return;

      const response = await handleRequest(router, message.request);
      process.send?.({ type: 'rpc:response', response });
    } catch (error) {
      console.error('[desktop-host] message handler failed:', error);
    }
  });

  process.on('disconnect', () => {
    void shutdown().finally(() => process.exit(0));
  });

  process.send?.({ type: 'ready' });
}

main().catch((error) => {
  console.error('[desktop-host]', error);
  process.exit(1);
});
