import type {
  HabitDataV4,
  HabitGoalV4,
  HabitGroupV4,
  HabitLogV4,
  HabitPauseV4,
  HabitScheduleV4,
  HabitSettingsV4,
  HabitV4,
  QuickLogV4,
} from './habits-v4-types';
import { DEFAULT_HABIT_SETTINGS, isValidDateKey } from './habits-v4-types';
import {
  isValidGoal as isValidGoalShape,
  isValidSchedule as isValidScheduleShape,
} from './habits-v4-schedule';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parsePause(value: unknown): HabitPauseV4 | null {
  if (!isRecord(value) || !isValidDateKey(value.from)) return null;
  return {
    from: value.from,
    to: isValidDateKey(value.to) ? value.to : null,
  };
}

function parseHabit(value: unknown): HabitV4 | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || typeof value.name !== 'string') {
    return null;
  }
  if (!isValidScheduleShape(value.schedule) || !isValidGoalShape(value.goal)) {
    return null;
  }
  const createdAt = isValidDateKey(value.createdAt)
    ? value.createdAt
    : null;
  if (!createdAt) return null;
  return {
    id: value.id,
    name: value.name.slice(0, 40),
    icon: typeof value.icon === 'string' ? value.icon : 'circle',
    color: typeof value.color === 'string' ? value.color : '#3f7d95',
    groupId: typeof value.groupId === 'string' ? value.groupId : null,
    schedule: value.schedule as HabitScheduleV4,
    goal: value.goal as HabitGoalV4,
    noteEnabled: value.noteEnabled === true,
    createdAt,
    archivedAt: isValidDateKey(value.archivedAt) ? value.archivedAt : null,
    pauses: (Array.isArray(value.pauses) ? value.pauses : [])
      .map(parsePause)
      .filter((item): item is HabitPauseV4 => item !== null),
    sort: typeof value.sort === 'number' ? value.sort : 0,
  };
}

function parseLog(value: unknown): HabitLogV4 | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.habitId !== 'string' ||
    !isValidDateKey(value.date)
  ) {
    return null;
  }
  const raw = Number(value.value);
  if (!Number.isFinite(raw) || raw < 0 || raw > 1000000) return null;
  return {
    habitId: value.habitId,
    date: value.date,
    value: raw,
    note: typeof value.note === 'string' ? value.note.slice(0, 200) : '',
    skipped: value.skipped === true,
    updated: typeof value.updated === 'string' ? value.updated : '',
  };
}

function parseQuick(value: unknown): QuickLogV4 | null {
  if (!isRecord(value) || typeof value.id !== 'string') return null;
  if (!isValidDateKey(value.date) || typeof value.name !== 'string') {
    return null;
  }
  const raw = Number(value.value);
  if (!Number.isFinite(raw) || raw < 0 || raw > 1000000) return null;
  return {
    id: value.id,
    date: value.date,
    name: value.name.slice(0, 40),
    value: raw,
    unit: typeof value.unit === 'string' ? value.unit.slice(0, 10) : '个',
    note: typeof value.note === 'string' ? value.note.slice(0, 200) : '',
    updated: typeof value.updated === 'string' ? value.updated : '',
  };
}

function parseGroup(value: unknown): HabitGroupV4 | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || typeof value.name !== 'string') {
    return null;
  }
  return {
    id: value.id,
    name: value.name.slice(0, 40),
    sort: typeof value.sort === 'number' ? value.sort : 0,
  };
}

function parseSettings(value: unknown): HabitSettingsV4 {
  if (!isRecord(value)) return { ...DEFAULT_HABIT_SETTINGS };
  const hour = Number(value.dayStartHour);
  return {
    dayStartHour:
      Number.isInteger(hour) && hour >= 0 && hour <= 12
        ? hour
        : DEFAULT_HABIT_SETTINGS.dayStartHour,
    allowSkip: value.allowSkip !== false,
  };
}

/** v4 文件按严格模式读取：任一条目非法都视为文件损坏，避免静默丢数据 */
export function parseHabitDataV4(value: unknown): HabitDataV4 | undefined {
  if (!isRecord(value) || value.version !== 4) return undefined;
  if (
    !Array.isArray(value.habits) ||
    !Array.isArray(value.logs) ||
    !Array.isArray(value.quickLogs) ||
    !Array.isArray(value.groups)
  ) {
    return undefined;
  }

  const habits = value.habits.map(parseHabit);
  if (habits.some((item) => item === null)) return undefined;
  const logs = value.logs.map(parseLog);
  if (logs.some((item) => item === null)) return undefined;
  const quickLogs = value.quickLogs.map(parseQuick);
  if (quickLogs.some((item) => item === null)) return undefined;
  const groups = value.groups.map(parseGroup);
  if (groups.some((item) => item === null)) return undefined;

  return {
    version: 4,
    habits: habits as HabitV4[],
    logs: logs as HabitLogV4[],
    quickLogs: quickLogs as QuickLogV4[],
    groups: groups as HabitGroupV4[],
    settings: parseSettings(value.settings),
  };
}
