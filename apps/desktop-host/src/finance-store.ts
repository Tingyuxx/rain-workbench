import path from 'node:path';
import { openDatabase, type SqliteDatabase } from '@workbench/storage';
import {
  archiveAccount,
  archiveCategory,
  getAccount,
  getAccountBalance,
  getAccountView,
  getCategory,
  listAccounts,
  listCategories,
  netWorthAt,
  netWorthSeries,
  saveAccount,
  saveCategory,
} from './finance-accounts';
import {
  createImportBatch,
  findExistingHashes,
  finishImportBatch,
  importBatch as importBatchRows,
  insertImportedRows,
  undoImport,
} from './finance-import';
import {
  adjustBalance,
  deleteTransaction,
  getTransactionView,
  listMonthTransactions,
  listRecentTransactions,
  saveTransaction,
} from './finance-ledger';
import { listYearTransactions } from './finance-year';
import { listSuggestions } from './finance-tags';
import { searchTransactions as searchTransactionsInDb } from './finance-search';
import {
  deleteTemplate,
  listPresets,
  listTemplates,
  saveTemplate,
} from './finance-templates';
import { localTodayKey } from './finance-format';
import { financeMigrations } from './finance-schema';

export class FinanceStore {
  private db: SqliteDatabase | null = null;

  constructor(private readonly dataDir: string) {}

  init(): void {
    if (this.db) return;
    this.db = openDatabase(
      path.join(this.dataDir, 'finance.db'),
      financeMigrations,
    );
    this.db.exec('PRAGMA journal_mode = WAL');
    this.db.exec('PRAGMA foreign_keys = ON');
  }

  close(): void {
    this.db?.close();
    this.db = null;
  }

  private database(): SqliteDatabase {
    if (!this.db) throw new Error('finance store 尚未初始化');
    return this.db;
  }

  listAccounts() {
    return listAccounts(this.database());
  }

  getAccount(id: string) {
    return getAccount(this.database(), id);
  }

  getAccountView(id: string) {
    return getAccountView(this.database(), id);
  }

  saveAccount(input: Parameters<typeof saveAccount>[1]) {
    return saveAccount(this.database(), input);
  }

  archiveAccount(id: string, archived: boolean) {
    return archiveAccount(this.database(), id, archived);
  }

  getAccountBalance(id: string) {
    return getAccountBalance(this.database(), id);
  }

  listCategories(includeHidden = false) {
    return listCategories(this.database(), includeHidden);
  }

  getCategory(id: string) {
    return getCategory(this.database(), id);
  }

  saveCategory(input: Parameters<typeof saveCategory>[1]) {
    return saveCategory(this.database(), input);
  }

  archiveCategory(id: string, archived: boolean) {
    return archiveCategory(this.database(), id, archived);
  }

  listMonthTransactions(month: string) {
    return listMonthTransactions(this.database(), month);
  }

  listRecentTransactions(limit?: number) {
    return listRecentTransactions(this.database(), limit);
  }

  listYearTransactions(year: string) {
    return listYearTransactions(this.database(), year);
  }

  searchTransactions(filters: Parameters<typeof searchTransactionsInDb>[1]) {
    return searchTransactionsInDb(this.database(), filters);
  }

  listSuggestions() {
    return listSuggestions(this.database());
  }

  listTemplates() {
    return listTemplates(this.database());
  }

  saveTemplate(input: Parameters<typeof saveTemplate>[1]) {
    return saveTemplate(this.database(), input);
  }

  deleteTemplate(id: string) {
    return deleteTemplate(this.database(), id);
  }

  listPresets() {
    return listPresets(this.database());
  }

  getTransaction(id: string) {
    return getTransactionView(this.database(), id);
  }

  saveTransaction(input: Parameters<typeof saveTransaction>[1]) {
    return saveTransaction(this.database(), input);
  }

  deleteTransaction(id: string) {
    return deleteTransaction(this.database(), id);
  }

  adjustBalance(input: Parameters<typeof adjustBalance>[1]) {
    return adjustBalance(this.database(), input);
  }

  netWorthNow() {
    return netWorthAt(this.database(), localTodayKey());
  }

  netWorthAt(dateKey: string) {
    return netWorthAt(this.database(), dateKey);
  }

  netWorthSeries(dateKeys: string[]) {
    return netWorthSeries(this.database(), dateKeys);
  }

  createImportBatch(source?: string) {
    return createImportBatch(this.database(), source);
  }

  finishImportBatch(id: string, imported: number, skipped: number) {
    finishImportBatch(this.database(), id, imported, skipped);
  }

  findExistingHashes(hashes: string[]) {
    return findExistingHashes(this.database(), hashes);
  }

  insertImportedRows(
    batchId: string,
    rows: Parameters<typeof insertImportedRows>[2],
  ) {
    return insertImportedRows(this.database(), batchId, rows);
  }

  importBatch(
    rows: Parameters<typeof insertImportedRows>[2],
    skipped: number,
  ) {
    return importBatchRows(this.database(), rows, skipped);
  }

  undoImport(batchId: string) {
    return undoImport(this.database(), batchId);
  }
}
