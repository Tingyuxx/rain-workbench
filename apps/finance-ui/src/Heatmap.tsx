import { formatCents } from './money';
import type { YearHeatCell } from './types';

export function Heatmap({ cells }: { cells: YearHeatCell[] }) {
  const max = Math.max(...cells.map((cell) => cell.expenseMinor), 1);
  return (
    <div className="year-heatmap" aria-label="年度支出热力图">
      {cells.map((cell) => {
        const level =
          cell.expenseMinor <= 0
            ? 0
            : Math.min(4, Math.ceil((cell.expenseMinor / max) * 4));
        return (
          <span
            key={cell.date}
            className={`heat-cell level-${level}${cell.future ? ' future' : ''}`}
            data-testid={`finance-heat-${cell.date}`}
            title={`${cell.date}：支出 ${formatCents(cell.expenseMinor)}，收入 ${formatCents(cell.incomeMinor)}`}
          />
        );
      })}
    </div>
  );
}
