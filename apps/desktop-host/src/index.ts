import path from 'node:path';
import { z } from 'zod';
import { loadCompositionLayers } from '@workbench/app-boot';
import { createKernel, type KernelPlugin } from '@workbench/kernel';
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
import { pingPlugin } from './ping-plugin';

const pluginRegistry: Record<string, KernelPlugin> = {
  '@workbench/plugin-ping': pingPlugin,
  '@workbench/plugin-greeter': greeterPlugin,
  '@workbench/plugin-demo-ui': demoUiPlugin,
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

type PluginConfigStore = Map<string, Record<string, unknown>>;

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
    canLoad: (name) => Boolean(pluginRegistry[name]),
    load: async (row) => {
      await kernel.load(pluginRegistry[row.name], {
        ...row.config,
        logger: createLogger(row.id),
        configService: createConfigService(configStore, row.id),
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

  process.on('message', async (message: any) => {
    try {
      if (message?.type === 'shutdown') {
        try {
          await kernel.dispose();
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
    void kernel.dispose().finally(() => process.exit(0));
  });

  process.send?.({ type: 'ready' });
}

main().catch((error) => {
  console.error('[desktop-host]', error);
  process.exit(1);
});
