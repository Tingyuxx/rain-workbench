import { describe, expect, it } from 'vitest';
import type { Note } from '../../apps/desktop-host/src/notes-format';
import { matchesQuery, parseQuery } from '../../apps/desktop-host/src/notes-search';

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: 'note-1',
    title: '项目笔记',
    tags: ['工作'],
    created: '2026-12-07T00:00:00.000Z',
    updated: '2026-12-07T00:00:00.000Z',
    excerpt: '',
    body: '这是一段正文，包含 v1.2 版本号',
    properties: { 状态: '进行中', 项目: '工作台' },
    ...overrides,
  };
}

function matches(note: Note, query: string): boolean {
  return matchesQuery(note, parseQuery(query));
}

describe('notes search syntax', () => {
  it('matches plain AND terms and phrases', () => {
    const note = makeNote();
    expect(matches(note, '项目 正文')).toBe(true);
    expect(matches(note, '项目 不存在')).toBe(false);
    expect(matches(note, '"一段正文"')).toBe(true);
  });

  it('supports exclusion for words, phrases and tags', () => {
    const note = makeNote();
    expect(matches(note, '项目 -草稿')).toBe(true);
    expect(matches(note, '项目 -正文')).toBe(false);
    expect(matches(note, '"一段正文" -"不存在的短语"')).toBe(true);
    expect(matches(note, '项目 -tag:工作')).toBe(false);
  });

  it('returns true for an empty query and skips a stray dash', () => {
    const note = makeNote();
    expect(matches(note, '')).toBe(true);
    expect(matches(note, '- 项目')).toBe(true);
  });

  it('supports tag, title and path prefixes', () => {
    const note = makeNote();
    expect(matches(note, 'tag:工作')).toBe(true);
    expect(matches(note, 'tag:生活')).toBe(false);
    expect(matches(note, 'title:笔记')).toBe(true);
    expect(matches(note, 'title:正文')).toBe(false);
    expect(matches(note, 'title:"项目笔记"')).toBe(true);
    expect(matches(note, 'path:项目')).toBe(true);
  });

  it('supports property filters and ignores prototype keys', () => {
    const note = makeNote();
    expect(matches(note, '[状态]')).toBe(true);
    expect(matches(note, '[状态:进行]')).toBe(true);
    expect(matches(note, '[状态:完成]')).toBe(false);
    expect(matches(note, '[不存在]')).toBe(false);
    expect(matches(note, '[constructor]')).toBe(false);
  });

  it('supports regex and rejects overlong or invalid patterns safely', () => {
    const note = makeNote();
    expect(matches(note, '/v\\d+\\.\\d+/')).toBe(true);
    expect(matches(note, '/v\\d+\\.\\d+/ -项目')).toBe(false);
    expect(matches(note, '/V\\d+\\.\\d+/')).toBe(false);
    expect(matches(note, '/V\\d+\\.\\d+/i')).toBe(true);
    expect(() => matches(note, '/[unclosed/')).not.toThrow();

    const longPattern = `/${'a'.repeat(201)}/`;
    expect(matches(note, longPattern)).toBe(false);
  });

  it('throws when the query has too many terms', () => {
    const note = makeNote();
    const query = Array.from({ length: 101 }, () => 'a').join(' ');
    expect(() => matches(note, query)).toThrow('查询条件过多');
  });

  it('ignores unknown prefixes as plain text', () => {
    const note = makeNote({ body: 'foo:bar 是普通文本' });
    expect(matches(note, 'foo:bar')).toBe(true);
  });

  it('rejects nested quantifier regex to avoid catastrophic backtracking', () => {
    const terms = parseQuery('/(a+)+/');
    expect(terms.some((term) => term.kind === 'regex')).toBe(false);
  });
});
