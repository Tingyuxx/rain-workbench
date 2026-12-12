import {
  ChevronLeft,
  ChevronRight,
  FolderCog,
  Import,
  Plus,
} from 'lucide-react';
import {
  currentMonthKey,
  dateLabel,
  formatCents,
  monthLabel,
} from './money';
import { PresetChips } from './PresetChips';
import { TransactionList } from './TransactionList';
import type {
  Category,
  EntryPreset,
  MonthReport,
  TransactionView,
} from './types';

interface LedgerViewProps {
  report: MonthReport | null;
  categories: Category[];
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

      {presets.length > 0 && (
        <div className="ledger-presets">
          <PresetChips presets={presets} onApply={onUsePreset} />
        </div>
      )}

      {loading || !report ? (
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
