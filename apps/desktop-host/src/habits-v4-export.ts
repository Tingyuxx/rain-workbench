import type {
  HabitDataV4,
  HabitGroupV4,
  HabitLogV4,
  HabitV4,
  QuickLogV4,
} from './habits-v4-types';
import { parseHabitDataV4 } from './habits-v4-parse';

export interface HabitsExportBundle {
  format: 'tingyu-habits';
  version: 4;
  exportedAt: string;
  data: HabitDataV4;
}

export interface ImportPreview {
  habitsNew: number;
  habitsUpdated: number;
  logsNew: number;
  logsUpdated: number;
  quickNew: number;
  groupsNew: number;
  conflicts: number;
}

export function buildExportBundle(
  data: HabitDataV4,
  exportedAt = new Date().toISOString(),
): HabitsExportBundle {
  return {
    format: 'tingyu-habits',
    version: 4,
    exportedAt,
    data: structuredClone(data),
  };
}

export function parseImportBundle(value: unknown): HabitDataV4 | undefined {
  if (typeof value === 'object' && value !== null) {
    const bundle = value as {
      format?: unknown;
      version?: unknown;
      data?: unknown;
    };
    if (bundle.format === 'tingyu-habits' && bundle.version === 4) {
      return parseHabitDataV4(bundle.data);
    }
  }
  return parseHabitDataV4(value);
}

function logKey(log: HabitLogV4): string {
  return `${log.habitId}:${log.date}`;
}

export function previewImport(
  current: HabitDataV4,
  incoming: HabitDataV4,
): ImportPreview {
  const habitIds = new Set(current.habits.map((habit) => habit.id));
  const logKeys = new Set(current.logs.map(logKey));
  const quickIds = new Set(current.quickLogs.map((item) => item.id));
  const groupIds = new Set(current.groups.map((item) => item.id));

  let habitsNew = 0;
  let habitsUpdated = 0;
  for (const habit of incoming.habits) {
    if (habitIds.has(habit.id)) habitsUpdated += 1;
    else habitsNew += 1;
  }
  let logsNew = 0;
  let logsUpdated = 0;
  for (const log of incoming.logs) {
    if (logKeys.has(logKey(log))) logsUpdated += 1;
    else logsNew += 1;
  }
  const quickNew = incoming.quickLogs.filter(
    (item) => !quickIds.has(item.id),
  ).length;
  const groupsNew = incoming.groups.filter(
    (item) => !groupIds.has(item.id),
  ).length;

  return {
    habitsNew,
    habitsUpdated,
    logsNew,
    logsUpdated,
    quickNew,
    groupsNew,
    conflicts: habitsUpdated + logsUpdated,
  };
}

/** 合并导入：同 id/同日期以导入数据为准，不动未涉及的本地数据 */
export function mergeImport(
  current: HabitDataV4,
  incoming: HabitDataV4,
): HabitDataV4 {
  const habits = new Map<string, HabitV4>(
    current.habits.map((habit) => [habit.id, habit]),
  );
  for (const habit of incoming.habits) habits.set(habit.id, habit);

  const logs = new Map<string, HabitLogV4>(
    current.logs.map((log) => [logKey(log), log]),
  );
  for (const log of incoming.logs) logs.set(logKey(log), log);

  const quickLogs = new Map<string, QuickLogV4>(
    current.quickLogs.map((item) => [item.id, item]),
  );
  for (const item of incoming.quickLogs) quickLogs.set(item.id, item);

  const groups = new Map<string, HabitGroupV4>(
    current.groups.map((group) => [group.id, group]),
  );
  for (const group of incoming.groups) groups.set(group.id, group);

  return {
    version: 4,
    habits: [...habits.values()].sort((a, b) => a.sort - b.sort),
    logs: [...logs.values()],
    quickLogs: [...quickLogs.values()],
    groups: [...groups.values()].sort((a, b) => a.sort - b.sort),
    settings: { ...incoming.settings },
  };
}

export function applyImport(
  current: HabitDataV4,
  incoming: HabitDataV4,
  mode: 'merge' | 'replace',
): HabitDataV4 {
  return mode === 'replace' ? structuredClone(incoming) : mergeImport(current, incoming);
}

function csvCell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** 记录导出为 CSV；习惯名按 id 映射，找不到时保留 id */
export function exportCsv(data: HabitDataV4): string {
  const names = new Map(data.habits.map((habit) => [habit.id, habit.name]));
  const lines = ['type,date,habit,value,unit,note,skipped'];
  for (const log of data.logs) {
    lines.push(
      [
        'habit',
        log.date,
        names.get(log.habitId) ?? log.habitId,
        String(log.value),
        '',
        log.note,
        log.skipped ? 'true' : 'false',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  for (const item of data.quickLogs) {
    lines.push(
      [
        'quick',
        item.date,
        item.name,
        String(item.value),
        item.unit,
        item.note,
        'false',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}
