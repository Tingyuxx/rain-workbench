import path from 'node:path';
import { z } from 'zod';
import type { Context } from 'cordis';
import type { KernelPluginConfig } from '@workbench/kernel';
import {
  currentMonthKey,
  isValidDateKey,
  isValidMonthKey,
  localTodayKey,
} from './finance-format';
import {
  buildNetWorthTrendWith,
  categoryTotals,
  dailyTotals,
  summarizeTransactions,
  tagTotals,
} from './finance-report';
import {
  prepareImportRows,
  previewCsv,
  type CsvMapping,
} from './finance-csv';
import { FinanceStore } from './finance-store';
import { buildYearReport } from './finance-year';
import { createOperationSnapshot } from './op-snapshot';

const moneySchema = z.union([z.string().min(1), z.number()]);

const accountSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(40),
  type: z.enum(['cash', 'bank', 'credit', 'loan', 'investment']),
  openingBalance: moneySchema.optional(),
  sort: z.number().int().min(0).max(10000).optional(),
});

const accountArchiveSchema = z.object({
  id: z.string().min(1),
  archived: z.boolean(),
});

const categorySchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(20),
  kind: z.enum(['income', 'expense']),
  icon: z.string().max(20).optional(),
  parentId: z.string().min(1).nullable().optional(),
});

const categoryArchiveSchema = z.object({
  id: z.string().min(1),
  archived: z.boolean(),
});

const postingSchema = z.object({
  accountId: z.string().min(1).optional(),
  categoryId: z.string().min(1).optional(),
  amount: moneySchema,
});

const transactionSchema = z.object({
  id: z.string().min(1).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  payee: z.string().max(60).optional(),
  note: z.string().max(200).optional(),
  postings: z.array(postingSchema).min(2).max(50),
  // 空标签与重复在 store 的 normalizeTags 里丢弃/去重，再限 10 个
  tags: z.array(z.string().max(20)).max(20).optional(),
});

const deleteSchema = z.object({ id: z.string().min(1) });

const dateKeySchema = z
  .string()
  .refine((value) => isValidDateKey(value), '日期无效');

const transactionSearchSchema = z.object({
  query: z.string().max(100).optional(),
  kind: z.enum(['expense', 'income', 'transfer']).optional(),
  accountId: z.string().min(1).optional(),
  categoryId: z.string().min(1).optional(),
  tag: z.string().max(20).optional(),
  from: dateKeySchema.optional(),
  to: dateKeySchema.optional(),
  minAmount: moneySchema.optional(),
  maxAmount: moneySchema.optional(),
});

const presetSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(20),
  kind: z.enum(['expense', 'income', 'transfer']),
  accountId: z.string().min(1).optional(),
  toAccountId: z.string().min(1).optional(),
  categoryId: z.string().min(1).optional(),
  payee: z.string().max(60).optional(),
  note: z.string().max(200).optional(),
  tags: z.array(z.string().max(20)).max(20).optional(),
});

const adjustSchema = z.object({
  accountId: z.string().min(1),
  targetBalance: moneySchema,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().max(200).optional(),
});

const monthSchema = z.object({ month: z.string().optional() });

const yearSchema = z.object({
  year: z.string().regex(/^\d{4}$/).optional(),
});

const csvMappingSchema = z.object({
  dateColumn: z.number().int().min(0).max(200),
  amountColumn: z.number().int().min(0).max(200),
  payeeColumn: z.number().int().min(0).max(200).optional(),
  noteColumn: z.number().int().min(0).max(200).optional(),
  categoryColumn: z.number().int().min(0).max(200).optional(),
  dateFormat: z.enum(['YYYY-MM-DD', 'YYYY/MM/DD', 'MM/DD/YYYY', 'YYYYMMDD']),
  invertSign: z.boolean().optional(),
  directionColumn: z.number().int().min(0).max(200).optional(),
  directionExpense: z.string().max(20).optional(),
  directionIncome: z.string().max(20).optional(),
});

const previewSchema = z.object({ text: z.string().min(1) });

const importSchema = z.object({
  text: z.string().min(1),
  mapping: csvMappingSchema,
  accountId: z.string().min(1),
  defaultExpenseCategoryId: z.string().min(1),
  defaultIncomeCategoryId: z.string().min(1),
  allowDuplicates: z.boolean().optional(),
  dryRun: z.boolean().optional(),
});

const undoImportSchema = z.object({ batchId: z.string().min(1) });

export async function financeStorePlugin(
  _ctx: Context,
  config: KernelPluginConfig,
): Promise<void> {
  const dataDir =
    typeof config.dataDir === 'string'
      ? config.dataDir
      : path.join(process.cwd(), '.workbench-data', 'finance-store');
  const store = new FinanceStore(dataDir);
  store.init();

  const profileDir =
    typeof config.profileDir === 'string' ? config.profileDir : null;
  const snapshotFinance = async (
    trigger: string,
    label: string,
  ): Promise<void> => {
    if (!profileDir) return;
    await createOperationSnapshot({
      profileDir,
      modules: ['finance'],
      trigger,
      label,
    });
  };

  config.register('finance.state', async () => {
    const accounts = store.listAccounts();
    const categories = store.listCategories(false);
    const today = localTodayKey();
    const month = currentMonthKey(today);
    const transactions = store.listMonthTransactions(month);
    const todayTransactions = transactions.filter(
      (transaction) => transaction.date === today,
    );
    return {
      accounts,
      categories,
      netWorthMinor: store.netWorthNow(),
      monthSummary: summarizeTransactions(transactions),
      todaySummary: summarizeTransactions(todayTransactions),
      recentTransactions: store.listRecentTransactions(5),
      presets: store.listPresets(),
      netWorthTrend: buildNetWorthTrendWith(
        (dateKeys) => store.netWorthSeries(dateKeys),
        today,
      ),
    };
  });

  config.register('finance.month', async (params) => {
    const { month } = monthSchema.parse(params ?? {});
    const today = localTodayKey();
    const key = month ?? currentMonthKey(today);
    if (!isValidMonthKey(key)) throw new Error('月份无效');
    const transactions = store.listMonthTransactions(key);
    return {
      month: key,
      today,
      transactions,
      summary: summarizeTransactions(transactions),
      expenseCategories: categoryTotals(transactions, 'expense'),
      incomeCategories: categoryTotals(transactions, 'income'),
      expenseTags: tagTotals(transactions, 'expense'),
      incomeTags: tagTotals(transactions, 'income'),
      daily: dailyTotals(transactions, key, today),
      netWorthTrend: buildNetWorthTrendWith(
        (dateKeys) => store.netWorthSeries(dateKeys),
        today,
      ),
    };
  });

  config.register('finance.suggestions', () => store.listSuggestions());

  config.register('finance.transactions', (params) => {
    const filters = transactionSearchSchema.parse(params ?? {});
    return {
      transactions: store.searchTransactions({
        ...filters,
        minAmount:
          filters.minAmount !== undefined
            ? String(filters.minAmount)
            : undefined,
        maxAmount:
          filters.maxAmount !== undefined
            ? String(filters.maxAmount)
            : undefined,
      }),
    };
  });

  config.register('finance.presets', () => store.listPresets());

  config.register('finance.savePreset', (params) =>
    store.saveTemplate(presetSchema.parse(params)),
  );

  config.register('finance.deletePreset', (params) => {
    store.deleteTemplate(deleteSchema.parse(params).id);
    return { ok: true };
  });

  config.register('finance.year', (params) => {
    const { year } = yearSchema.parse(params ?? {});
    const today = localTodayKey();
    const key = year ?? today.slice(0, 4);
    return buildYearReport(key, store.listYearTransactions(key), today);
  });

  config.register('finance.saveAccount', (params) =>
    store.saveAccount(accountSchema.parse(params)),
  );

  config.register('finance.archiveAccount', (params) => {
    const input = accountArchiveSchema.parse(params);
    return store.archiveAccount(input.id, input.archived);
  });

  config.register('finance.saveCategory', (params) =>
    store.saveCategory(categorySchema.parse(params)),
  );

  config.register('finance.archiveCategory', (params) => {
    const input = categoryArchiveSchema.parse(params);
    return store.archiveCategory(input.id, input.archived);
  });

  config.register('finance.saveTransaction', (params) =>
    store.saveTransaction(transactionSchema.parse(params)),
  );

  config.register('finance.deleteTransaction', (params) => {
    const { id } = deleteSchema.parse(params);
    return { ok: store.deleteTransaction(id) };
  });

  config.register('finance.adjustBalance', (params) =>
    store.adjustBalance(adjustSchema.parse(params)),
  );

  config.register('finance.previewCsv', (params) => {
    const { text } = previewSchema.parse(params);
    return previewCsv(text);
  });

  config.register('finance.importCsv', async (params) => {
    const input = importSchema.parse(params);
    const account = store.getAccount(input.accountId);
    if (!account) throw new Error('账户不存在');
    if (account.archived) throw new Error('账户已归档');
    const categories = store.listCategories(false);
    const prepared = prepareImportRows({
      text: input.text,
      mapping: input.mapping as CsvMapping,
      accountId: input.accountId,
      categories,
      defaultExpenseCategoryId: input.defaultExpenseCategoryId,
      defaultIncomeCategoryId: input.defaultIncomeCategoryId,
      allowDuplicates: true,
    });

    let rows = prepared.rows;
    let skipped = prepared.skipped;
    if (!input.allowDuplicates && rows.length > 0) {
      const existing = store.findExistingHashes(
        rows.map((row) => row.dedupeHash),
      );
      const seen = new Set<string>();
      rows = rows.filter((row) => {
        if (existing.has(row.dedupeHash) || seen.has(row.dedupeHash)) {
          skipped += 1;
          return false;
        }
        seen.add(row.dedupeHash);
        return true;
      });
    }

    if (input.dryRun) {
      return {
        imported: rows.length,
        skipped,
        errors: prepared.errors,
        errorCount: prepared.errorCount,
        batchId: null,
      };
    }

    if (rows.length > 0) {
      await snapshotFinance('finance.importCsv', '财务导入');
    }

    const { batchId, imported } = store.importBatch(rows, skipped);
    return {
      imported,
      skipped,
      errors: prepared.errors,
      errorCount: prepared.errorCount,
      batchId,
    };
  });

  config.register('finance.undoImport', async (params) => {
    const { batchId } = undoImportSchema.parse(params);
    await snapshotFinance('finance.undoImport', '撤销导入');
    return store.undoImport(batchId);
  });
}
