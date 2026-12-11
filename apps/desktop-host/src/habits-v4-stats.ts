import type {
  HabitDataV4,
  HabitGroupV4,
  HabitLogV4,
  HabitSettingsV4,
  HabitV4,
  QuickLogV4,
} from './habits-v4-types';
import {
  computeStreak,
  isCompleted,
  isDue,
  mondayKey,
  weekValue,
  weeklyRequirement,
} from './habits-v4-schedule';

export interface HabitTodaySummary extends HabitV4 {
  todayDue: boolean;
  todayValue: number;
  todayDone: boolean;
  todaySkipped: boolean;
  todayLog: HabitLogV4 | null;
  weekValue: number;
  weekTarget: number;
  streak: number;
  streakUnit: 'day' | 'week';
}

export interface HabitsTodayState {
  today: string;
  settings: HabitSettingsV4;
  groups: HabitGroupV4[];
  habits: HabitTodaySummary[];
  quickLogs: QuickLogV4[];
}

function logsByHabit(
  logs: HabitLogV4[],
): Map<string, Map<string, HabitLogV4>> {
  const result = new Map<string, Map<string, HabitLogV4>>();
  for (const log of logs) {
    let map = result.get(log.habitId);
    if (!map) {
      map = new Map();
      result.set(log.habitId, map);
    }
    map.set(log.date, log);
  }
  return result;
}

export function buildTodayState(
  data: HabitDataV4,
  today: string,
): HabitsTodayState {
  const grouped = logsByHabit(data.logs);

  const habits = data.habits.map((habit): HabitTodaySummary => {
    const map = grouped.get(habit.id) ?? new Map<string, HabitLogV4>();
    const log = map.get(today) ?? null;
    const week = weekValue(habit, map, today);
    const weekTarget =
      habit.schedule.type === 'timesPerWeek'
        ? weeklyRequirement(habit, map, mondayKey(today))
        : 0;
    const due = isDue(habit, today);
    const todayDone =
      habit.schedule.type === 'timesPerWeek'
        ? weekTarget === 0
          ? false
          : week >= weekTarget
        : Boolean(log && !log.skipped && isCompleted(habit.goal, log.value));
    const { streak, unit } = computeStreak(habit, map, today);
    return {
      ...habit,
      todayDue: due,
      todayValue: log?.value ?? 0,
      todayDone,
      todaySkipped: log?.skipped === true,
      todayLog: log,
      weekValue: week,
      weekTarget,
      streak,
      streakUnit: unit,
    };
  });

  return {
    today,
    settings: { ...data.settings },
    groups: [...data.groups].sort((a, b) => a.sort - b.sort),
    habits: habits.sort((a, b) => a.sort - b.sort),
    quickLogs: data.quickLogs
      .filter((item) => item.date === today)
      .sort((a, b) => a.updated.localeCompare(b.updated)),
  };
}
