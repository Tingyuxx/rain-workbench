import path from 'node:path';
import { z } from 'zod';
import type { Context } from 'cordis';
import type { KernelPluginConfig } from '@workbench/kernel';
import { buildViews, toDateKey } from './habits-stats';
import { HabitsStore, isValidDate } from './habits-store';

const frequencySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('daily') }),
  z.object({ type: z.literal('weekly'), times: z.number().int().min(1).max(7) }),
  z.object({
    type: z.literal('days'),
    days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  }),
]);

const targetSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('check') }),
  z.object({
    type: z.literal('count'),
    amount: z.number().positive().max(100000),
    unit: z.string().max(10),
  }),
  z.object({
    type: z.literal('duration'),
    minutes: z.number().int().min(1).max(1440),
  }),
]);

const saveHabitSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(40),
  frequency: frequencySchema,
  target: targetSchema,
});

const idSchema = z.object({ id: z.string().min(1) });

const statusSchema = z.object({
  id: z.string().min(1),
  archived: z.boolean().optional(),
  paused: z.boolean().optional(),
});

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

export async function habitsStorePlugin(
  _ctx: Context,
  config: KernelPluginConfig,
): Promise<void> {
  const dataDir =
    typeof config.dataDir === 'string'
      ? config.dataDir
      : path.join(process.cwd(), '.workbench-data', 'habits-store');
  const store = new HabitsStore(dataDir);

  config.register('habits.state', async () => {
    const data = await store.state();
    const today = toDateKey(new Date());
    return {
      habits: buildViews(data.habits, data.records, today),
      records: data.records,
      today,
    };
  });

  config.register('habits.saveHabit', (params) =>
    store.saveHabit(saveHabitSchema.parse(params)),
  );

  config.register('habits.deleteHabit', async (params) => {
    await store.deleteHabit(idSchema.parse(params).id);
    return { ok: true };
  });

  config.register('habits.setHabitStatus', (params) =>
    store.setHabitStatus(statusSchema.parse(params)),
  );

  config.register('habits.checkIn', (params) =>
    store.checkIn(checkInSchema.parse(params)),
  );

  config.register('habits.uncheck', async (params) => {
    await store.uncheck(uncheckSchema.parse(params));
    return { ok: true };
  });
}
