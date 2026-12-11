import path from 'node:path';
import { z } from 'zod';
import type { Context } from 'cordis';
import type { KernelPluginConfig } from '@workbench/kernel';
import {
  buildMonthReport,
  currentMonthKey,
  isValidMonth,
} from './habits-month';
import { builtinHabits, customHabitToPreset } from './habits-presets';
import { buildViews, toDateKey } from './habits-stats';
import { HabitsStore } from './habits-store';
import { isValidDate } from './habits-types';

const dateSchema = z.string().refine(isValidDate, '日期无效');

const checkInSchema = z.object({
  habitId: z.string().min(1),
  date: dateSchema,
  value: z.number().min(0).max(1000000).optional(),
  note: z.string().max(200).optional(),
});

const uncheckSchema = z.object({
  habitId: z.string().min(1),
  date: dateSchema,
});

const monthSchema = z.object({
  month: z.string().refine(isValidMonth, '月份无效').optional(),
});

const quickAddSchema = z.object({
  date: dateSchema,
  name: z.string().trim().min(1).max(40),
  value: z.number().min(0).max(1000000),
  unit: z.string().max(10).optional(),
  note: z.string().max(200).optional(),
  persist: z.boolean().optional(),
});

const freeSaveSchema = quickAddSchema.extend({
  id: z.string().min(1).optional(),
});

const freeDeleteSchema = z.object({ id: z.string().min(1) });

const customArchiveSchema = z.object({
  id: z.string().min(1),
  archived: z.boolean(),
});

export async function habitsStorePlugin(
  _ctx: Context,
  config: KernelPluginConfig,
): Promise<void> {
  const dataDir =
    typeof config.dataDir === 'string'
      ? config.dataDir
      : path.join(process.cwd(), '.workbench-data', 'habits-store');
  const store = new HabitsStore(dataDir);
  const builtin = builtinHabits();
  const builtinIds = new Set(builtin.map((habit) => habit.id));

  const allHabits = (data: Awaited<ReturnType<HabitsStore['state']>>) => [
    ...builtin,
    ...data.customHabits.map(customHabitToPreset),
  ];

  const isKnownHabit = (id: string): boolean =>
    builtinIds.has(id) || store.hasCustomHabit(id);

  config.register('habits.state', async () => {
    const data = await store.state();
    const today = toDateKey(new Date());
    return {
      habits: buildViews(allHabits(data), data.records, today),
      records: data.records,
      freeRecords: data.freeRecords.filter((record) => record.date === today),
      customHabits: data.customHabits,
      today,
    };
  });

  config.register('habits.month', async (params) => {
    const { month } = monthSchema.parse(params ?? {});
    const today = toDateKey(new Date());
    const data = await store.state();
    const key = month ?? currentMonthKey(today);
    return {
      ...buildMonthReport(allHabits(data), data.records, key, today),
      freeRecords: data.freeRecords.filter((record) =>
        record.date.startsWith(key),
      ),
    };
  });

  config.register('habits.checkIn', (params) => {
    const input = checkInSchema.parse(params);
    if (!isKnownHabit(input.habitId)) throw new Error('打卡项不存在');
    return store.checkIn(input);
  });

  config.register('habits.uncheck', async (params) => {
    const input = uncheckSchema.parse(params);
    if (!isKnownHabit(input.habitId)) throw new Error('打卡项不存在');
    await store.uncheck(input);
    return { ok: true };
  });

  config.register('habits.quickAdd', (params) =>
    store.quickAdd(quickAddSchema.parse(params)),
  );

  config.register('habits.free.save', (params) =>
    store.saveFree(freeSaveSchema.parse(params)),
  );

  config.register('habits.free.delete', async (params) => {
    const input = freeDeleteSchema.parse(params);
    await store.deleteFree(input.id);
    return { ok: true };
  });

  config.register('habits.custom.archive', (params) =>
    store.archiveCustom(customArchiveSchema.parse(params)),
  );
}
