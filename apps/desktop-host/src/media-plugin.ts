import path from 'node:path';
import type { Context } from 'cordis';
import type { KernelPluginConfig } from '@workbench/kernel';
import {
  deleteSchema,
  importAbortSchema,
  importBeginSchema,
  importChunkSchema,
  importFinishSchema,
  importSchema,
  listSchema,
  searchSchema,
  updateSchema,
} from './media-format';
import { batchMedia, batchSchema } from './media-batch';
import { manageTags, tagsSchema } from './media-tags';
import { MediaStore } from './media-store';

export async function mediaStorePlugin(
  _ctx: Context,
  config: KernelPluginConfig,
): Promise<void> {
  const dataDir =
    typeof config.dataDir === 'string'
      ? config.dataDir
      : path.join(process.cwd(), '.workbench-data', 'media-store');
  const store = new MediaStore(dataDir);
  await store.init();

  config.register('media.import', (params) =>
    store.import(importSchema.parse(params) as Parameters<MediaStore['import']>[0]),
  );
  config.register('media.importBegin', (params) =>
    store.importBegin(
      importBeginSchema.parse(params) as Parameters<
        MediaStore['importBegin']
      >[0],
    ),
  );
  config.register('media.importChunk', (params) =>
    store.importChunk(
      importChunkSchema.parse(params) as Parameters<
        MediaStore['importChunk']
      >[0],
    ),
  );
  config.register('media.importFinish', (params) =>
    store.importFinish(
      importFinishSchema.parse(params) as Parameters<
        MediaStore['importFinish']
      >[0],
    ),
  );
  config.register('media.importAbort', (params) =>
    store.importAbort(
      importAbortSchema.parse(params) as Parameters<
        MediaStore['importAbort']
      >[0],
    ),
  );
  config.register('media.list', async (params) => ({
    assets: await store.list(listSchema.parse(params ?? {}).kind),
  }));
  config.register('media.search', async (params) => ({
    assets: await store.search(searchSchema.parse(params ?? {})),
  }));
  config.register('media.update', (params) =>
    store.update(updateSchema.parse(params)),
  );
  config.register('media.batch', (params) =>
    batchMedia(store, batchSchema.parse(params)),
  );
  config.register('media.tags', (params) =>
    manageTags(store, tagsSchema.parse(params)),
  );
  config.register('media.usage', async (params) => ({
    notes: await store.usage(deleteSchema.parse(params).id),
  }));
  config.register('media.delete', async (params) => {
    const input = deleteSchema.parse(params);
    await store.delete(input.id, input.force ?? false);
    return { ok: true };
  });
}
