import { Plus } from 'lucide-react';
import { NetWorthBars } from './charts';
import { formatCents } from './money';
import { TransactionList } from './TransactionList';
import type { FinanceState, TransactionView } from './types';

interface OverviewViewProps {
  state: FinanceState;
  loading: boolean;
  onAdd: () => void;
  onEdit: (transaction: TransactionView) => void;
  onDelete: (id: string) => void;
  onOpenLedger: () => void;
}

export function OverviewView({
  state,
  loading,
  onAdd,
  onEdit,
  onDelete,
  onOpenLedger,
}: OverviewViewProps) {
  const summary = state.monthSummary;
  return (
    <div className="overview-view">
      <section className="stat-grid">
        <article className="stat-card net">
          <small>净资产</small>
          <strong>{formatCents(state.netWorthMinor)}</strong>
          <em>{state.accounts.filter((item) => !item.archived).length} 个账户</em>
        </article>
        <article className="stat-card expense">
          <small>今日花费</small>
          <strong data-testid="finance-today-spend">
            {formatCents(state.todaySummary.expenseMinor)}
          </strong>
        </article>
        <article className="stat-card income">
          <small>本月收入</small>
          <strong>{formatCents(summary.incomeMinor)}</strong>
        </article>
        <article className="stat-card expense">
          <small>本月花费</small>
          <strong data-testid="finance-month-expense">
            {formatCents(summary.expenseMinor)}
          </strong>
        </article>
        <article className="stat-card">
          <small>本月结余</small>
          <strong>{formatCents(summary.netMinor)}</strong>
        </article>
      </section>

      <div className="overview-columns">
        <section className="fin-card">
          <header className="fin-card-head">
            <h2>净资产趋势</h2>
            <small>近 6 个月</small>
          </header>
          <NetWorthBars points={state.netWorthTrend} />
        </section>

        <section className="fin-card">
          <header className="fin-card-head">
            <h2>最近流水</h2>
            <button className="fin-link" onClick={onOpenLedger}>
              查看全部
            </button>
          </header>
          {loading ? (
            <p className="fin-empty">正在加载…</p>
          ) : (
            <TransactionList
              transactions={state.recentTransactions}
              categories={state.categories}
              onEdit={onEdit}
              onDelete={onDelete}
              emptyText="还没有流水，点「记一笔」开始。"
            />
          )}
        </section>
      </div>

      <button className="fin-fab" data-testid="finance-add" onClick={onAdd}>
        <Plus size={18} />
        记一笔
      </button>
    </div>
  );
}
