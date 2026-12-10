import type { ImportRow } from './finance-import';
import {
  isValidDateKey,
  localTodayKey,
  parseMoneyToCents,
  transactionDedupeHash,
  type Category,
} from './finance-format';

const MAX_TEXT = 5 * 1024 * 1024;
const MAX_ROWS = 20_000;

export type CsvDateFormat =
  | 'YYYY-MM-DD'
  | 'YYYY/MM/DD'
  | 'MM/DD/YYYY'
  | 'YYYYMMDD';

export interface CsvMapping {
  dateColumn: number;
  amountColumn: number;
  payeeColumn?: number;
  noteColumn?: number;
  categoryColumn?: number;
  dateFormat: CsvDateFormat;
  invertSign?: boolean;
  directionColumn?: number;
  directionExpense?: string;
  directionIncome?: string;
}

export interface PrepareImportInput {
  text: string;
  mapping: CsvMapping;
  accountId: string;
  categories: Category[];
  defaultExpenseCategoryId: string;
  defaultIncomeCategoryId: string;
  existingHashes?: Set<string>;
  allowDuplicates?: boolean;
}

export interface PrepareImportResult {
  rows: ImportRow[];
  skipped: number;
  errors: string[];
  errorCount: number;
}

function detectDelimiter(line: string): string {
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') index += 1;
      else quoted = !quoted;
      continue;
    }
    if (!quoted && char in counts) counts[char] += 1;
  }
  let best = ',';
  for (const candidate of [',', ';', '\t']) {
    if (counts[candidate] > counts[best]) best = candidate;
  }
  return best;
}

export function parseCsv(text: string): string[][] {
  if (text.length > MAX_TEXT) throw new Error('CSV 文件过大（上限 5MB）');
  const source = text.replace(/^\uFEFF/, '');
  const newline = source.indexOf('\n');
  const firstLine = newline === -1 ? source : source.slice(0, newline);
  const delimiter = detectDelimiter(firstLine);

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      if (field !== '') throw new Error('CSV 引号位置无效');
      quoted = true;
    } else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      if (rows.length > MAX_ROWS + 1) {
        throw new Error('CSV 行数过多（上限 20,000 行）');
      }
    } else if (char !== '\r') {
      field += char;
    }
  }
  if (quoted) throw new Error('CSV 引号未闭合');
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((item) => item.some((value) => value.trim() !== ''));
}

export function previewCsv(text: string): {
  headers: string[];
  rows: string[][];
} {
  const rows = parseCsv(text);
  if (rows.length === 0) throw new Error('CSV 为空');
  const headers = rows[0].map(
    (header, index) => header.trim() || `第 ${index + 1} 列`,
  );
  return { headers, rows: rows.slice(1, 21) };
}

export function parseCsvDate(raw: string, format: CsvDateFormat): string {
  const value = raw.trim();
  let year = 0;
  let month = 0;
  let day = 0;
  if (format === 'YYYY-MM-DD') {
    const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
    if (match) [, year, month, day] = match.map(Number) as [
      number,
      number,
      number,
      number,
    ];
  } else if (format === 'YYYY/MM/DD') {
    const match = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(value);
    if (match) [, year, month, day] = match.map(Number) as [
      number,
      number,
      number,
      number,
    ];
  } else if (format === 'MM/DD/YYYY') {
    const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
    if (match) {
      const parts = match.map(Number);
      month = parts[1];
      day = parts[2];
      year = parts[3];
    }
  } else {
    const match = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
    if (match) [, year, month, day] = match.map(Number) as [
      number,
      number,
      number,
      number,
    ];
  }
  const key = `${String(year).padStart(4, '0')}-${String(month).padStart(
    2,
    '0',
  )}-${String(day).padStart(2, '0')}`;
  if (!isValidDateKey(key)) throw new Error(`日期无法识别：${raw}`);
  return key;
}

export function parseCsvAmount(raw: string): number {
  let value = raw.trim().replace(/["']/g, '');
  let negative = false;
  if (/^\(.*\)$/.test(value)) {
    negative = true;
    value = value.slice(1, -1);
  }
  if (value.startsWith('+')) value = value.slice(1);
  const cents = parseMoneyToCents(value);
  return negative ? -Math.abs(cents) : cents;
}

function cell(row: string[], index: number | undefined): string {
  if (index === undefined || index < 0 || index >= row.length) return '';
  return row[index] ?? '';
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function prepareImportRows(
  input: PrepareImportInput,
): PrepareImportResult {
  const rows = parseCsv(input.text);
  if (rows.length < 2) throw new Error('CSV 没有数据行');

  const categories = input.categories.filter((category) => !category.archived);
  const expenseDefault = categories.find(
    (category) =>
      category.id === input.defaultExpenseCategoryId &&
      category.kind === 'expense',
  );
  const incomeDefault = categories.find(
    (category) =>
      category.id === input.defaultIncomeCategoryId &&
      category.kind === 'income',
  );
  if (!expenseDefault || !incomeDefault) {
    throw new Error('默认分类无效');
  }

  const seen = new Set<string>();
  const result: ImportRow[] = [];
  const errors: string[] = [];
  let errorCount = 0;
  let skipped = 0;
  const today = localTodayKey();

  for (let index = 1; index < rows.length; index += 1) {
    const row = rows[index];
    const line = index + 1;
    if (row.every((value) => value.trim() === '')) continue;
    try {
      const date = parseCsvDate(
        cell(row, input.mapping.dateColumn),
        input.mapping.dateFormat,
      );
      if (date > today) throw new Error('未来日期');

      let amount = parseCsvAmount(cell(row, input.mapping.amountColumn));
      if (input.mapping.invertSign) amount = -amount;

      let direction: 'income' | 'expense';
      if (input.mapping.directionColumn !== undefined) {
        const raw = cell(row, input.mapping.directionColumn).trim();
        const expenseLabel = input.mapping.directionExpense?.trim() || '支出';
        const incomeLabel = input.mapping.directionIncome?.trim() || '收入';
        if (raw === expenseLabel) direction = 'expense';
        else if (raw === incomeLabel) direction = 'income';
        else throw new Error(`收支方向无法识别：${raw || '空'}`);
        amount = Math.abs(amount);
      } else {
        if (amount === 0) throw new Error('金额为 0');
        direction = amount < 0 ? 'expense' : 'income';
        amount = Math.abs(amount);
      }
      if (amount === 0) throw new Error('金额为 0');

      let categoryId =
        direction === 'expense' ? expenseDefault.id : incomeDefault.id;
      const categoryName =
        input.mapping.categoryColumn !== undefined
          ? cell(row, input.mapping.categoryColumn).trim()
          : '';
      if (categoryName) {
        const matched = categories.find(
          (category) =>
            category.kind === direction && category.name === categoryName,
        );
        if (matched) categoryId = matched.id;
      }

      const payee = cell(row, input.mapping.payeeColumn).trim().slice(0, 60);
      const note = cell(row, input.mapping.noteColumn).trim().slice(0, 200);
      const dedupeHash = transactionDedupeHash({
        accountId: input.accountId,
        date,
        direction,
        amountMinor: amount,
        payee,
        note,
      });
      if (!input.allowDuplicates) {
        if (input.existingHashes?.has(dedupeHash) || seen.has(dedupeHash)) {
          skipped += 1;
          continue;
        }
      }
      seen.add(dedupeHash);
      result.push({
        date,
        payee,
        note,
        direction,
        amountMinor: amount,
        categoryId,
        accountId: input.accountId,
        dedupeHash,
      });
    } catch (error) {
      errorCount += 1;
      if (errors.length < 100) {
        errors.push(`第 ${line} 行：${errorText(error)}`);
      }
    }
  }

  return { rows: result, skipped, errors, errorCount };
}
