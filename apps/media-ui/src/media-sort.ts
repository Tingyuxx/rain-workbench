import type { MediaAsset } from './types';

export type SortKey =
  | 'created-desc'
  | 'created-asc'
  | 'title-asc'
  | 'title-desc'
  | 'size-desc'
  | 'size-asc';

export function sortAssets(
  assets: MediaAsset[],
  key: SortKey,
): MediaAsset[] {
  const list = [...assets];
  switch (key) {
    case 'created-asc':
      return list.sort(
        (a, b) => Date.parse(a.created) - Date.parse(b.created),
      );
    case 'title-asc':
      return list.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
    case 'title-desc':
      return list.sort((a, b) => b.title.localeCompare(a.title, 'zh-CN'));
    case 'size-asc':
      return list.sort((a, b) => a.size - b.size);
    case 'size-desc':
      return list.sort((a, b) => b.size - a.size);
    default:
      return list.sort(
        (a, b) => Date.parse(b.created) - Date.parse(a.created),
      );
  }
}
