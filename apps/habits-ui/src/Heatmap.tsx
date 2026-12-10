import type { CSSProperties } from 'react';
import type { HabitRecord, HabitSummary } from './types';
import { addDays, mondayOf, recordKey, targetValue } from './utils';

interface HeatmapProps {
  habit: HabitSummary;
  records: Map<string, HabitRecord>;
  today: string;
  onPick: (date: string) => void;
}

const WEEKS = 12;

export function Heatmap({ habit, records, today, onPick }: HeatmapProps) {
  const start = addDays(mondayOf(today), -7 * (WEEKS - 1));
  const target = targetValue(habit);

  const levelOf = (value: number): number => {
    if (value <= 0) return 0;
    if (value >= target) return 3;
    return value >= target / 2 ? 2 : 1;
  };

  const cells = Array.from({ length: WEEKS * 7 }, (_, index) => {
    const date = addDays(start, index);
    const record = records.get(recordKey(habit.id, date));
    return {
      date,
      level: levelOf(record?.value ?? 0),
      future: date > today,
      hasNote: Boolean(record?.note),
    };
  });

  return (
    <div
      className="habits-heatmap"
      data-testid={`habits-heatmap-${habit.id}`}
      style={{ '--habit-accent': habit.accent } as CSSProperties}
    >
      <div className="habits-heatmap-grid">
        {cells.map((cell) => (
          <button
            key={cell.date}
            type="button"
            className={`heat-cell level-${cell.level}${
              cell.hasNote ? ' has-note' : ''
            }`}
            data-testid={`heat-cell-${habit.id}-${cell.date}`}
            title={cell.date}
            disabled={cell.future}
            onClick={() => onPick(cell.date)}
          />
        ))}
      </div>
      <small className="habits-heatmap-label">近 {WEEKS} 周 · 点某天可补卡</small>
    </div>
  );
}
