import type { NoteSummary } from './types';

export type SortDirection = 'asc' | 'desc';

export interface SortSpec {
  key: string;
  direction: SortDirection;
}

export interface BoardGroup {
  value: string;
  notes: NoteSummary[];
}

export function collectPropertyKeys(notes: NoteSummary[]): string[] {
  const usage = new Map<string, number>();
  for (const note of notes) {
    for (const key of Object.keys(note.properties ?? {})) {
      usage.set(key, (usage.get(key) ?? 0) + 1);
    }
  }
  return [...usage.entries()]
    .sort(
      ([keyA, countA], [keyB, countB]) =>
        countB - countA || keyA.localeCompare(keyB, 'zh-CN'),
    )
    .map(([key]) => key);
}

export function filterViewNotes(
  notes: NoteSummary[],
  propertyKey: string,
  propertyValue: string,
): NoteSummary[] {
  if (!propertyKey) return notes;
  const needle = propertyValue.trim().toLowerCase();
  return notes.filter((note) => {
    if (!Object.prototype.hasOwnProperty.call(note.properties ?? {}, propertyKey)) {
      return false;
    }
    if (!needle) return true;
    return note.properties[propertyKey].toLowerCase().includes(needle);
  });
}

export function sortViewNotes(
  notes: NoteSummary[],
  spec: SortSpec,
): NoteSummary[] {
  const list = [...notes];
  const sign = spec.direction === 'asc' ? 1 : -1;
  return list.sort((a, b) => {
    if (spec.key === 'title') {
      return a.title.localeCompare(b.title, 'zh-CN') * sign;
    }
    if (spec.key === 'updated') {
      return (Date.parse(a.updated) - Date.parse(b.updated)) * sign;
    }
    if (spec.key.startsWith('prop:')) {
      const key = spec.key.slice(5);
      const left = a.properties?.[key] ?? '';
      const right = b.properties?.[key] ?? '';
      // 空值始终排在最后，与看板「未设置」一致
      if (!left && right) return 1;
      if (left && !right) return -1;
      return left.localeCompare(right, 'zh-CN') * sign;
    }
    return 0;
  });
}

export function groupNotesByProperty(
  notes: NoteSummary[],
  propertyKey: string,
): BoardGroup[] {
  if (!propertyKey) return [];
  const groups = new Map<string, NoteSummary[]>();
  for (const note of notes) {
    const value = note.properties?.[propertyKey]?.trim() ?? '';
    const list = groups.get(value) ?? [];
    list.push(note);
    groups.set(value, list);
  }

  return [...groups.entries()]
    .sort(([a], [b]) => {
      if (a === '') return 1;
      if (b === '') return -1;
      return a.localeCompare(b, 'zh-CN');
    })
    .map(([value, groupNotes]) => ({
      value,
      notes: sortViewNotes(groupNotes, {
        key: 'updated',
        direction: 'desc',
      }),
    }));
}
