import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from './rpc';
import { errorMessage } from './notes-utils';
import type { NoteSummary } from './types';

function propertyKeysOf(notes: NoteSummary[]): string[] {
  const keys = new Set<string>();
  for (const note of notes) {
    for (const key of Object.keys(note.properties ?? {})) keys.add(key);
  }
  return [...keys].sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

export function useNotesList() {
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [allNotes, setAllNotes] = useState<NoteSummary[]>([]);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [propertyKeys, setPropertyKeys] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [propertyKey, setPropertyKey] = useState('');
  const [propertyValue, setPropertyValue] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const filtersRef = useRef({
    query: '',
    tag: '',
    propertyKey: '',
    propertyValue: '',
  });
  const tokenRef = useRef(0);

  const apply = useCallback((filtered: NoteSummary[], all: NoteSummary[]) => {
    setNotes(filtered);
    setAllNotes(all);
    setAllTags(
      [...new Set(all.flatMap((note) => note.tags))].sort((a, b) =>
        a.localeCompare(b),
      ),
    );
    setPropertyKeys(propertyKeysOf(all));
  }, []);

  const refreshList = useCallback(async (): Promise<NoteSummary[]> => {
    const token = ++tokenRef.current;
    const filter = filtersRef.current;
    const hasFilter = Boolean(
      filter.query.trim() || filter.tag.trim() || filter.propertyKey.trim(),
    );

    let all: NoteSummary[];
    let filtered: NoteSummary[];
    if (hasFilter) {
      const [searchResult, listResult] = await Promise.all([
        invoke<{ notes: NoteSummary[] }>('notes.search', {
          query: filter.query,
          tag: filter.tag,
          propertyKey: filter.propertyKey || undefined,
          propertyValue: filter.propertyValue || undefined,
        }),
        invoke<{ notes: NoteSummary[] }>('notes.list'),
      ]);
      filtered = searchResult.notes;
      all = listResult.notes;
    } else {
      // 无过滤条件时，搜索结果与列表一致，只需一次全量查询
      all = (await invoke<{ notes: NoteSummary[] }>('notes.list')).notes;
      filtered = all;
    }

    // 筛选防抖与保存后的刷新可能并发，只接受最新一次结果
    if (token === tokenRef.current) apply(filtered, all);
    return filtered;
  }, [apply]);

  useEffect(() => {
    let cancelled = false;
    const token = ++tokenRef.current;
    void (async () => {
      try {
        const all = await invoke<{ notes: NoteSummary[] }>('notes.list');
        if (cancelled || token !== tokenRef.current) return;
        apply(all.notes, all.notes);
      } catch (loadError) {
        if (!cancelled) setError(errorMessage(loadError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [apply]);

  useEffect(() => {
    filtersRef.current = {
      query,
      tag: tagFilter,
      propertyKey,
      propertyValue,
    };
    if (loading) return;

    const timer = setTimeout(() => {
      void refreshList().catch((searchError) =>
        setError(errorMessage(searchError)),
      );
    }, 250);
    return () => clearTimeout(timer);
  }, [query, tagFilter, propertyKey, propertyValue, loading, refreshList]);

  return {
    notes,
    allNotes,
    allTags,
    propertyKeys,
    query,
    setQuery,
    tagFilter,
    setTagFilter,
    propertyKey,
    setPropertyKey,
    propertyValue,
    setPropertyValue,
    loading,
    error,
    setError,
    refreshList,
  };
}
