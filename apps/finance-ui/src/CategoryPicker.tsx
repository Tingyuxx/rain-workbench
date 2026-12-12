import { categoryIcon } from './icons';
import type { Category } from './types';

interface CategoryPickerProps {
  categories: Category[];
  value: string;
  onChange: (id: string) => void;
}

/** 大项网格 + 选中后展开子项；点大项表示"只记大项"。 */
export function CategoryPicker({
  categories,
  value,
  onChange,
}: CategoryPickerProps) {
  const selected = categories.find((category) => category.id === value);
  const parents = categories.filter((category) => !category.parentId);
  // 当前选中的大项：选中子项时取父，选中大项时取自身
  const activeParent =
    selected?.parentId ??
    (parents.some((parent) => parent.id === value) ? value : null);
  const children = activeParent
    ? categories.filter((category) => category.parentId === activeParent)
    : [];

  return (
    <div className="category-picker">
      <div className="category-grid">
        {parents.map((parent) => {
          const Icon = categoryIcon(parent.icon);
          return (
            <button
              key={parent.id}
              className={parent.id === activeParent ? 'active' : ''}
              data-testid={`finance-tx-category-${parent.id}`}
              onClick={() => onChange(parent.id)}
            >
              <Icon size={16} />
              <span>{parent.name}</span>
            </button>
          );
        })}
        {parents.length === 0 && (
          <p className="fin-empty">没有可用分类，请先到分类管理添加。</p>
        )}
      </div>

      {activeParent && children.length > 0 && (
        <div className="category-children">
          <button
            className={value === activeParent ? 'active' : ''}
            data-testid={`finance-tx-category-any-${activeParent}`}
            onClick={() => onChange(activeParent)}
          >
            只记大项
          </button>
          {children.map((child) => (
            <button
              key={child.id}
              className={value === child.id ? 'active' : ''}
              data-testid={`finance-tx-subcategory-${child.id}`}
              onClick={() => onChange(child.id)}
            >
              {child.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
