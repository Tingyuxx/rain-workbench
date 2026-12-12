import { useState } from 'react';
import { useModalProps } from '../../shared-ui/src/use-modal';
import { CATEGORY_ICON_KEYS, categoryIcon } from './icons';
import { errorMessage } from './money';
import { invoke } from './rpc';
import type { Category } from './types';

interface CategoryManagerProps {
  categories: Category[];
  onClose: () => void;
  onChanged: () => Promise<void> | void;
}

const GROUPS: Array<{ kind: 'expense' | 'income'; label: string }> = [
  { kind: 'expense', label: '支出分类' },
  { kind: 'income', label: '收入分类' },
];

export function CategoryManager({
  categories,
  onClose,
  onChanged,
}: CategoryManagerProps) {
  const modalProps = useModalProps(onClose);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [icon, setIcon] = useState('more');
  const [parentId, setParentId] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function resetForm(): void {
    setName('');
    setKind('expense');
    setIcon('more');
    setParentId('');
    setEditingId(null);
  }

  async function submit(): Promise<void> {
    if (!name.trim()) return;
    setBusy(true);
    setError('');
    try {
      await invoke('finance.saveCategory', {
        ...(editingId ? { id: editingId } : {}),
        name: name.trim(),
        kind,
        icon,
        parentId: parentId || null,
      });
      resetForm();
      await onChanged();
    } catch (submitError) {
      setError(errorMessage(submitError));
    } finally {
      setBusy(false);
    }
  }

  function startEdit(category: Category): void {
    setError('');
    setEditingId(category.id);
    setName(category.name);
    setKind(category.kind === 'income' ? 'income' : 'expense');
    setIcon(category.icon);
    setParentId(category.parentId ?? '');
  }

  async function toggle(category: Category): Promise<void> {
    setBusy(true);
    setError('');
    try {
      await invoke('finance.archiveCategory', {
        id: category.id,
        archived: !category.archived,
      });
      await onChanged();
    } catch (toggleError) {
      setError(errorMessage(toggleError));
    } finally {
      setBusy(false);
    }
  }

  // 已有子分类的分类不能再设为子分类
  const editingHasChildren = editingId
    ? categories.some((category) => category.parentId === editingId)
    : false;
  // 可选父分类：同收支、未归档、本身是大项，且不是正在编辑的分类
  const parentOptions = editingHasChildren
    ? []
    : categories.filter(
        (category) =>
          !category.archived &&
          category.kind === kind &&
          !category.parentId &&
          category.id !== editingId,
      );

  function renderCategory(category: Category, nested: boolean) {
    const Icon = categoryIcon(category.icon);
    return (
      <li
        key={category.id}
        className={`${category.archived ? 'archived' : ''} ${
          nested ? 'nested' : ''
        }`}
      >
        <span className={`category-dot ${category.kind}`}>
          <Icon size={13} />
        </span>
        <span>{category.name}</span>
        <button
          data-testid={`finance-category-edit-${category.id}`}
          onClick={() => startEdit(category)}
          disabled={busy}
        >
          编辑
        </button>
        <button
          data-testid={`finance-category-toggle-${category.id}`}
          onClick={() => void toggle(category)}
          disabled={busy}
        >
          {category.archived ? '恢复' : '归档'}
        </button>
      </li>
    );
  }

  return (
    <div
      className="fin-dialog"
      data-testid="finance-category-manager"
      {...modalProps}
    >
      <div className="fin-dialog-box wide">
        <header className="fin-dialog-head">
          <strong>分类管理</strong>
          <button onClick={onClose} aria-label="关闭">×</button>
        </header>
        {error && <p className="fin-error">{error}</p>}

        <div className="category-add">
          <input
            data-testid="finance-category-name"
            value={name}
            maxLength={20}
            placeholder="分类名称"
            onChange={(event) => setName(event.target.value)}
          />
          <select
            data-testid="finance-category-kind"
            value={kind}
            disabled={Boolean(editingId)}
            onChange={(event) => {
              setKind(event.target.value as 'expense' | 'income');
              setParentId('');
            }}
          >
            <option value="expense">支出</option>
            <option value="income">收入</option>
          </select>
          <select
            data-testid="finance-category-parent"
            value={parentId}
            onChange={(event) => setParentId(event.target.value)}
          >
            <option value="">无（大项）</option>
            {parentOptions.map((category) => (
              <option key={category.id} value={category.id}>
                属于：{category.name}
              </option>
            ))}
          </select>
          <select
            data-testid="finance-category-icon"
            value={icon}
            onChange={(event) => setIcon(event.target.value)}
          >
            {CATEGORY_ICON_KEYS.map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
          <button
            className="fin-primary"
            data-testid="finance-category-add"
            onClick={() => void submit()}
            disabled={busy || !name.trim()}
          >
            {editingId ? '保存' : '添加'}
          </button>
          {editingId && (
            <button onClick={resetForm} disabled={busy}>
              取消编辑
            </button>
          )}
        </div>

        <div className="category-groups">
          {GROUPS.map((group) => {
            const items = categories.filter(
              (category) => category.kind === group.kind,
            );
            const parents = items.filter((category) => !category.parentId);
            const orphans = items.filter(
              (category) =>
                category.parentId &&
                !items.some((item) => item.id === category.parentId),
            );
            return (
              <section key={group.kind}>
                <h3>{group.label}</h3>
                <ul className="category-list">
                  {parents.flatMap((parent) => [
                    renderCategory(parent, false),
                    ...items
                      .filter((category) => category.parentId === parent.id)
                      .map((child) => renderCategory(child, true)),
                  ])}
                  {orphans.map((orphan) => renderCategory(orphan, true))}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
