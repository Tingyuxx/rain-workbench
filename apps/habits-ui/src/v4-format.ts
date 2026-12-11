import type { HabitGoal, HabitSchedule, HabitTodaySummary } from './v4-types';

const WEEKDAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'];

export function scheduleLabel(schedule: HabitSchedule): string {
  if (schedule.type === 'daily') return '每天';
  if (schedule.type === 'timesPerWeek') return `每周 ${schedule.times} 次`;
  if (schedule.type === 'everyNDays') return `每 ${schedule.n} 天`;
  return schedule.days
    .slice()
    .sort()
    .map((day) => `周${WEEKDAY_NAMES[day]}`)
    .join('、');
}

export function goalLabel(goal: HabitGoal): string {
  if (goal.type === 'check') return '完成';
  if (goal.type === 'atLeast') return `至少 ${goal.target} ${goal.unit}`;
  if (goal.type === 'atMost') return `不超过 ${goal.limit} ${goal.unit}`;
  if (goal.type === 'duration') return `${goal.minutes} 分钟`;
  return `按 ${goal.unit} 记录`;
}

export function progressText(habit: HabitTodaySummary): string {
  if (habit.todaySkipped) return '今天已跳过';
  if (habit.schedule.type === 'timesPerWeek') {
    const target = habit.weekTarget > 0 ? habit.weekTarget : habit.schedule.times;
    return `本周 ${habit.weekValue} / ${target} 次`;
  }
  if (habit.goal.type === 'check') {
    return habit.todayDone ? '今日已完成' : '今日未完成';
  }
  if (habit.goal.type === 'atMost') {
    return habit.todayLog
      ? `今日 ${habit.todayValue} ${habit.goal.unit}（上限 ${habit.goal.limit}）`
      : `上限 ${habit.goal.limit} ${habit.goal.unit}`;
  }
  if (habit.goal.type === 'duration') {
    return `今日 ${habit.todayValue} / ${habit.goal.minutes} 分钟`;
  }
  if (habit.goal.type === 'atLeast') {
    return `今日 ${habit.todayValue} / ${habit.goal.target} ${habit.goal.unit}`;
  }
  return `今日 ${habit.todayValue} ${habit.goal.unit}`;
}

export function valueLabel(habit: HabitTodaySummary): string {
  if (habit.goal.type === 'check') return '完成';
  if (habit.goal.type === 'duration') return '记录分钟';
  return '记录';
}
