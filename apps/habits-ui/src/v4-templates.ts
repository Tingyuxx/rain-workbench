import type { HabitGoal, HabitSchedule } from './v4-types';

export interface HabitTemplate {
  id: string;
  name: string;
  icon: string;
  color: string;
  schedule: HabitSchedule;
  goal: HabitGoal;
  noteEnabled: boolean;
  hint: string;
}

export const HABIT_TEMPLATES: HabitTemplate[] = [
  {
    id: 'early-sleep',
    name: '早睡',
    icon: 'moon',
    color: '#5b7bd5',
    schedule: { type: 'daily' },
    goal: { type: 'check' },
    noteEnabled: true,
    hint: '每天一次',
  },
  {
    id: 'water',
    name: '喝水',
    icon: 'droplets',
    color: '#3f9f63',
    schedule: { type: 'daily' },
    goal: { type: 'atLeast', target: 8, unit: '杯' },
    noteEnabled: false,
    hint: '每天 8 杯',
  },
  {
    id: 'workout',
    name: '运动',
    icon: 'sport',
    color: '#b06a3c',
    schedule: { type: 'timesPerWeek', times: 3 },
    goal: { type: 'duration', minutes: 30 },
    noteEnabled: true,
    hint: '每周 3 次，每次 30 分钟',
  },
  {
    id: 'reading',
    name: '阅读',
    icon: 'book',
    color: '#6a5fbf',
    schedule: { type: 'daily' },
    goal: { type: 'duration', minutes: 20 },
    noteEnabled: true,
    hint: '每天 20 分钟',
  },
  {
    id: 'phone-limit',
    name: '少刷手机',
    icon: 'leaf',
    color: '#3f8f5a',
    schedule: { type: 'daily' },
    goal: { type: 'atMost', limit: 1, unit: '小时' },
    noteEnabled: true,
    hint: '每天不超过 1 小时',
  },
  {
    id: 'vocabulary',
    name: '背单词',
    icon: 'sparkles',
    color: '#2f7d95',
    schedule: { type: 'weekdays', days: [1, 2, 3, 4, 5] },
    goal: { type: 'atLeast', target: 30, unit: '个' },
    noteEnabled: false,
    hint: '工作日 30 个',
  },
];
