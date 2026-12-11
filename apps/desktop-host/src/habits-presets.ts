import type { CustomHabit, HabitPreset } from './habits-types';

/**
 * 内置打卡项。新增长期习惯时在这里追加一项并把 `since` 设为上线日期；
 * 用户临时/自用的项目走「自由打卡」，不需要改代码。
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

const CUSTOM_ACCENTS = ['#2f7d95', '#b06a3c', '#6a5fbf', '#3f8f5a'];

/** 把用户保存的常用项转换成与内置项同构的打卡项（自由数值目标） */
export function customHabitToPreset(custom: CustomHabit): HabitPreset {
  return {
    id: custom.id,
    name: custom.name,
    since: custom.since,
    frequency: { type: 'daily' },
    target: { type: 'free', unit: custom.unit },
    icon: 'sport',
    accent: CUSTOM_ACCENTS[custom.sort % CUSTOM_ACCENTS.length],
    note: true,
    sort: 1000 + custom.sort,
    ...(custom.pauses.length > 0
      ? { pauses: custom.pauses.map((pause) => ({ ...pause })) }
      : {}),
  };
}
