import { useEffect, useMemo, useState } from 'react';
import { useModalProps } from '../../shared-ui/src/use-modal';
import { NotesBoard } from './NotesBoard';
import { NotesTable } from './NotesTable';
import {
  collectPropertyKeys,
  filterViewNotes,
} from './notes-views';
import type { NoteSummary } from './types';

type ViewTab = 'table' | 'board';

interface DatabaseViewProps {
  notes: NoteSummary[];
  busyNoteId: string | null;
  onOpenNote: (id: string) => void;
  onEditProperty: (
    noteId: string,
    key: string,
    value: string,
  ) => Promise<string | null>;
  onRefresh: () => void;
  onClose: () => void;
}

function readSetting(key: string, fallback: string): string {
  return localStorage.getItem(key) ?? fallback;
}

export function DatabaseView({
  notes,
  busyNoteId,
  onOpenNote,
  onEditProperty,
  onRefresh,
  onClose,
}: DatabaseViewProps) {
  const modalProps = useModalProps(onClose);
  const [tab, setTab] = useState<ViewTab>(() =>
    readSetting('notes.view.tab', 'table') === 'board' ? 'board' : 'table',
  );
  const [filterKey, setFilterKey] = useState('');
  const [filterValue, setFilterValue] = useState('');
  const [groupKey, setGroupKey] = useState(() =>
    readSetting('notes.view.group', ''),
  );

  const propertyKeys = useMemo(() => collectPropertyKeys(notes), [notes]);
  const filtered = useMemo(
    () => filterViewNotes(notes, filterKey, filterValue),
    [notes, filterKey, filterValue],
  );

  useEffect(() => {
    localStorage.setItem('notes.view.tab', tab);
  }, [tab]);

  useEffect(() => {
    localStorage.setItem('notes.view.group', groupKey);
  }, [groupKey]);

  useEffect(() => {
    if (propertyKeys.length === 0) return;
    if (propertyKeys.includes(groupKey)) return;
    setGroupKey(
      propertyKeys.includes('状态') ? '状态' : propertyKeys[0],
    );
  }, [propertyKeys, groupKey]);

  useEffect(() => {
    if (filterKey && !propertyKeys.includes(filterKey)) {
      setFilterKey('');
      setFilterValue('');
    }
  }, [propertyKeys, filterKey]);

  return (
    <div className="notes-modal" data-testid="notes-database" {...modalProps}>
      <div className="notes-database-box">
        <header className="notes-database-head">
          <div className="notes-database-tabs">
            <button
              className={tab === 'table' ? 'active' : ''}
              data-testid="notes-db-tab-table"
              onClick={() => setTab('table')}
            >
              表格
            </button>
            <button
              className={tab === 'board' ? 'active' : ''}
              data-testid="notes-db-tab-board"
              onClick={() => setTab('board')}
            >
              看板
            </button>
          </div>

          <div className="notes-database-filters">
            <select
              data-testid="notes-db-filter-key"
              value={filterKey}
              onChange={(event) => {
                setFilterKey(event.target.value);
                setFilterValue('');
              }}
            >
              <option value="">全部属性</option>
              {propertyKeys.map((key) => (
                <option key={key} value={key}>
                  {key}
                </option>
              ))}
            </select>
            {filterKey && (
              <input
                data-testid="notes-db-filter-value"
                placeholder="筛选值…"
                value={filterValue}
                onChange={(event) => setFilterValue(event.target.value)}
              />
            )}
            <button data-testid="notes-db-refresh" onClick={onRefresh}>
              刷新
            </button>
            <button data-testid="notes-db-close" onClick={onClose}>
              ×
            </button>
          </div>
        </header>

        {notes.length === 0 ? (
          <p className="notes-database-empty">还没有笔记</p>
        ) : tab === 'table' ? (
          <NotesTable
            notes={filtered}
            propertyKeys={propertyKeys}
            busyNoteId={busyNoteId}
            onOpenNote={(id) => {
              if (!busyNoteId) onOpenNote(id);
            }}
            onEditProperty={onEditProperty}
          />
        ) : (
          <NotesBoard
            notes={filtered}
            propertyKeys={propertyKeys}
            groupKey={groupKey}
            busyNoteId={busyNoteId}
            onGroupKey={setGroupKey}
            onOpenNote={(id) => {
              if (!busyNoteId) onOpenNote(id);
            }}
            onEditProperty={onEditProperty}
          />
        )}
      </div>
    </div>
  );
}
