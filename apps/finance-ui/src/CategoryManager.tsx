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

export function CategoryManager({
  categories,
  onClose,
  onChanged,
}: CategoryManagerProps) {
  const modalProps = useModalProps(onClose);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [icon, setIcon] = useState('more');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function add(): Promise<void> {
    if (!name.trim()) return;
    setBusy(true);
    setError('');
    try {
      await invoke('finance.saveCategory', { name: name.trim(), kind, icon });
      setName('');
      await onChanged();
    } catch (addError) {
      setError(errorMessage(addError));
    } finally {
      setBusy(false);
    }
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

  const groups: Array<{ kind: 'expense' | 'income'; label: string }> = [
    { kind: 'expense', label: '支出分类' },
    { kind: 'income', label: '收入分类' },
  ];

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
            placeholder="新分类名称"
            onChange={(event) => setName(event.target.value)}
          />
          <select
            data-testid="finance-category-kind"
            value={kind}
            onChange={(event) =>
              setKind(event.target.value as 'expense' | 'income')
            }
          >
            <option value="expense">支出</option>
            <option value="income">收入</option>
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
            onClick={() => void add()}
            disabled={busy || !name.trim()}
          >
            添加
          </button>
        </div>

        <div className="category-groups">
          {groups.map((group) => {
            const items = categories.filter(
              (category) => category.kind === group.kind,
            );
            return (
              <section key={group.kind}>
                <h3>{group.label}</h3>
                <ul className="category-list">
                  {items.map((category) => {
                    const Icon = categoryIcon(category.icon);
                    return (
                      <li
                        key={category.id}
                        className={category.archived ? 'archived' : ''}
                      >
                        <span className={`category-dot ${group.kind}`}>
                          <Icon size={13} />
                        </span>
                        <span>{category.name}</span>
                        <button
                          data-testid={`finance-category-toggle-${category.id}`}
                          onClick={() => void toggle(category)}
                          disabled={busy}
                        >
                          {category.archived ? '恢复' : '归档'}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
