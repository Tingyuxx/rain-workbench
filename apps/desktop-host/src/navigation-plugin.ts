import path from 'node:path';
import { z } from 'zod';
import type { Context } from 'cordis';
import type { KernelPluginConfig } from '@workbench/kernel';
import { fetchFavicon, fetchIconPack } from './navigation-icons';
import { checkLinks } from './navigation-status';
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
  kind: z.enum(['web', 'app', 'folder', 'file']).optional(),
  title: z.string().trim().min(1).max(100),
  url: z.string().min(1).max(2000),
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

const setGroupLayoutSchema = z.object({
  id: z.string().min(1),
  columns: z.number().int().min(0).max(6).optional(),
  display: z.enum(['card', 'compact']).optional(),
  collapsed: z.boolean().optional(),
});

const checkLinksSchema = z.object({
  ids: z.array(z.string().min(1)).max(500),
});

const fetchIconPackSchema = z.object({
  slug: z.string().min(1).max(64),
  source: z.enum(['dashboard', 'simple']),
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
    const icon =
      input.fetchIcon && (input.kind ?? 'web') === 'web'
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

  config.register('nav.setGroupLayout', (params) =>
    store.setGroupLayout(setGroupLayoutSchema.parse(params)),
  );

  config.register('nav.checkLinks', async (params) => {
    const { ids } = checkLinksSchema.parse(params);
    const wanted = new Set(ids);
    const data = await store.state();
    const links = data.links
      .filter((link) => wanted.has(link.id))
      .map((link) => ({ id: link.id, url: link.url, kind: link.kind }));
    return { results: await checkLinks(links) };
  });

  config.register('nav.fetchIconPack', async (params) => {
    const input = fetchIconPackSchema.parse(params);
    return { icon: await fetchIconPack(input.slug, input.source) };
  });
}
