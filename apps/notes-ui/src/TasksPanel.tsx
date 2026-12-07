import { useState } from 'react';
import type { NoteTask } from './types';

interface TasksPanelProps {
  tasks: NoteTask[];
  onToggle: (task: NoteTask) => void;
  onOpenNote: (id: string) => void;
}

export function TasksPanel({ tasks, onToggle, onOpenNote }: TasksPanelProps) {
  const [expanded, setExpanded] = useState(
    () => localStorage.getItem('notes.tasks.open') !== '0',
  );
  const openCount = tasks.filter((task) => !task.done).length;

  function toggleExpanded(): void {
    setExpanded((current) => {
      const next = !current;
      localStorage.setItem('notes.tasks.open', next ? '1' : '0');
      return next;
    });
  }

  return (
    <div className="notes-tasks" data-testid="notes-tasks">
      <button
        type="button"
        className="notes-tasks-head"
        data-testid="notes-tasks-toggle"
        onClick={toggleExpanded}
      >
        <span>待办{openCount > 0 ? `（${openCount}）` : ''}</span>
        <span className="notes-tasks-chevron">{expanded ? '▾' : '▸'}</span>
      </button>

      {expanded && (
        <div className="notes-tasks-list">
          {tasks.length === 0 ? (
            <p className="notes-tasks-empty">还没有任务，在正文里写 - [ ] 试试</p>
          ) : (
            tasks.map((task) => (
              <div
                key={`${task.noteId}-${task.index}`}
                className={`notes-task${task.done ? ' done' : ''}`}
                data-testid={`notes-task-${task.noteId}-${task.index}`}
              >
                <input
                  type="checkbox"
                  checked={task.done}
                  onChange={() => onToggle(task)}
                />
                <button
                  type="button"
                  className="notes-task-text"
                  title={task.text}
                  onClick={() => onOpenNote(task.noteId)}
                >
                  {task.text}
                </button>
                <span className="notes-task-note">{task.noteTitle}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
