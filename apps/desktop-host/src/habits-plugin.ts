import path from 'node:path';
import { z } from 'zod';
import type { Context } from 'cordis';
import type { KernelPluginConfig } from '@workbench/kernel';
import {
  buildMonthReport,
  currentMonthKey,
  isValidMonth,
} from './habits-month';
import { builtinHabits } from './habits-presets';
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

export async function habitsStorePlugin(
  _ctx: Context,
  config: KernelPluginConfig,
): Promise<void> {
  const dataDir =
    typeof config.dataDir === 'string'
      ? config.dataDir
      : path.join(process.cwd(), '.workbench-data', 'habits-store');
  const store = new HabitsStore(dataDir);
  const habits = builtinHabits();
  const habitIds = new Set(habits.map((habit) => habit.id));

  config.register('habits.state', async () => {
    const data = await store.state();
    const today = toDateKey(new Date());
    return {
      habits: buildViews(habits, data.records, today),
      records: data.records,
      today,
    };
  });

  config.register('habits.month', async (params) => {
    const { month } = monthSchema.parse(params ?? {});
    const today = toDateKey(new Date());
    const data = await store.state();
    return buildMonthReport(
      habits,
      data.records,
      month ?? currentMonthKey(today),
      today,
    );
  });

  config.register('habits.checkIn', (params) => {
    const input = checkInSchema.parse(params);
    if (!habitIds.has(input.habitId)) throw new Error('打卡项不存在');
    return store.checkIn(input);
  });

  config.register('habits.uncheck', async (params) => {
    const input = uncheckSchema.parse(params);
    if (!habitIds.has(input.habitId)) throw new Error('打卡项不存在');
    await store.uncheck(input);
    return { ok: true };
  });
}
