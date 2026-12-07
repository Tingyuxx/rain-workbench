import { describe, expect, it } from 'vitest';
import {
  collectPropertyKeys,
  filterViewNotes,
  groupNotesByProperty,
  sortViewNotes,
} from '../../apps/notes-ui/src/notes-views';
import type { NoteSummary } from '../../apps/notes-ui/src/types';

function makeNote(
  id: string,
  title: string,
  properties: Record<string, string>,
  updated = '2026-12-07T00:00:00.000Z',
): NoteSummary {
  return {
    id,
    title,
    tags: [],
    created: updated,
    updated,
    excerpt: '',
    properties,
  };
}

const notes: NoteSummary[] = [
  makeNote('a', 'Alpha', { 状态: '进行中', 优先级: 'B' }, '2026-12-01T00:00:00.000Z'),
  makeNote('b', 'Bravo', { 状态: '完成', 优先级: 'A' }, '2026-12-03T00:00:00.000Z'),
  makeNote('c', 'Charlie', { 状态: '进行中' }, '2026-12-02T00:00:00.000Z'),
  makeNote('d', 'Delta', {}, '2026-12-04T00:00:00.000Z'),
];

describe('notes view helpers', () => {
  it('collects property keys by usage then name', () => {
    expect(collectPropertyKeys(notes)).toEqual(['状态', '优先级']);
  });

  it('filters by property existence and value', () => {
    expect(filterViewNotes(notes, '状态', '').map((note) => note.id)).toEqual([
      'a',
      'b',
      'c',
    ]);
    expect(
      filterViewNotes(notes, '状态', '进行').map((note) => note.id),
    ).toEqual(['a', 'c']);
    expect(filterViewNotes(notes, '不存在', '')).toEqual([]);
    expect(filterViewNotes(notes, '', '')).toHaveLength(4);
  });

  it('sorts by title, updated and property values', () => {
    expect(
      sortViewNotes(notes, { key: 'title', direction: 'asc' }).map(
        (note) => note.id,
      ),
    ).toEqual(['a', 'b', 'c', 'd']);
    expect(
      sortViewNotes(notes, { key: 'updated', direction: 'desc' }).map(
        (note) => note.id,
      ),
    ).toEqual(['d', 'b', 'c', 'a']);
    expect(
      sortViewNotes(notes, {
        key: 'prop:优先级',
        direction: 'asc',
      }).map((note) => note.id),
    ).toEqual(['c', 'd', 'b', 'a']);
  });

  it('groups by property with unset last', () => {
    const groups = groupNotesByProperty(notes, '状态');
    expect(groups.map((group) => group.value)).toEqual([
      '进行中',
      '完成',
      '',
    ]);
    expect(groups[2].notes.map((note) => note.id)).toEqual(['d']);
  });
});
