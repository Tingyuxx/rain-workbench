import { useEffect, useState } from 'react';
import { errorMessage } from './money';
import { invoke } from './rpc';
import type {
  AccountView,
  Category,
  FinanceSuggestions,
  TransactionFilters,
} from './types';

interface LedgerFiltersProps {
  accounts: AccountView[];
  categories: Category[];
  value: TransactionFilters;
  onChange: (next: TransactionFilters) => void;
}

export function LedgerFilters({
  accounts,
  categories,
  value,
  onChange,
}: LedgerFiltersProps) {
  const [tags, setTags] = useState<string[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    void invoke<FinanceSuggestions>('finance.suggestions')
      .then((result) => setTags(result?.tags ?? []))
      .catch((loadError) => setError(errorMessage(loadError)));
  }, []);

  const categoryById = new Map(
    categories.map((category) => [category.id, category]),
  );
  const activeAccounts = accounts.filter((account) => !account.archived);

  function patch(partial: TransactionFilters): void {
    onChange({ ...value, ...partial });
  }

  return (
    <div className="ledger-filters">
      <input
        data-testid="finance-filter-query"
        value={value.query ?? ''}
        maxLength={100}
        placeholder="搜索对方 / 备注 / 分类 / 标签"
        onChange={(event) => patch({ query: event.target.value || undefined })}
      />
      <select
        data-testid="finance-filter-kind"
        value={value.kind ?? ''}
        onChange={(event) =>
          patch({
            kind:
              (event.target.value as TransactionFilters['kind']) || undefined,
          })
        }
      >
        <option value="">全部类型</option>
        <option value="expense">支出</option>
        <option value="income">收入</option>
        <option value="transfer">转账</option>
      </select>
      <select
        data-testid="finance-filter-account"
        value={value.accountId ?? ''}
        onChange={(event) =>
          patch({ accountId: event.target.value || undefined })
        }
      >
        <option value="">全部账户</option>
        {activeAccounts.map((account) => (
          <option key={account.id} value={account.id}>
            {account.name}
          </option>
        ))}
      </select>
      <select
        data-testid="finance-filter-category"
        value={value.categoryId ?? ''}
        onChange={(event) =>
          patch({ categoryId: event.target.value || undefined })
        }
      >
        <option value="">全部分类</option>
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.parentId
              ? `${categoryById.get(category.parentId)?.name ?? ''} / ${category.name}`
              : category.name}
          </option>
        ))}
      </select>
      <select
        data-testid="finance-filter-tag"
        value={value.tag ?? ''}
        onChange={(event) => patch({ tag: event.target.value || undefined })}
      >
        <option value="">全部标签</option>
        {tags.map((tag) => (
          <option key={tag} value={tag}>
            {tag}
          </option>
        ))}
      </select>
      <div className="ledger-filter-range">
        <input
          data-testid="finance-filter-min"
          type="number"
          min="0"
          step="0.01"
          placeholder="最低金额"
          value={value.minAmount ?? ''}
          onChange={(event) =>
            patch({ minAmount: event.target.value || undefined })
          }
        />
        <span>~</span>
        <input
          data-testid="finance-filter-max"
          type="number"
          min="0"
          step="0.01"
          placeholder="最高金额"
          value={value.maxAmount ?? ''}
          onChange={(event) =>
            patch({ maxAmount: event.target.value || undefined })
          }
        />
      </div>
      <div className="ledger-filter-range">
        <input
          data-testid="finance-filter-from"
          type="date"
          value={value.from ?? ''}
          onChange={(event) =>
            patch({ from: event.target.value || undefined })
          }
        />
        <span>~</span>
        <input
          data-testid="finance-filter-to"
          type="date"
          value={value.to ?? ''}
          onChange={(event) => patch({ to: event.target.value || undefined })}
        />
      </div>
      <button
        data-testid="finance-filter-reset"
        onClick={() => onChange({})}
      >
        重置
      </button>
      {error && <p className="fin-hint">{error}</p>}
    </div>
  );
}
