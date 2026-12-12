import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { CategoryBars, DailyBars, NetWorthBars, TagBars } from './charts';
import { YearReportView } from './YearReportView';
import { FinanceCalendar } from './FinanceCalendar';
import {
  currentMonthKey,
  dateLabel,
  formatCents,
  monthLabel,
} from './money';
import { TransactionList } from './TransactionList';
import type { Category, MonthReport, TransactionView } from './types';

interface ReportsViewProps {
  report: MonthReport | null;
  categories: Category[];
  month: string;
  loading: boolean;
  onShiftMonth: (delta: number) => void;
  onEdit: (transaction: TransactionView) => void;
  onDelete: (id: string) => void;
  onAdd: (date: string) => void;
}

export function ReportsView({
  report,
  categories,
  month,
  loading,
  onShiftMonth,
  onEdit,
  onDelete,
  onAdd,
}: ReportsViewProps) {
  const [selected, setSelected] = useState('');
  const [dimension, setDimension] = useState<'category' | 'tag'>('category');
  const [mode, setMode] = useState<'month' | 'year'>('month');
  const [year, setYear] = useState(Number(month.slice(0, 4)));
  const maxYear = Number(currentMonthKey().slice(0, 4));
  const canGoNext = month < currentMonthKey();

  useEffect(() => {
    if (!report) return;
    const today = report.today;
    const preferred =
      today.slice(0, 7) === report.month
        ? today
        : report.daily.find((day) => !day.future)?.date ?? '';
    setSelected((current) =>
      current && report.daily.some((day) => day.date === current)
        ? current
        : preferred,
    );
  }, [report]);

  const modeButtons = (
    <div className="report-mode">
      <button
        className={mode === 'month' ? 'active' : ''}
        data-testid="finance-report-mode-month"
        onClick={() => setMode('month')}
      >
        月
      </button>
      <button
        className={mode === 'year' ? 'active' : ''}
        data-testid="finance-report-mode-year"
        onClick={() => {
          setMode('year');
          setYear(Number(month.slice(0, 4)));
        }}
      >
        年
      </button>
    </div>
  );

  if (mode === 'year') {
    return (
      <div className="reports-view">
        <header className="ledger-head">
          {modeButtons}
          <div className="month-switch">
            <button
              aria-label="上一年"
              data-testid="finance-year-prev"
              onClick={() => setYear((value) => Math.max(1970, value - 1))}
            >
              <ChevronLeft size={16} />
            </button>
            <strong>{year} 年</strong>
            <button
              aria-label="下一年"
              data-testid="finance-year-next"
              onClick={() => setYear((value) => value + 1)}
              disabled={year >= maxYear}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </header>
        <div className="reports-scroll">
          <YearReportView year={year} />
        </div>
      </div>
    );
  }

  if (loading || !report) {
    return <p className="fin-empty">正在加载…</p>;
  }

  const dayTransactions = report.transactions.filter(
    (transaction) => transaction.date === selected,
  );
  const selectedDay = report.daily.find((day) => day.date === selected);

  return (
    <div className="reports-view">
      <header className="ledger-head">
        {modeButtons}
        <div className="month-switch">
          <button
            aria-label="上个月"
            data-testid="finance-report-prev"
            onClick={() => onShiftMonth(-1)}
          >
            <ChevronLeft size={16} />
          </button>
          <strong>{monthLabel(month)}</strong>
          <button
            aria-label="下个月"
            data-testid="finance-report-next"
            onClick={() => onShiftMonth(1)}
            disabled={!canGoNext}
          >
            <ChevronRight size={16} />
          </button>
        </div>
        <div className="ledger-summary">
          <span className="income">
            收入 {formatCents(report.summary.incomeMinor)}
          </span>
          <span className="expense">
            支出 {formatCents(report.summary.expenseMinor)}
          </span>
          <span>结余 {formatCents(report.summary.netMinor)}</span>
        </div>
      </header>

      <div className="reports-scroll">
        <section className="fin-card">
          <header className="fin-card-head">
            <h2>净资产趋势</h2>
            <small>近 6 个月</small>
          </header>
          <NetWorthBars points={report.netWorthTrend} />
        </section>

        <div className="report-dimension">
          <button
            className={dimension === 'category' ? 'active' : ''}
            aria-pressed={dimension === 'category'}
            data-testid="finance-report-dim-category"
            onClick={() => setDimension('category')}
          >
            按分类
          </button>
          <button
            className={dimension === 'tag' ? 'active' : ''}
            aria-pressed={dimension === 'tag'}
            data-testid="finance-report-dim-tag"
            onClick={() => setDimension('tag')}
          >
            按标签
          </button>
        </div>

        <div className="report-columns">
          <section className="fin-card">
            <header className="fin-card-head">
              <h2>{dimension === 'category' ? '支出分类' : '支出标签'}</h2>
              <small>{formatCents(report.summary.expenseMinor)}</small>
            </header>
            {dimension === 'category' ? (
              <CategoryBars
                items={report.expenseCategories}
                categories={categories}
                tone="expense"
              />
            ) : (
              <TagBars items={report.expenseTags ?? []} tone="expense" />
            )}
          </section>
          <section className="fin-card">
            <header className="fin-card-head">
              <h2>{dimension === 'category' ? '收入分类' : '收入标签'}</h2>
              <small>{formatCents(report.summary.incomeMinor)}</small>
            </header>
            {dimension === 'category' ? (
              <CategoryBars
                items={report.incomeCategories}
                categories={categories}
                tone="income"
              />
            ) : (
              <TagBars items={report.incomeTags ?? []} tone="income" />
            )}
          </section>
        </div>

        <section className="fin-card">
          <header className="fin-card-head">
            <h2>每日支出</h2>
          </header>
          <DailyBars daily={report.daily} />
        </section>

        <section className="fin-card">
          <header className="fin-card-head">
            <h2>账单日历</h2>
            <small>点日期查看当天流水</small>
          </header>
          <FinanceCalendar
            daily={report.daily}
            selected={selected}
            onPick={setSelected}
          />
        </section>

        <section className="fin-card">
          <header className="fin-card-head">
            <h2>{selected ? dateLabel(selected) : '当天流水'}</h2>
            {selectedDay && (
              <small>
                支出 {formatCents(selectedDay.expenseMinor)} · 收入{' '}
                {formatCents(selectedDay.incomeMinor)}
              </small>
            )}
            <button
              className="fin-link"
              data-testid="finance-day-add"
              onClick={() => onAdd(selected)}
              disabled={!selected}
            >
              <Plus size={13} />
              补记
            </button>
          </header>
          <TransactionList
            transactions={dayTransactions}
            categories={categories}
            onEdit={onEdit}
            onDelete={onDelete}
            emptyText="这一天还没有流水。"
          />
        </section>
      </div>
    </div>
  );
}
