import type { HabitPreset } from './habits-types';

/**
 * 内置打卡项。新增习惯时在这里追加一项并把 `since` 设为上线日期；
 * 界面不提供自助新增，用户需要什么习惯由开发维护。
 */
export const BUILTIN_HABITS: HabitPreset[] = [];

const E2E_HABITS: HabitPreset[] = [
  {
    id: 'e2e-sleep',
    name: '早睡',
    since: '2026-01-01',
    frequency: { type: 'daily' },
    target: { type: 'check' },
    icon: 'moon',
    accent: '#5b7bd5',
    note: true,
    sort: 0,
  },
  {
    id: 'e2e-water',
    name: '喝水',
    since: '2026-01-01',
    frequency: { type: 'daily' },
    target: { type: 'count', amount: 8, unit: '杯' },
    icon: 'droplets',
    accent: '#3f9f63',
    note: false,
    sort: 1,
  },
];

export function builtinHabits(): HabitPreset[] {
  const list =
    process.env.WORKBENCH_HABITS_E2E === '1'
      ? [...BUILTIN_HABITS, ...E2E_HABITS]
      : [...BUILTIN_HABITS];
  return list.sort((a, b) => a.sort - b.sort);
}
