import { describe, expect, it } from 'vitest';
import {
  buildExportBundle,
  exportCsv,
  mergeImport,
  parseImportBundle,
  previewImport,
} from '../../apps/desktop-host/src/habits-v4-export';
import {
  DEFAULT_HABIT_SETTINGS,
  type HabitDataV4,
  type HabitV4,
} from '../../apps/desktop-host/src/habits-v4-types';

function habit(id: string, name: string, sort = 0): HabitV4 {
  return {
    id,
    name,
    icon: 'circle',
    color: '#3f7d95',
    groupId: null,
    schedule: { type: 'daily' },
    goal: { type: 'check' },
    noteEnabled: true,
    createdAt: '2026-12-01',
    archivedAt: null,
    pauses: [],
    sort,
  };
}

function data(): HabitDataV4 {
  return {
    version: 4,
    habits: [habit('a', '阅读'), habit('b', '跑步', 1)],
    logs: [
      {
        habitId: 'a',
        date: '2026-12-10',
        value: 1,
        note: '读到 "好" 句, 很赞',
        skipped: false,
        updated: '2026-12-10T00:00:00.000Z',
      },
    ],
    quickLogs: [
      {
        id: 'q1',
        date: '2026-12-10',
        name: '拉伸',
        value: 10,
        unit: '分钟',
        note: '',
        updated: '2026-12-10T00:00:00.000Z',
      },
    ],
    groups: [],
    settings: { ...DEFAULT_HABIT_SETTINGS },
  };
}

describe('habits v4 export', () => {
  it('round-trips the full JSON bundle', () => {
    const bundle = buildExportBundle(data(), '2026-12-10T12:00:00.000Z');
    const parsed = parseImportBundle(
      JSON.parse(JSON.stringify(bundle)) as unknown,
    );
    expect(parsed).toEqual(data());
  });

  it('previews and merges imported data with conflicts', () => {
    const current = data();
    const incoming = data();
    incoming.habits[0] = { ...incoming.habits[0], name: '深度阅读' };
    incoming.logs[0] = { ...incoming.logs[0], value: 2 };
    incoming.quickLogs.push({
      id: 'q2',
      date: '2026-12-10',
      name: '俯卧撑',
      value: 30,
      unit: '个',
      note: '',
      updated: '2026-12-10T00:00:00.000Z',
    });

    expect(previewImport(current, incoming)).toMatchObject({
      habitsNew: 0,
      habitsUpdated: 2,
      logsNew: 0,
      logsUpdated: 1,
      quickNew: 1,
      conflicts: 3,
    });

    const merged = mergeImport(current, incoming);
    expect(merged.habits[0].name).toBe('深度阅读');
    expect(merged.logs[0].value).toBe(2);
    expect(merged.quickLogs).toHaveLength(2);
  });

  it('exports CSV with escaped notes and quick records', () => {
    const csv = exportCsv(data());
    expect(csv.split('\n')[0]).toBe(
      'type,date,habit,value,unit,note,skipped',
    );
    expect(csv).toContain('habit,2026-12-10,阅读,1,,');
    expect(csv).toContain('"读到 ""好"" 句, 很赞"');
    expect(csv).toContain('quick,2026-12-10,拉伸,10,分钟,,false');
  });
});
