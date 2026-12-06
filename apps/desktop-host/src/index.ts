import fs from 'node:fs';
import path from 'node:path';
import { loadComposition } from '@workbench/app-boot';
import { createKernel, type KernelPlugin } from '@workbench/kernel';
import { createRouter, handleRequest } from '@workbench/ipc';
import {
  parsePatch,
  type PatchEntry,
} from '@workbench/shared/bundle/patch';
import { pingPlugin } from './ping-plugin';

const pluginRegistry: Record<string, KernelPlugin> = {
  '@workbench/plugin-ping': pingPlugin,
};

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

function readPatchFile(filePath: string): PatchEntry[] {
  return parsePatch(fs.readFileSync(filePath, 'utf8'));
}

function readCompositionLayers(): PatchEntry[][] {
  const layers: PatchEntry[][] = [];
  const bundlesDir = process.env.WORKBENCH_BUNDLES_DIR;

  if (bundlesDir && fs.existsSync(bundlesDir)) {
    const bundleDirs = fs
      .readdirSync(bundlesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const bundle of bundleDirs) {
      const patchPath = path.join(
        bundlesDir,
        bundle.name,
        'workbench.patch.yml',
      );
      if (fs.existsSync(patchPath)) {
        layers.push(readPatchFile(patchPath));
      }
    }
  }

  const userPatch = process.env.WORKBENCH_USER_PATCH;
  if (userPatch && fs.existsSync(userPatch)) {
    layers.push(readPatchFile(userPatch));
  }

  return layers;
}

async function main(): Promise<void> {
  const kernel = await createKernel();
  const configStore: PluginConfigStore = new Map();

  const composition = await loadComposition(readCompositionLayers(), {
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
    `[desktop-host] loaded ${composition.loaded.length} plugin(s), skipped ${composition.skipped.length}`,
  );

  const router = createRouter({
    'app.ping': (params) => kernel.invoke('app.ping', params),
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
