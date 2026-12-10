import { z } from 'zod';
import { normalizeTags } from './media-format';
import type { MediaStore } from './media-store';

export const tagsSchema = z.object({
  action: z.enum(['summary', 'rename', 'delete']),
  kind: z.enum(['image', 'video']).optional(),
  from: z.string().max(40).optional(),
  to: z.string().max(40).optional(),
  tag: z.string().max(40).optional(),
});

export type TagsInput = z.infer<typeof tagsSchema>;

export type TagsResult =
  | { tags: Array<{ tag: string; count: number }> }
  | { updated: number };

export async function manageTags(
  store: MediaStore,
  input: TagsInput,
): Promise<TagsResult> {
  const assets = await store.list(input.kind);

  if (input.action === 'summary') {
    const counts = new Map<string, number>();
    for (const asset of assets) {
      for (const tag of asset.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return {
      tags: [...counts.entries()]
        .map(([tag, count]) => ({ tag, count }))
        .sort(
          (a, b) =>
            b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN'),
        ),
    };
  }

  if (input.action === 'rename') {
    const from = input.from?.trim();
    const to = input.to?.trim();
    if (!from || !to) throw new Error('缺少标签');
    if (from === to) return { updated: 0 };

    const updates: Array<{ id: string; tags: string[] }> = [];
    for (const asset of assets) {
      if (!asset.tags.includes(from)) continue;
      updates.push({
        id: asset.id,
        tags: normalizeTags(
          asset.tags.map((tag) => (tag === from ? to : tag)),
        ),
      });
    }
    // 整批标签修改放在一个事务里，避免中途失败留下半更新
    await store.updateMany(updates);
    return { updated: updates.length };
  }

  const tag = input.tag?.trim();
  if (!tag) throw new Error('缺少标签');

  const updates = assets
    .filter((asset) => asset.tags.includes(tag))
    .map((asset) => ({
      id: asset.id,
      tags: asset.tags.filter((item) => item !== tag),
    }));
  await store.updateMany(updates);
  return { updated: updates.length };
}
