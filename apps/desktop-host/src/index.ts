import path from 'node:path';
import type { Context } from 'cordis';
import { z } from 'zod';
import { loadCompositionLayers } from '@workbench/app-boot';
import {
  createKernel,
  type KernelPlugin,
  type KernelPluginConfig,
} from '@workbench/kernel';
import {
  pluginDataDir,
  SHARED_STORAGE_SERVICE,
  SharedStore,
} from '@workbench/storage';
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
import { aiCorePlugin } from './ai-plugin';
import { runBackupDelete } from './backup-delete';
import { runBackupPreview } from './backup-plan';
import { cancelBackupRequest, runBackupCreate } from './backup-rpc';
import { financeStorePlugin } from './finance-plugin';
import { habitsV4Plugin } from './habits-v4-plugin';
import { mediaStorePlugin } from './media-plugin';
import { navigationStorePlugin } from './navigation-plugin';
import { PluginConfigStore } from './plugin-config';
import { filterUiMethods } from './plugin-auth';
import { notesStorePlugin } from './notes-plugin';
import { notesUiPlugin } from './notes-ui-plugin';
import { WorkerSupervisor } from './worker-supervisor';

const pluginRegistry: Record<string, KernelPlugin> = {
  '@workbench/plugin-notes-store': notesStorePlugin,
  '@workbench/plugin-notes-ui': notesUiPlugin,
  '@workbench/plugin-media-store': mediaStorePlugin,
  '@workbench/plugin-nav-store': navigationStorePlugin,
  '@workbench/plugin-habits-store': habitsV4Plugin,
  '@workbench/plugin-finance-store': financeStorePlugin,
  '@workbench/plugin-ai-core': aiCorePlugin,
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

function createLogger(pluginId: string) {
  const prefix = `[plugin:${pluginId}]`;
  return {
    info: (...args: unknown[]) => console.log(prefix, ...args),
    warn: (...args: unknown[]) => console.warn(prefix, ...args),
    error: (...args: unknown[]) => console.error(prefix, ...args),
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
  const configStore = new PluginConfigStore(path.join(profileDir, 'data'));

  // 共享 KV 服务，供各插件通过 getService 使用（worker 插件暂不可用）
  const sharedStore = new SharedStore(
    path.join(profileDir, 'data', '_shared', 'storage.db'),
  );
  await kernel.load({
    name: 'workbench-shared-storage',
    apply(_ctx: Context, config: KernelPluginConfig) {
      config.provideService(SHARED_STORAGE_SERVICE, sharedStore);
    },
  });
  const initial = currentLayers();

  const composition = await loadCompositionLayers(initial.layers, {
    canLoad: (row) => {
      const kind = row.kind ?? (row.ui ? 'ui' : 'host');
      if (kind === 'worker' || kind === 'ui') return true;
      return Boolean(pluginRegistry[row.name]);
    },
    load: async (row) => {
      const kind = row.kind ?? (row.ui ? 'ui' : 'host');
      // UI 插件由渲染层按 ui.entry 注册，不需要宿主模块
      if (kind === 'ui') return;
      const logger = createLogger(row.id);
      const configService = configStore.service(row.id);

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
          owner: row.id,
          logger,
          configService,
        });
        return;
      }

      const plugin = pluginRegistry[row.name];

      if (!plugin) {
        throw new Error(`plugin module not found: ${row.name}`);
      }

      await kernel.load(plugin, {
        ...row.config,
        owner: row.id,
        logger,
        configService,
        dataDir: pluginDataDir(profileDir, row.id),
        profileDir,
      });
    },
  });

  const pluginReferences = composition.references;

  for (const diagnostic of composition.diagnostics) {
    const log = diagnostic.level === 'error' ? console.error : console.warn;
    log(`[bundle] ${diagnostic.message}`);
  }

  console.log(
    `[desktop-host] bundles: ${bundles.map((bundle) => bundle.id).join(', ') || '(none)'}; loaded ${composition.loaded.length} plugin(s), skipped ${composition.skipped.length}`,
  );

  const router = createRouter({
    'notes.info': (params) => kernel.invoke('notes.info', params),
    'notes.list': (params) => kernel.invoke('notes.list', params),
    'notes.read': (params) => kernel.invoke('notes.read', params),
    'notes.create': (params) => kernel.invoke('notes.create', params),
    'notes.save': (params) => kernel.invoke('notes.save', params),
    'notes.delete': (params) => kernel.invoke('notes.delete', params),
    'notes.search': (params) => kernel.invoke('notes.search', params),
    'notes.links': (params) => kernel.invoke('notes.links', params),
    'notes.resolve': (params) => kernel.invoke('notes.resolve', params),
    'notes.setProperty': (params) => kernel.invoke('notes.setProperty', params),
    'notes.templates': (params) => kernel.invoke('notes.templates', params),
    'notes.tasks': (params) => kernel.invoke('notes.tasks', params),
    'notes.history': (params) => kernel.invoke('notes.history', params),
    'media.import': (params) => kernel.invoke('media.import', params),
    'media.importBegin': (params) => kernel.invoke('media.importBegin', params),
    'media.importChunk': (params) => kernel.invoke('media.importChunk', params),
    'media.importFinish': (params) =>
      kernel.invoke('media.importFinish', params),
    'media.importAbort': (params) => kernel.invoke('media.importAbort', params),
    'media.list': (params) => kernel.invoke('media.list', params),
    'media.search': (params) => kernel.invoke('media.search', params),
    'media.update': (params) => kernel.invoke('media.update', params),
    'media.batch': (params) => kernel.invoke('media.batch', params),
    'media.tags': (params) => kernel.invoke('media.tags', params),
    'media.usage': (params) => kernel.invoke('media.usage', params),
    'media.delete': (params) => kernel.invoke('media.delete', params),

    'nav.state': (params) => kernel.invoke('nav.state', params),
    'nav.saveGroup': (params) => kernel.invoke('nav.saveGroup', params),
    'nav.deleteGroup': (params) => kernel.invoke('nav.deleteGroup', params),
    'nav.saveLink': (params) => kernel.invoke('nav.saveLink', params),
    'nav.deleteLink': (params) => kernel.invoke('nav.deleteLink', params),
    'nav.reorderGroups': (params) => kernel.invoke('nav.reorderGroups', params),
    'nav.moveLink': (params) => kernel.invoke('nav.moveLink', params),
    'nav.fetchIcon': (params) => kernel.invoke('nav.fetchIcon', params),
    'nav.setGroupLayout': (params) =>
      kernel.invoke('nav.setGroupLayout', params),
    'nav.checkLinks': (params) => kernel.invoke('nav.checkLinks', params),
    'nav.fetchIconPack': (params) =>
      kernel.invoke('nav.fetchIconPack', params),

    'habits.state': (params) => kernel.invoke('habits.state', params),
    'habits.month': (params) => kernel.invoke('habits.month', params),
    'habits.year': (params) => kernel.invoke('habits.year', params),
    'habits.saveHabit': (params) => kernel.invoke('habits.saveHabit', params),
    'habits.deleteHabit': (params) =>
      kernel.invoke('habits.deleteHabit', params),
    'habits.archiveHabit': (params) =>
      kernel.invoke('habits.archiveHabit', params),
    'habits.reorderHabits': (params) =>
      kernel.invoke('habits.reorderHabits', params),
    'habits.saveGroup': (params) => kernel.invoke('habits.saveGroup', params),
    'habits.deleteGroup': (params) =>
      kernel.invoke('habits.deleteGroup', params),
    'habits.saveLog': (params) => kernel.invoke('habits.saveLog', params),
    'habits.removeLog': (params) => kernel.invoke('habits.removeLog', params),
    'habits.saveQuick': (params) => kernel.invoke('habits.saveQuick', params),
    'habits.removeQuick': (params) =>
      kernel.invoke('habits.removeQuick', params),
    'habits.saveSettings': (params) =>
      kernel.invoke('habits.saveSettings', params),
    'habits.exportJson': (params) => kernel.invoke('habits.exportJson', params),
    'habits.exportCsv': (params) => kernel.invoke('habits.exportCsv', params),
    'habits.importPreview': (params) =>
      kernel.invoke('habits.importPreview', params),
    'habits.importApply': (params) =>
      kernel.invoke('habits.importApply', params),

    'finance.state': (params) => kernel.invoke('finance.state', params),
    'finance.month': (params) => kernel.invoke('finance.month', params),
    'finance.year': (params) => kernel.invoke('finance.year', params),
    'finance.suggestions': (params) =>
      kernel.invoke('finance.suggestions', params),
    'finance.transactions': (params) =>
      kernel.invoke('finance.transactions', params),
    'finance.presets': (params) => kernel.invoke('finance.presets', params),
    'finance.savePreset': (params) =>
      kernel.invoke('finance.savePreset', params),
    'finance.deletePreset': (params) =>
      kernel.invoke('finance.deletePreset', params),
    'finance.saveAccount': (params) =>
      kernel.invoke('finance.saveAccount', params),
    'finance.archiveAccount': (params) =>
      kernel.invoke('finance.archiveAccount', params),
    'finance.saveCategory': (params) =>
      kernel.invoke('finance.saveCategory', params),
    'finance.archiveCategory': (params) =>
      kernel.invoke('finance.archiveCategory', params),
    'finance.saveTransaction': (params) =>
      kernel.invoke('finance.saveTransaction', params),
    'finance.deleteTransaction': (params) =>
      kernel.invoke('finance.deleteTransaction', params),
    'finance.adjustBalance': (params) =>
      kernel.invoke('finance.adjustBalance', params),
    'finance.previewCsv': (params) =>
      kernel.invoke('finance.previewCsv', params),
    'finance.importCsv': (params) =>
      kernel.invoke('finance.importCsv', params),
    'finance.undoImport': (params) =>
      kernel.invoke('finance.undoImport', params),

    'ai.config.get': (params) => kernel.invoke('ai.config.get', params),
    'ai.config.set': (params) => kernel.invoke('ai.config.set', params),
    'backup.create': (params, context) => runBackupCreate(params, context, profileDir),
    'backup.preview': (params) => runBackupPreview(params, profileDir),
    'backup.delete': (params) => runBackupDelete(params),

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
        plugins: resolveCompositionLayers(layers).rows.map((row) => {
          if (!row.ui) {
            return {
              id: row.id,
              name: row.name,
              enabled: !row.disabled,
              config: row.config,
            };
          }
          const ui = {
            ...row.ui,
            methods: filterUiMethods({
              uiId: row.id,
              methods: row.ui.methods ?? [],
              references: pluginReferences,
              methodOwner: (method) => kernel.methodOwner(method),
            }),
          };
          return {
            id: row.id,
            name: row.name,
            enabled: !row.disabled,
            config: row.config,
            ui,
          };
        }),
      };
    },

    'bundle.toggle': async (params) => {
      const { id, enabled } = toggleSchema.parse(params);
      if (!bundleIds.includes(id)) {
        throw new Error(`unknown bundle: ${id}`);
      }
      await toggleBundle(profileDir, bundles, id, enabled);
      return { ok: true, restartRequired: true };
    },

    'plugin.toggle': async (params) => {
      const { id, enabled } = toggleSchema.parse(params);
      const { layers } = currentLayers();
      const rows = resolveCompositionLayers(layers).rows;
      if (!rows.some((row) => row.id === id)) {
        throw new Error(`unknown plugin: ${id}`);
      }
      await togglePlugin(profileDir, id, enabled);
      return { ok: true, restartRequired: true };
    },
  });

  async function shutdown(): Promise<void> {
    try {
      await workerSupervisor.stopAll();
    } catch (error) {
      console.error('[desktop-host] 停止 worker 失败:', error);
    }
    try {
      await kernel.dispose();
    } finally {
      try {
        // dispose 钩子里可能还会写配置，落盘放在最后
        await configStore.flush();
      } finally {
        sharedStore.close();
      }
    }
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

      if (message?.type === 'rpc:cancel') { cancelBackupRequest(String(message.id ?? '')); return; }
      if (message?.type !== 'rpc') return;
      const response = await handleRequest(router, message.request, { send: (out) => process.send?.(out) });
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
