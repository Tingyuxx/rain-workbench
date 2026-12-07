import { groupNotesByProperty } from './notes-views';
import type { NoteSummary } from './types';

interface NotesBoardProps {
  notes: NoteSummary[];
  propertyKeys: string[];
  groupKey: string;
  onGroupKey: (key: string) => void;
  onOpenNote: (id: string) => void;
}

export function NotesBoard({
  notes,
  propertyKeys,
  groupKey,
  onGroupKey,
  onOpenNote,
}: NotesBoardProps) {
  const groups = groupNotesByProperty(notes, groupKey);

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
      </div>

      {propertyKeys.length === 0 ? (
        <p className="notes-board-empty">
          还没有自定义属性。先在笔记的「属性」里添加字段，再回来看板。
        </p>
      ) : (
        <div className="notes-board-columns">
          {groups.map((group, index) => (
            <div
              className="notes-board-column"
              data-testid={`notes-board-column-${index}`}
              key={group.value || '__unset__'}
            >
              <h4>
                {group.value || '未设置'}
                <span>{group.notes.length}</span>
              </h4>
              <div className="notes-board-cards">
                {group.notes.map((note) => {
                  const other = Object.entries(note.properties ?? {})
                    .filter(([key]) => key !== groupKey)
                    .slice(0, 2);
                  return (
                    <button
                      key={note.id}
                      className="notes-board-card"
                      data-testid={`notes-board-card-${note.id}`}
                      onClick={() => onOpenNote(note.id)}
                    >
                      <strong>{note.title}</strong>
                      {note.tags.length > 0 && (
                        <small>{note.tags.join(' · ')}</small>
                      )}
                      {other.map(([key, value]) => (
                        <small key={key}>
                          {key}：{value}
                        </small>
                      ))}
                    </button>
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
