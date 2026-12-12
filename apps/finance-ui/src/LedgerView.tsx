import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FolderCog,
  Import,
  Plus,
} from 'lucide-react';
import { LedgerFilters } from './LedgerFilters';
import {
  currentMonthKey,
  dateLabel,
  errorMessage,
  formatCents,
  monthLabel,
} from './money';
import { PresetChips } from './PresetChips';
import { invoke } from './rpc';
import { TransactionList } from './TransactionList';
import type {
  AccountView,
  Category,
  EntryPreset,
  MonthReport,
  TransactionFilters,
  TransactionView,
} from './types';

interface LedgerViewProps {
  report: MonthReport | null;
  categories: Category[];
  accounts: AccountView[];
  month: string;
  loading: boolean;
  onShiftMonth: (delta: number) => void;
  onAdd: () => void;
  onEdit: (transaction: TransactionView) => void;
  onDelete: (id: string) => void;
  onImport: () => void;
  onManageCategories: () => void;
  presets: EntryPreset[];
  onUsePreset: (preset: EntryPreset) => void;
}

export function LedgerView({
  report,
  categories,
  accounts,
  month,
  loading,
  onShiftMonth,
  onAdd,
  onEdit,
  onDelete,
  onImport,
  onManageCategories,
  presets,
  onUsePreset,
}: LedgerViewProps) {
  const grouped = new Map<string, TransactionView[]>();
  for (const transaction of report?.transactions ?? []) {
    const list = grouped.get(transaction.date);
    if (list) list.push(transaction);
    else grouped.set(transaction.date, [transaction]);
  }
  const dates = [...grouped.keys()].sort((a, b) => b.localeCompare(a));
  const canGoNext = month < currentMonthKey();

  const [filters, setFilters] = useState<TransactionFilters>({});
  const [results, setResults] = useState<TransactionView[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const searchSeq = useRef(0);
  const searchingActive = Boolean(
    filters.query ||
      filters.kind ||
      filters.accountId ||
      filters.categoryId ||
      filters.tag ||
      filters.from ||
      filters.to ||
      filters.minAmount ||
      filters.maxAmount,
  );

  useEffect(() => {
    if (!searchingActive) {
      setResults(null);
      setSearchError('');
      setSearching(false);
      return;
    }
    const current = searchSeq.current + 1;
    searchSeq.current = current;
    setSearching(true);
    setSearchError('');
    const timer = setTimeout(() => {
      void invoke<{ transactions: TransactionView[] }>(
        'finance.transactions',
        filters,
      )
        .then((result) => {
          if (current === searchSeq.current) {
            setResults(result.transactions ?? []);
          }
        })
        .catch((error) => {
          if (current === searchSeq.current) {
            setResults([]);
            setSearchError(errorMessage(error));
          }
        })
        .finally(() => {
          if (current === searchSeq.current) setSearching(false);
        });
    }, 250);
    return () => clearTimeout(timer);
  }, [filters, searchingActive, report]);

  return (
    <div className="ledger-view">
      <header className="ledger-head">
        <div className="month-switch">
          <button
            aria-label="上个月"
            data-testid="finance-month-prev"
            onClick={() => onShiftMonth(-1)}
          >
            <ChevronLeft size={16} />
          </button>
          <strong>{monthLabel(month)}</strong>
          <button
            aria-label="下个月"
            data-testid="finance-month-next"
            onClick={() => onShiftMonth(1)}
            disabled={!canGoNext}
          >
            <ChevronRight size={16} />
          </button>
        </div>
        <div className="ledger-summary">
          {report && (
            <>
              <span className="income">
                收入 {formatCents(report.summary.incomeMinor)}
              </span>
              <span className="expense">
                支出 {formatCents(report.summary.expenseMinor)}
              </span>
              <span>结余 {formatCents(report.summary.netMinor)}</span>
            </>
          )}
        </div>
        <div className="ledger-actions">
          <button data-testid="finance-import" onClick={onImport}>
            <Import size={14} />
            导入 CSV
          </button>
          <button data-testid="finance-categories" onClick={onManageCategories}>
            <FolderCog size={14} />
            分类管理
          </button>
          <button
            className="fin-primary"
            data-testid="finance-add-ledger"
            onClick={onAdd}
          >
            <Plus size={16} />
            记一笔
          </button>
        </div>
      </header>

      <LedgerFilters
        accounts={accounts}
        categories={categories}
        value={filters}
        onChange={setFilters}
      />

      {presets.length > 0 && (
        <div className="ledger-presets">
          <PresetChips presets={presets} onApply={onUsePreset} />
        </div>
      )}

      {searchingActive ? (
        <div className="ledger-search" data-testid="finance-search-results">
          {searching ? (
            <p className="fin-empty">搜索中…</p>
          ) : searchError ? (
            <p className="fin-error">{searchError}</p>
          ) : (
            <>
              <p className="fin-hint">
                找到 {results?.length ?? 0} 条（最多显示 200 条，回看最近 2000 条）
              </p>
              <TransactionList
                transactions={results ?? []}
                categories={categories}
                onEdit={onEdit}
                onDelete={onDelete}
                emptyText="没有匹配的流水。"
              />
            </>
          )}
        </div>
      ) : loading || !report ? (
        <p className="fin-empty">正在加载…</p>
      ) : dates.length === 0 ? (
        <p className="fin-empty">这个月还没有流水，点「记一笔」开始。</p>
      ) : (
        <div className="ledger-scroll">
          {dates.map((date) => {
            const transactions = grouped.get(date) ?? [];
            return (
              <section className="ledger-day" key={date}>
                <h3>{dateLabel(date)}</h3>
                <TransactionList
                  transactions={transactions}
                  categories={categories}
                  onEdit={onEdit}
                  onDelete={onDelete}
                />
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
