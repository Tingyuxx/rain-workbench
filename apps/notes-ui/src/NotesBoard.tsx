import { useEffect, useRef, useState } from 'react';
import { groupNotesByProperty } from './notes-views';
import type { NoteSummary } from './types';

interface NotesBoardProps {
  notes: NoteSummary[];
  propertyKeys: string[];
  groupKey: string;
  busyNoteId: string | null;
  onGroupKey: (key: string) => void;
  onOpenNote: (id: string) => void;
  onEditProperty: (
    noteId: string,
    key: string,
    value: string,
  ) => Promise<string | null>;
}

interface EditingValue {
  noteId: string;
  groupKey: string;
  draft: string;
  original: string;
}

export function NotesBoard({
  notes,
  propertyKeys,
  groupKey,
  busyNoteId,
  onGroupKey,
  onOpenNote,
  onEditProperty,
}: NotesBoardProps) {
  const groups = groupNotesByProperty(notes, groupKey);
  const [editing, setEditing] = useState<EditingValue | null>(null);
  const [error, setError] = useState('');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const editingRef = useRef<EditingValue | null>(null);

  // 切换分组属性时放弃未提交的卡片编辑，避免写错键
  useEffect(() => {
    editingRef.current = null;
    setEditing(null);
    setError('');
  }, [groupKey]);

  function beginEdit(note: NoteSummary): void {
    if (busyNoteId) return;
    const original = note.properties?.[groupKey] ?? '';
    const cell = { noteId: note.id, groupKey, draft: original, original };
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
    const message = await onEditProperty(
      current.noteId,
      current.groupKey,
      value,
    );
    if (message) {
      // 期间已切换分组或开始新的编辑时，不要把旧草稿写回界面
      if (current.groupKey === groupKey && !editingRef.current) {
        editingRef.current = current;
        setEditing(current);
        setError(message);
      }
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

  async function moveNote(noteId: string, value: string): Promise<void> {
    if (busyNoteId) return;
    const note = notes.find((item) => item.id === noteId);
    const current = note?.properties?.[groupKey]?.trim() ?? '';
    if (!note || current === value) return;
    const message = await onEditProperty(noteId, groupKey, value);
    setError(message ?? '');
  }

  function dropOn(value: string, fallbackId: string | null): void {
    const noteId = fallbackId;
    setDraggingId(null);
    setDropTarget(null);
    if (noteId) void moveNote(noteId, value);
  }

  return (
    <div className="notes-board" data-testid="notes-board">
      <div className="notes-board-controls">
        <label>
          分组属性
          <select
            data-testid="notes-board-group"
            value={groupKey}
            onChange={(event) => onGroupKey(event.target.value)}
          >
            {propertyKeys.map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
        </label>
        <span className="notes-board-hint">拖动卡片可换列</span>
      </div>

      {error && <p className="notes-board-error">{error}</p>}

      {propertyKeys.length === 0 ? (
        <p className="notes-board-empty">
          还没有自定义属性。先在笔记的「属性」里添加字段，再回来看板。
        </p>
      ) : (
        <div className="notes-board-columns">
          {groups.map((group, index) => (
            <div
              className={`notes-board-column${
                dropTarget === group.value ? ' drop-target' : ''
              }`}
              data-testid={`notes-board-column-${index}`}
              key={group.value || '__unset__'}
              onDragOver={(event) => {
                event.preventDefault();
                setDropTarget(group.value);
              }}
              onDrop={(event) => {
                event.preventDefault();
                // 优先用 dataTransfer，避免 dragstart 状态尚未提交时丢事件
                const carried = event.dataTransfer.getData('text/plain');
                dropOn(group.value, carried || draggingId);
              }}
            >
              <h4>
                {group.value || '未设置'}
                <span>{group.notes.length}</span>
              </h4>
              <div className="notes-board-cards">
                {group.notes.map((note) => {
                  const value = note.properties?.[groupKey] ?? '';
                  const isEditing = editing?.noteId === note.id;
                  const other = Object.entries(note.properties ?? {})
                    .filter(([key]) => key !== groupKey)
                    .slice(0, 2);
                  return (
                    <div
                      key={note.id}
                      className={`notes-board-card${
                        draggingId === note.id ? ' dragging' : ''
                      }`}
                      data-testid={`notes-board-card-${note.id}`}
                      draggable={!busyNoteId && !isEditing}
                      onClick={() => onOpenNote(note.id)}
                      onDragStart={(event) => {
                        if (busyNoteId) {
                          event.preventDefault();
                          return;
                        }
                        event.dataTransfer.setData('text/plain', note.id);
                        event.dataTransfer.effectAllowed = 'move';
                        setDraggingId(note.id);
                      }}
                      onDragEnd={() => {
                        setDraggingId(null);
                        setDropTarget(null);
                      }}
                    >
                      <button
                        className="notes-board-title"
                        data-testid={`notes-board-open-${note.id}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          onOpenNote(note.id);
                        }}
                      >
                        {note.title}
                      </button>

                      {isEditing ? (
                        <input
                          className="notes-board-value-input"
                          data-testid={`notes-board-input-${note.id}`}
                          value={editing.draft}
                          autoFocus
                          maxLength={1000}
                          disabled={Boolean(busyNoteId)}
                          onClick={(event) => event.stopPropagation()}
                          onMouseDown={(event) => event.stopPropagation()}
                          onDragStart={(event) => event.preventDefault()}
                          onChange={(event) => updateDraft(event.target.value)}
                          onBlur={() => void commitEdit()}
                          onKeyDown={(event) => {
                            event.stopPropagation();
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
                          className="notes-board-value"
                          data-testid={`notes-board-value-${note.id}`}
                          disabled={Boolean(busyNoteId)}
                          onClick={(event) => {
                            event.stopPropagation();
                            beginEdit(note);
                          }}
                        >
                          {value || '未设置'}
                        </button>
                      )}

                      {note.tags.length > 0 && (
                        <small>{note.tags.join(' · ')}</small>
                      )}
                      {other.map(([key, otherValue]) => (
                        <small key={key}>
                          {key}：{otherValue}
                        </small>
                      ))}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
