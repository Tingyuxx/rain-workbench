import { useEffect, useState } from 'react';
import { AccountBars, MonthlyBars, TagBars } from './charts';
import { Heatmap } from './Heatmap';
import { errorMessage, formatCents } from './money';
import { invoke } from './rpc';
import type { YearReport } from './types';

export function YearReportView({ year }: { year: number }) {
  const [report, setReport] = useState<YearReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    void invoke<YearReport>('finance.year', { year: String(year) })
      .then((result) => {
        if (!cancelled) setReport(result);
      })
      .catch((loadError) => {
        if (!cancelled) setError(errorMessage(loadError));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [year, reload]);

  if (loading) {
    return <p className="fin-empty">正在加载…</p>;
  }
  if (error || !report) {
    return (
      <p className="fin-error">
        {error || '年度数据加载失败'}
        <button className="fin-error-retry" onClick={() => setReload((n) => n + 1)}>
          重试
        </button>
      </p>
    );
  }

  const savings = (report.totals.savingsRate * 100).toFixed(1);
  return (
    <div className="year-report" data-testid="finance-year-report">
      <section className="stat-grid">
        <article className="stat-card income">
          <small>年收入</small>
          <strong data-testid="finance-year-income">
            {formatCents(report.totals.incomeMinor)}
          </strong>
        </article>
        <article className="stat-card expense">
          <small>年支出</small>
          <strong data-testid="finance-year-expense">
            {formatCents(report.totals.expenseMinor)}
          </strong>
        </article>
        <article className="stat-card">
          <small>年结余</small>
          <strong>{formatCents(report.totals.netMinor)}</strong>
        </article>
        <article className="stat-card">
          <small>储蓄率</small>
          <strong data-testid="finance-year-savings">{savings}%</strong>
        </article>
      </section>

      <section className="fin-card">
        <header className="fin-card-head">
          <h2>月度收支</h2>
          <small>收入 / 支出</small>
        </header>
        <MonthlyBars months={report.months} />
      </section>

      <section className="fin-card">
        <header className="fin-card-head">
          <h2>支出热力图</h2>
          <small>按每日支出深浅</small>
        </header>
        <Heatmap cells={report.heatmap} />
      </section>

      <div className="report-columns">
        <section className="fin-card" data-testid="finance-year-accounts">
          <header className="fin-card-head">
            <h2>按账户对比</h2>
          </header>
          <AccountBars items={report.byAccount} />
        </section>
        <section className="fin-card" data-testid="finance-year-tags">
          <header className="fin-card-head">
            <h2>按标签对比</h2>
          </header>
          <TagBars items={report.expenseTags} tone="expense" />
        </section>
      </div>
    </div>
  );
}
