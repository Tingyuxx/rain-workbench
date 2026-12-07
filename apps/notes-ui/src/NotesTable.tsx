import { useEffect, useMemo, useRef, useState } from 'react';
import { formatTime } from './notes-utils';
import { sortViewNotes, type SortSpec } from './notes-views';
import type { NoteSummary } from './types';

interface NotesTableProps {
  notes: NoteSummary[];
  propertyKeys: string[];
  busyNoteId: string | null;
  onOpenNote: (id: string) => void;
  onEditProperty: (
    noteId: string,
    key: string,
    value: string,
  ) => Promise<string | null>;
}

interface EditingCell {
  noteId: string;
  key: string;
  draft: string;
  original: string;
}

const SORT_STORAGE_KEY = 'notes.view.sort';

function readSort(): SortSpec {
  try {
    const raw = localStorage.getItem(SORT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SortSpec;
      if (parsed && typeof parsed.key === 'string') return parsed;
    }
  } catch {
    // 忽略损坏的本地设置
  }
  return { key: 'updated', direction: 'desc' };
}

export function NotesTable({
  notes,
  propertyKeys,
  busyNoteId,
  onOpenNote,
  onEditProperty,
}: NotesTableProps) {
  const [sort, setSort] = useState<SortSpec>(readSort);
  const [editing, setEditing] = useState<EditingCell | null>(null);
  const [error, setError] = useState('');
  const editingRef = useRef<EditingCell | null>(null);

  useEffect(() => {
    localStorage.setItem(SORT_STORAGE_KEY, JSON.stringify(sort));
  }, [sort]);

  const sorted = useMemo(() => sortViewNotes(notes, sort), [notes, sort]);

  function toggleSort(key: string): void {
    setSort((current) =>
      current.key === key
        ? {
            key,
            direction: current.direction === 'asc' ? 'desc' : 'asc',
          }
        : {
            key,
            direction: key === 'updated' ? 'desc' : 'asc',
          },
    );
  }

  function sortMark(key: string): string {
    if (sort.key !== key) return '';
    return sort.direction === 'asc' ? ' ↑' : ' ↓';
  }

  function beginEdit(note: NoteSummary, key: string): void {
    if (busyNoteId) return;
    const original = note.properties?.[key] ?? '';
    const cell = { noteId: note.id, key, draft: original, original };
    editingRef.current = cell;
    setEditing(cell);
    setError('');
  }

  function updateDraft(value: string): void {
    const current = editingRef.current;
    if (!current) return;
    const next = { ...current, draft: value };
    editingRef.current = next;
    setEditing(next);
  }

  async function commitEdit(): Promise<void> {
    const current = editingRef.current;
    if (!current) return;
    editingRef.current = null;
    const value = current.draft.trim();
    if (value === current.original) {
      setEditing(null);
      return;
    }
    const message = await onEditProperty(current.noteId, current.key, value);
    if (message) {
      // 保存失败时保留输入，便于修正后重试
      editingRef.current = current;
      setEditing(current);
      setError(message);
      return;
    }
    setError('');
    setEditing(null);
  }

  function cancelEdit(): void {
    editingRef.current = null;
    setEditing(null);
    setError('');
  }

  return (
    <div className="notes-table-wrap">
      {error && <p className="notes-table-error">{error}</p>}
      <table className="notes-table" data-testid="notes-table">
        <thead>
          <tr>
            <th>
              <button
                className="notes-table-sort"
                data-testid="notes-table-sort-title"
                onClick={() => toggleSort('title')}
              >
                标题{sortMark('title')}
              </button>
            </th>
            <th>标签</th>
            <th>
              <button
                className="notes-table-sort"
                data-testid="notes-table-sort-updated"
                onClick={() => toggleSort('updated')}
              >
                更新时间{sortMark('updated')}
              </button>
            </th>
            {propertyKeys.map((key) => (
              <th key={key}>
                <button
                  className="notes-table-sort"
                  data-testid={`notes-table-sort-${key}`}
                  onClick={() => toggleSort(`prop:${key}`)}
                >
                  {key}
                  {sortMark(`prop:${key}`)}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((note) => (
            <tr key={note.id}>
              <td>
                <button
                  className="notes-table-title"
                  data-testid={`notes-table-title-${note.id}`}
                  disabled={Boolean(busyNoteId)}
                  onClick={() => onOpenNote(note.id)}
                >
                  {note.title}
                </button>
              </td>
              <td className="notes-table-tags">
                {note.tags.length > 0 ? note.tags.join(' · ') : '—'}
              </td>
              <td className="notes-table-time">{formatTime(note.updated)}</td>
              {propertyKeys.map((key) => {
                const value = note.properties?.[key] ?? '';
                const isEditing =
                  editing?.noteId === note.id && editing.key === key;
                return (
                  <td key={key}>
                    {isEditing ? (
                      <input
                        className="notes-table-cell-input"
                        data-testid={`notes-table-cell-${note.id}-${key}-input`}
                        value={editing.draft}
                        autoFocus
                        maxLength={1000}
                        disabled={Boolean(busyNoteId)}
                        onChange={(event) => updateDraft(event.target.value)}
                        onBlur={() => void commitEdit()}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            void commitEdit();
                          } else if (event.key === 'Escape') {
                            event.preventDefault();
                            cancelEdit();
                          }
                        }}
                      />
                    ) : (
                      <button
                        className={`notes-table-cell${value ? '' : ' empty'}`}
                        data-testid={`notes-table-cell-${note.id}-${key}`}
                        title={value || '点击编辑'}
                        disabled={Boolean(busyNoteId)}
                        onClick={() => beginEdit(note, key)}
                      >
                        {value || '—'}
                      </button>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
