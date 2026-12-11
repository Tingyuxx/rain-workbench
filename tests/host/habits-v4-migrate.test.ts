import { describe, expect, it } from 'vitest';
import type {
  HabitData as HabitDataV3,
  HabitPreset,
} from '../../apps/desktop-host/src/habits-types';
import { migrateV3ToV4 } from '../../apps/desktop-host/src/habits-v4-migrate';

const builtin: HabitPreset = {
  id: 'water',
  name: '喝水',
  since: '2026-01-01',
  frequency: { type: 'days', days: [1, 3] },
  target: { type: 'count', amount: 8, unit: '杯' },
  icon: 'droplets',
  accent: '#3f9f63',
  note: false,
  sort: 0,
};

const v3: HabitDataV3 = {
  version: 3,
  records: [
    {
      habitId: 'water',
      date: '2026-12-07',
      value: 8,
      note: '完成了',
      updated: '2026-12-07T10:00:00.000Z',
    },
  ],
  freeRecords: [
    {
      id: 'free-1',
      date: '2026-12-07',
      name: '俯卧撑',
      value: 30,
      unit: '个',
      note: '',
      updated: '2026-12-07T11:00:00.000Z',
    },
  ],
  customHabits: [
    {
      id: 'custom-1',
      name: '深蹲',
      unit: '个',
      since: '2026-12-01',
      pauses: [{ from: '2026-12-05', to: '2026-12-06' }],
      sort: 0,
      created: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'custom-2',
      name: '已停用',
      unit: '个',
      since: '2026-11-01',
      pauses: [{ from: '2026-12-01', to: null }],
      sort: 1,
      created: '2026-11-01T00:00:00.000Z',
    },
  ],
};

describe('habits v4 migration', () => {
  it('converts v3 builtins, custom habits, logs and quick logs', () => {
    const data = migrateV3ToV4(v3, [builtin], new Date('2026-12-10T00:00:00Z'));

    expect(data.version).toBe(4);
    expect(data.habits).toHaveLength(3);

    const water = data.habits.find((habit) => habit.id === 'water');
    expect(water).toMatchObject({
      name: '喝水',
      schedule: { type: 'weekdays', days: [1, 3] },
      goal: { type: 'atLeast', target: 8, unit: '杯' },
      noteEnabled: false,
      createdAt: '2026-01-01',
    });

    const custom = data.habits.find((habit) => habit.id === 'custom-1');
    expect(custom).toMatchObject({
      name: '深蹲',
      schedule: { type: 'daily' },
      goal: { type: 'free', unit: '个' },
      createdAt: '2026-12-01',
      pauses: [{ from: '2026-12-05', to: '2026-12-06' }],
    });

    // 旧版「停用中」等价于 v4 归档，迁移后可在管理页恢复
    const archived = data.habits.find((habit) => habit.id === 'custom-2');
    expect(archived).toMatchObject({
      archivedAt: '2026-12-01',
      pauses: [],
    });

    expect(data.logs).toEqual([
      {
        habitId: 'water',
        date: '2026-12-07',
        value: 8,
        note: '完成了',
        skipped: false,
        updated: '2026-12-07T10:00:00.000Z',
      },
    ]);
    expect(data.quickLogs[0]).toMatchObject({
      id: 'free-1',
      name: '俯卧撑',
      value: 30,
    });
    expect(data.settings.dayStartHour).toBe(4);
  });
});
