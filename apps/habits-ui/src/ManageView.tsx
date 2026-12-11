import { useState, type CSSProperties } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { habitIcon } from './icons';
import {
  HabitEditorDialog,
  type HabitSaveDraft,
} from './HabitEditorDialog';
import { goalLabel, scheduleLabel } from './v4-format';
import { HABIT_TEMPLATES, type HabitTemplate } from './v4-templates';
import type { HabitGroupV4, HabitV4 } from './v4-types';

interface ManageViewProps {
  habits: HabitV4[];
  groups: HabitGroupV4[];
  onSaveHabit: (draft: HabitSaveDraft) => Promise<void>;
  onArchive: (habit: HabitV4, archived: boolean) => Promise<void>;
  onDelete: (habit: HabitV4) => Promise<void>;
  onSaveGroup: (input: { id?: string; name: string }) => Promise<void>;
  onDeleteGroup: (group: HabitGroupV4) => Promise<void>;
  onReorder: (ids: string[]) => Promise<void>;
}

interface EditorState {
  habit?: HabitV4;
  initial?: Partial<HabitSaveDraft>;
}

export function ManageView({
  habits,
  groups,
  onSaveHabit,
  onArchive,
  onDelete,
  onSaveGroup,
  onDeleteGroup,
  onReorder,
}: ManageViewProps) {
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [groupName, setGroupName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  const ordered = habits.slice().sort((a, b) => a.sort - b.sort);
  const groupNameOf = (id: string | null): string =>
    groups.find((group) => group.id === id)?.name ?? '未分组';

  async function move(id: string, delta: number): Promise<void> {
    if (pending) return;
    const index = ordered.findIndex((habit) => habit.id === id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= ordered.length) return;
    const ids = ordered.map((habit) => habit.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    setPending(true);
    try {
      await onReorder(ids);
    } catch (moveError) {
      setError(moveError instanceof Error ? moveError.message : String(moveError));
    } finally {
      setPending(false);
    }
  }

  function openTemplate(template: HabitTemplate): void {
    setEditor({
      initial: {
        name: template.name,
        icon: template.icon,
        color: template.color,
        groupId: null,
        schedule: template.schedule,
        goal: template.goal,
        noteEnabled: template.noteEnabled,
      },
    });
  }

  async function addGroup(): Promise<void> {
    if (pending) return;
    const name = groupName.trim();
    if (!name) return;
    setPending(true);
    try {
      await onSaveGroup({ name });
      setGroupName('');
    } catch (groupError) {
      setError(groupError instanceof Error ? groupError.message : String(groupError));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="hv-manage" data-testid="habits-manage">
      {error && <p className="hv-error">{error}</p>}

      <section className="hv-manage-head">
        <div>
          <strong>习惯管理</strong>
          <small>所有习惯都可以编辑、分组、排序或停用</small>
        </div>
        <button
          className="hv-primary"
          data-testid="habits-new"
          onClick={() => setEditor({})}
        >
          <Plus size={14} />
          新建习惯
        </button>
      </section>

      <section className="hv-templates">
        <h3>模板库</h3>
        <div className="hv-template-grid">
          {HABIT_TEMPLATES.map((template) => (
            <button
              key={template.id}
              className="hv-template"
              data-testid={`habits-template-${template.id}`}
              onClick={() => openTemplate(template)}
            >
              <strong>{template.name}</strong>
              <small>{template.hint}</small>
            </button>
          ))}
        </div>
      </section>

      <section className="hv-manage-list">
        <h3>我的习惯</h3>
        {ordered.length === 0 ? (
          <p className="hv-empty-text">还没有习惯，从模板库选一个或新建。</p>
        ) : (
          <ul>
            {ordered.map((habit, index) => {
              const Icon = habitIcon(habit.icon);
              return (
                <li
                  key={habit.id}
                  data-testid={`habit-row-${habit.id}`}
                  className={habit.archivedAt ? 'archived' : ''}
                  style={{ '--habit-accent': habit.color } as CSSProperties}
                >
                  <span className="hv-icon">
                    <Icon size={17} />
                  </span>
                  <div className="hv-row-info">
                    <strong>{habit.name}</strong>
                    <small>
                      {scheduleLabel(habit.schedule)} · {goalLabel(habit.goal)} ·{' '}
                      {groupNameOf(habit.groupId)}
                    </small>
                  </div>
                  <div className="hv-row-actions">
                    <button
                      aria-label="上移"
                      data-testid={`habit-move-up-${habit.id}`}
                      onClick={() => void move(habit.id, -1)}
                      disabled={pending || index === 0}
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      aria-label="下移"
                      data-testid={`habit-move-down-${habit.id}`}
                      onClick={() => void move(habit.id, 1)}
                      disabled={pending || index === ordered.length - 1}
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      data-testid={`habit-edit-${habit.id}`}
                      onClick={() => setEditor({ habit })}
                    >
                      <Pencil size={13} />
                      编辑
                    </button>
                    <button
                      data-testid={`habit-archive-${habit.id}`}
                      onClick={() => void onArchive(habit, !habit.archivedAt)}
                    >
                      {habit.archivedAt ? '恢复' : '停用'}
                    </button>
                    {confirmDelete === habit.id ? (
                      <button
                        className="hv-danger"
                        data-testid={`habit-delete-confirm-${habit.id}`}
                        onClick={() => {
                          setConfirmDelete(null);
                          void onDelete(habit);
                        }}
                      >
                        确认删除
                      </button>
                    ) : (
                      <button
                        data-testid={`habit-delete-${habit.id}`}
                        onClick={() => setConfirmDelete(habit.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="hv-groups">
        <h3>分组</h3>
        <div className="hv-group-form">
          <input
            data-testid="habits-group-name"
            placeholder="新分组名称"
            value={groupName}
            maxLength={40}
            onChange={(event) => setGroupName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void addGroup();
            }}
          />
          <button
            data-testid="habits-group-add"
            disabled={pending}
            onClick={() => void addGroup()}
          >
            添加
          </button>
        </div>
        <div className="hv-group-list">
          {groups.map((group) => (
            <span key={group.id} data-testid={`habits-group-${group.id}`}>
              {group.name}
              <button
                aria-label={`删除分组 ${group.name}`}
                data-testid={`habits-group-delete-${group.id}`}
                onClick={() => void onDeleteGroup(group)}
              >
                ×
              </button>
            </span>
          ))}
          {groups.length === 0 && <small>还没有分组</small>}
        </div>
      </section>

      {editor && (
        <HabitEditorDialog
          habit={editor.habit}
          initial={editor.initial}
          groups={groups}
          onClose={() => setEditor(null)}
          onSave={onSaveHabit}
        />
      )}
    </div>
  );
}
