import path from 'node:path';
import { z } from 'zod';
import type { Context } from 'cordis';
import type { KernelPluginConfig } from '@workbench/kernel';
import { builtinHabits } from './habits-presets';
import { HabitsV4Store } from './habits-v4-store';
import {
  buildMonthState,
  buildTodayState,
  buildYearState,
} from './habits-v4-stats';
import {
  buildExportBundle,
  exportCsv,
  parseImportBundle,
  previewImport,
} from './habits-v4-export';
import { isValidDateKey, logicalTodayKey } from './habits-v4-types';

const dateSchema = z.string().refine(isValidDateKey, '日期无效');
const pauseSchema = z.object({
  from: dateSchema,
  to: dateSchema.nullable(),
});
const monthSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
});
const yearSchema = z.object({
  year: z.number().int().min(1970).max(2100),
});

const scheduleSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('daily') }),
  z.object({
    type: z.literal('weekdays'),
    days: z.array(z.number().int().min(0).max(6)).min(1),
  }),
  z.object({
    type: z.literal('timesPerWeek'),
    times: z.number().int().min(1).max(7),
  }),
  z.object({
    type: z.literal('everyNDays'),
    n: z.number().int().min(2).max(365),
    anchor: dateSchema,
  }),
]);

const goalSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('check') }),
  z.object({
    type: z.literal('atLeast'),
    target: z.number().min(0).max(1_000_000),
    unit: z.string().max(10),
  }),
  z.object({
    type: z.literal('atMost'),
    limit: z.number().min(0).max(1_000_000),
    unit: z.string().max(10),
  }),
  z.object({
    type: z.literal('duration'),
    minutes: z.number().min(1).max(1440),
  }),
  z.object({ type: z.literal('free'), unit: z.string().max(10) }),
]);

const habitSaveSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(40),
  icon: z.string().max(20).optional(),
  color: z.string().max(20).optional(),
  groupId: z.string().min(1).nullable().optional(),
  schedule: scheduleSchema,
  goal: goalSchema,
  noteEnabled: z.boolean().optional(),
  createdAt: dateSchema.optional(),
  archivedAt: dateSchema.nullable().optional(),
  pauses: z.array(pauseSchema).max(200).optional(),
  sort: z.number().int().min(0).max(1_000_000).optional(),
});

const habitIdSchema = z.object({ id: z.string().min(1) });
const archiveSchema = z.object({ id: z.string().min(1), archived: z.boolean() });
const reorderSchema = z.object({ ids: z.array(z.string().min(1)).max(500) });
const groupSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(40),
});
const logSchema = z.object({
  habitId: z.string().min(1),
  date: dateSchema,
  value: z.number().min(0).max(1_000_000),
  note: z.string().max(200).optional(),
  skipped: z.boolean().optional(),
});
const logRemoveSchema = z.object({
  habitId: z.string().min(1),
  date: dateSchema,
});
const quickSchema = z.object({
  id: z.string().min(1).optional(),
  date: dateSchema,
  name: z.string().trim().min(1).max(40),
  value: z.number().min(0).max(1_000_000),
  unit: z.string().max(10).optional(),
  note: z.string().max(200).optional(),
});
const quickIdSchema = z.object({ id: z.string().min(1) });
const settingsSchema = z.object({
  dayStartHour: z.number().int().min(0).max(12).optional(),
  allowSkip: z.boolean().optional(),
});
const importSchema = z.object({
  payload: z.unknown(),
  mode: z.enum(['merge', 'replace']).optional(),
});

async function seedE2E(store: HabitsV4Store): Promise<void> {
  if (process.env.WORKBENCH_HABITS_E2E !== '1') return;
  const state = await store.state();
  if (state.habits.length > 0) return;
  await store.saveHabit({
    name: '早睡',
    icon: 'moon',
    color: '#5b7bd5',
    schedule: { type: 'daily' },
    goal: { type: 'check' },
  });
  await store.saveHabit({
    name: '喝水',
    icon: 'droplets',
    color: '#3f9f63',
    schedule: { type: 'daily' },
    goal: { type: 'atLeast', target: 8, unit: '杯' },
  });
}

export async function habitsV4Plugin(
  _ctx: Context,
  config: KernelPluginConfig,
): Promise<void> {
  const dataDir =
    typeof config.dataDir === 'string'
      ? config.dataDir
      : path.join(process.cwd(), '.workbench-data', 'habits-store');
  const store = new HabitsV4Store(dataDir, builtinHabits());
  await seedE2E(store);

  config.register('habits.state', async () => {
    const data = await store.state();
    const today = logicalTodayKey(new Date(), data.settings.dayStartHour);
    return buildTodayState(data, today);
  });

  config.register('habits.month', async (params) => {
    const { month } = monthSchema.parse(params);
    const data = await store.state();
    const today = logicalTodayKey(new Date(), data.settings.dayStartHour);
    return buildMonthState(data, month, today);
  });
  config.register('habits.year', async (params) => {
    const { year } = yearSchema.parse(params);
    const data = await store.state();
    const today = logicalTodayKey(new Date(), data.settings.dayStartHour);
    return buildYearState(data, year, today);
  });

  config.register('habits.saveHabit', (params) =>
    store.saveHabit(habitSaveSchema.parse(params)),
  );
  config.register('habits.deleteHabit', (params) =>
    store.deleteHabit(habitIdSchema.parse(params).id),
  );
  config.register('habits.archiveHabit', (params) => {
    const input = archiveSchema.parse(params);
    return store.archiveHabit(input.id, input.archived);
  });
  config.register('habits.reorderHabits', async (params) => {
    await store.reorderHabits(reorderSchema.parse(params).ids);
    return { ok: true };
  });

  config.register('habits.saveGroup', (params) =>
    store.saveGroup(groupSchema.parse(params)),
  );
  config.register('habits.deleteGroup', (params) =>
    store.deleteGroup(habitIdSchema.parse(params).id),
  );

  config.register('habits.saveLog', (params) =>
    store.saveLog(logSchema.parse(params)),
  );
  config.register('habits.removeLog', async (params) => {
    const input = logRemoveSchema.parse(params);
    await store.removeLog(input.habitId, input.date);
    return { ok: true };
  });

  config.register('habits.saveQuick', (params) =>
    store.saveQuick(quickSchema.parse(params)),
  );
  config.register('habits.removeQuick', async (params) => {
    await store.removeQuick(quickIdSchema.parse(params).id);
    return { ok: true };
  });

  config.register('habits.saveSettings', (params) =>
    store.saveSettings(settingsSchema.parse(params)),
  );

  config.register('habits.exportJson', async () =>
    buildExportBundle(await store.state()),
  );
  config.register('habits.exportCsv', async () => ({
    csv: exportCsv(await store.state()),
  }));
  config.register('habits.importPreview', async (params) => {
    const { payload } = importSchema.parse(params);
    const incoming = parseImportBundle(payload);
    if (!incoming) throw new Error('导入文件格式无效');
    return previewImport(await store.state(), incoming);
  });
  config.register('habits.importApply', async (params) => {
    const { payload, mode } = importSchema.parse(params);
    const incoming = parseImportBundle(payload);
    if (!incoming) throw new Error('导入文件格式无效');
    return store.importData(incoming, mode ?? 'merge');
  });
}
