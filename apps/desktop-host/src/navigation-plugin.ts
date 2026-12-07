import path from 'node:path';
import { z } from 'zod';
import type { Context } from 'cordis';
import type { KernelPluginConfig } from '@workbench/kernel';
import { fetchFavicon } from './navigation-icons';
import { NavigationStore } from './navigation-store';

const httpUrl = z
  .string()
  .max(2000)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      return false;
    }
  }, '仅支持 http/https 网址');

const saveGroupSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(40),
});

const idSchema = z.object({ id: z.string().min(1) });

const saveLinkSchema = z.object({
  id: z.string().min(1).optional(),
  groupId: z.string().min(1).nullable().optional(),
  title: z.string().trim().min(1).max(100),
  url: httpUrl,
  description: z.string().max(200).optional(),
  icon: z.string().max(200_000).nullable().optional(),
  fetchIcon: z.boolean().optional(),
});

const reorderGroupsSchema = z.object({
  ids: z.array(z.string().min(1)).max(500),
});

const moveLinkSchema = z.object({
  id: z.string().min(1),
  groupId: z.string().min(1).nullable(),
  index: z.number().int().min(0).max(5000),
});

export async function navigationStorePlugin(
  _ctx: Context,
  config: KernelPluginConfig,
): Promise<void> {
  const dataDir =
    typeof config.dataDir === 'string'
      ? config.dataDir
      : path.join(process.cwd(), '.workbench-data', 'nav-store');
  const store = new NavigationStore(dataDir);

  config.register('nav.state', () => store.state());

  config.register('nav.saveGroup', (params) =>
    store.saveGroup(saveGroupSchema.parse(params)),
  );

  config.register('nav.deleteGroup', async (params) => {
    await store.deleteGroup(idSchema.parse(params).id);
    return { ok: true };
  });

  config.register('nav.saveLink', async (params) => {
    const input = saveLinkSchema.parse(params);
    const icon = input.fetchIcon
      ? ((await fetchFavicon(input.url)) ?? null)
      : input.icon;
    return store.saveLink({ ...input, icon });
  });

  config.register('nav.deleteLink', async (params) => {
    await store.deleteLink(idSchema.parse(params).id);
    return { ok: true };
  });

  config.register('nav.reorderGroups', async (params) => {
    await store.reorderGroups(reorderGroupsSchema.parse(params).ids);
    return { ok: true };
  });

  config.register('nav.moveLink', async (params) => {
    await store.moveLink(moveLinkSchema.parse(params));
    return { ok: true };
  });

  config.register('nav.fetchIcon', async (params) => {
    const { url } = z.object({ url: httpUrl }).parse(params);
    return { icon: await fetchFavicon(url) };
  });
}
