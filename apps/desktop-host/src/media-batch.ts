import { z } from 'zod';
import { normalizeTags } from './media-format';
import type { MediaStore } from './media-store';

export const batchSchema = z.object({
  ids: z.array(z.string().min(1).max(64)).min(1).max(500),
  action: z.enum(['addTag', 'removeTag', 'favorite', 'unfavorite', 'delete']),
  tag: z.string().max(40).optional(),
  force: z.boolean().optional(),
});

export type BatchInput = z.infer<typeof batchSchema>;

export interface BatchResult {
  updated: number;
  blocked: Array<{ id: string; notes: number }>;
}

export async function batchMedia(
  store: MediaStore,
  input: BatchInput,
): Promise<BatchResult> {
  const ids = [...new Set(input.ids)];
  const tag = input.tag?.trim();
  if (
    (input.action === 'addTag' || input.action === 'removeTag') &&
    !tag
  ) {
    throw new Error('缺少标签');
  }

  const assets = await store.list();
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  const blocked: BatchResult['blocked'] = [];
  let updated = 0;

  for (const id of ids) {
    const asset = byId.get(id);
    if (!asset) continue;

    if (input.action === 'delete') {
      const used = await store.usage(id);
      if (used.length > 0 && !input.force) {
        blocked.push({ id, notes: used.length });
        continue;
      }
      await store.delete(id, input.force ?? false);
      updated += 1;
      continue;
    }

    let tags = asset.tags;
    if (input.action === 'addTag') {
      tags = normalizeTags([...asset.tags, tag as string]);
    } else if (input.action === 'removeTag') {
      tags = asset.tags.filter((item) => item !== tag);
    }
    const favorite =
      input.action === 'favorite'
        ? true
        : input.action === 'unfavorite'
          ? false
          : asset.favorite;

    const tagsChanged =
      tags.length !== asset.tags.length ||
      tags.some((item, index) => item !== asset.tags[index]);
    if (!tagsChanged && favorite === asset.favorite) continue;

    await store.update({ id, tags, favorite });
    updated += 1;
  }

  return { updated, blocked };
}
