import type {
  HabitData as HabitDataV3,
  HabitPause,
  HabitPreset,
  HabitTarget,
  HabitFrequency,
  CustomHabit,
} from './habits-types';
import type {
  HabitDataV4,
  HabitGoalV4,
  HabitPauseV4,
  HabitScheduleV4,
  HabitV4,
} from './habits-v4-types';
import { DEFAULT_HABIT_SETTINGS } from './habits-v4-types';

function scheduleFromV3(frequency: HabitFrequency): HabitScheduleV4 {
  if (frequency.type === 'weekly') {
    return { type: 'timesPerWeek', times: frequency.times };
  }
  if (frequency.type === 'days') {
    return { type: 'weekdays', days: [...frequency.days] };
  }
  return { type: 'daily' };
}

function goalFromV3(target: HabitTarget): HabitGoalV4 {
  if (target.type === 'count') {
    return { type: 'atLeast', target: target.amount, unit: target.unit };
  }
  if (target.type === 'duration') {
    return { type: 'duration', minutes: target.minutes };
  }
  if (target.type === 'free') {
    return { type: 'free', unit: target.unit };
  }
  return { type: 'check' };
}

function pausesFromV3(pauses: HabitPause[] | undefined): HabitPauseV4[] {
  return (pauses ?? []).map((pause) => ({
    from: pause.from,
    to: pause.to,
  }));
}

function fromPreset(preset: HabitPreset): HabitV4 {
  return {
    id: preset.id,
    name: preset.name,
    icon: preset.icon,
    color: preset.accent,
    groupId: null,
    schedule: scheduleFromV3(preset.frequency),
    goal: goalFromV3(preset.target),
    noteEnabled: preset.note,
    createdAt: preset.since,
    archivedAt: null,
    pauses: pausesFromV3(preset.pauses),
    sort: preset.sort,
  };
}

function fromCustom(custom: CustomHabit): HabitV4 {
  return {
    id: custom.id,
    name: custom.name,
    icon: 'sport',
    color: '#2f7d95',
    groupId: null,
    schedule: { type: 'daily' },
    goal: { type: 'free', unit: custom.unit },
    noteEnabled: true,
    createdAt: custom.created.slice(0, 10) || custom.since,
    archivedAt: null,
    pauses: pausesFromV3(custom.pauses),
    sort: 1000 + custom.sort,
  };
}

/**
 * v3（内置项 + customHabits + records + freeRecords）→ v4。
 * 内置项此时转成普通习惯；迁移后不再依赖代码里的预设。
 */
export function migrateV3ToV4(
  v3: HabitDataV3,
  builtinPresets: HabitPreset[],
  now = new Date(),
): HabitDataV4 {
  const habits: HabitV4[] = [];
  const seen = new Set<string>();

  for (const preset of builtinPresets) {
    if (seen.has(preset.id)) continue;
    seen.add(preset.id);
    habits.push(fromPreset(preset));
  }
  for (const custom of v3.customHabits) {
    if (seen.has(custom.id)) continue;
    seen.add(custom.id);
    habits.push(fromCustom(custom));
  }

  return {
    version: 4,
    habits: habits.sort((a, b) => a.sort - b.sort),
    logs: v3.records.map((record) => ({
      habitId: record.habitId,
      date: record.date,
      value: record.value,
      note: record.note,
      skipped: false,
      updated: record.updated || now.toISOString(),
    })),
    quickLogs: v3.freeRecords.map((record) => ({
      id: record.id,
      date: record.date,
      name: record.name,
      value: record.value,
      unit: record.unit,
      note: record.note,
      updated: record.updated || now.toISOString(),
    })),
    groups: [],
    settings: { ...DEFAULT_HABIT_SETTINGS },
  };
}
