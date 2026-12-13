import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Context } from 'cordis';
import type { KernelPluginConfig } from '@workbench/kernel';
import { financeStorePlugin } from '../../apps/desktop-host/src/finance-plugin';
import { notesStorePlugin } from '../../apps/desktop-host/src/notes-plugin';
import { listOperationSnapshots } from '../../apps/desktop-host/src/op-snapshot';

const temps: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-snap-'));
  temps.push(dir);
  return dir;
}

type Handler = (params?: unknown) => unknown;

function makeConfig(
  profile: string,
  dataDir: string,
): { config: KernelPluginConfig; handlers: Map<string, Handler> } {
  const handlers = new Map<string, Handler>();
  const config = {
    register: (method: string, handler: Handler): (() => void) => {
      handlers.set(method, handler);
      return () => {};
    },
    provideService: (): (() => void) => () => {},
    getService: (): unknown => undefined,
    dataDir,
    profileDir: profile,
  } as unknown as KernelPluginConfig;
  return { config, handlers };
}

async function blockOperationsDir(profile: string): Promise<void> {
  await fs.mkdir(path.join(profile, 'data'), { recursive: true });
  // 让 data/backup 成为普通文件，operations 子目录无法创建，模拟快照失败
  await fs.writeFile(path.join(profile, 'data', 'backup'), 'x');
}

afterEach(async () => {
  await Promise.all(
    temps.splice(0).map((dir) =>
      fs.rm(dir, { recursive: true, force: true }).catch(() => {}),
    ),
  );
});

describe('operation snapshot blocking', () => {
  it('snapshots before deleting a note and then removes it', async () => {
    const profile = await tempDir();
    const { config, handlers } = makeConfig(
      profile,
      path.join(profile, 'data', 'notes-store'),
    );
    await notesStorePlugin({} as Context, config);

    const created = (await handlers.get('notes.create')!({
      title: 'a',
      body: 'b',
    })) as { id: string };
    await handlers.get('notes.delete')!({ id: created.id });

    const list = (await handlers.get('notes.list')!()) as {
      notes: Array<{ id: string }>;
    };
    expect(list.notes.some((note) => note.id === created.id)).toBe(false);

    const snapshots = await listOperationSnapshots(profile);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0].trigger).toBe('notes.delete');
    expect(snapshots[0].modules).toEqual(['notes']);
  });

  it('blocks note deletion when the snapshot cannot be written', async () => {
    const profile = await tempDir();
    const { config, handlers } = makeConfig(
      profile,
      path.join(profile, 'data', 'notes-store'),
    );
    await notesStorePlugin({} as Context, config);

    const created = (await handlers.get('notes.create')!({
      title: 'a',
      body: 'b',
    })) as { id: string };
    await blockOperationsDir(profile);

    await expect(
      handlers.get('notes.delete')!({ id: created.id }),
    ).rejects.toBeTruthy();

    const list = (await handlers.get('notes.list')!()) as {
      notes: Array<{ id: string }>;
    };
    expect(list.notes.some((note) => note.id === created.id)).toBe(true);
    expect(await listOperationSnapshots(profile)).toHaveLength(0);
  });

  it('snapshots when overwriting or deleting a template, but not when creating', async () => {
    const profile = await tempDir();
    const { config, handlers } = makeConfig(
      profile,
      path.join(profile, 'data', 'notes-store'),
    );
    await notesStorePlugin({} as Context, config);

    const saved = (await handlers.get('notes.templates')!({
      action: 'save',
      name: 't',
      body: 'x',
    })) as { template: { id: string } };
    // 新建模板不覆盖任何内容，不产生快照
    expect(await listOperationSnapshots(profile)).toHaveLength(0);

    await handlers.get('notes.templates')!({
      action: 'save',
      id: saved.template.id,
      name: 't2',
      body: 'y',
    });
    expect((await listOperationSnapshots(profile))[0].trigger).toBe(
      'notes.templates.save',
    );

    await handlers.get('notes.templates')!({
      action: 'delete',
      id: saved.template.id,
    });
    const snapshots = await listOperationSnapshots(profile);
    expect(snapshots[0].trigger).toBe('notes.templates.delete');
  });

  it('snapshots before undo import and blocks when snapshot fails', async () => {
    const okProfile = await tempDir();
    const ok = makeConfig(
      okProfile,
      path.join(okProfile, 'data', 'finance-store'),
    );
    await financeStorePlugin({} as Context, ok.config);
    await ok.handlers.get('finance.undoImport')!({ batchId: 'missing' });
    const snapshots = await listOperationSnapshots(okProfile);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0].trigger).toBe('finance.undoImport');
    expect(snapshots[0].modules).toEqual(['finance']);

    const failProfile = await tempDir();
    const fail = makeConfig(
      failProfile,
      path.join(failProfile, 'data', 'finance-store'),
    );
    await financeStorePlugin({} as Context, fail.config);
    await blockOperationsDir(failProfile);
    await expect(
      fail.handlers.get('finance.undoImport')!({ batchId: 'missing' }),
    ).rejects.toBeTruthy();
  });

  it('snapshots finance import only for real rows and blocks when snapshot fails', async () => {
    const profile = await tempDir();
    const { config, handlers } = makeConfig(
      profile,
      path.join(profile, 'data', 'finance-store'),
    );
    await financeStorePlugin({} as Context, config);
    const account = (await handlers.get('finance.saveAccount')!({
      name: '现金',
      type: 'cash',
    })) as { id: string };
    const expense = (await handlers.get('finance.saveCategory')!({
      name: '餐饮',
      kind: 'expense',
    })) as { id: string };
    const income = (await handlers.get('finance.saveCategory')!({
      name: '工资',
      kind: 'income',
    })) as { id: string };
    const params = {
      text: '日期,金额,说明\n2026-12-13,12.50,午餐\n',
      mapping: {
        dateColumn: 0,
        amountColumn: 1,
        payeeColumn: 2,
        dateFormat: 'YYYY-MM-DD',
      },
      accountId: account.id,
      defaultExpenseCategoryId: expense.id,
      defaultIncomeCategoryId: income.id,
    };

    // dryRun 不产生快照
    await handlers.get('finance.importCsv')!({ ...params, dryRun: true });
    expect(await listOperationSnapshots(profile)).toHaveLength(0);

    // 没有可导入行也不产生快照
    const empty = (await handlers.get('finance.importCsv')!({
      ...params,
      text: '日期,金额,说明\nnot-a-date,abc,坏行\n',
    })) as { imported: number };
    expect(empty.imported).toBe(0);
    expect(await listOperationSnapshots(profile)).toHaveLength(0);

    // 真实导入：先快照
    const imported = (await handlers.get('finance.importCsv')!(
      params,
    )) as { imported: number; batchId: string | null };
    expect(imported.imported).toBeGreaterThan(0);
    const snapshots = await listOperationSnapshots(profile);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0].trigger).toBe('finance.importCsv');

    // 快照失败时导入被阻断，且没有写入任何流水
    const failProfile = await tempDir();
    const fail = makeConfig(
      failProfile,
      path.join(failProfile, 'data', 'finance-store'),
    );
    await financeStorePlugin({} as Context, fail.config);
    const failAccount = (await fail.handlers.get('finance.saveAccount')!({
      name: '现金',
      type: 'cash',
    })) as { id: string };
    const failExpense = (await fail.handlers.get('finance.saveCategory')!({
      name: '餐饮',
      kind: 'expense',
    })) as { id: string };
    const failIncome = (await fail.handlers.get('finance.saveCategory')!({
      name: '工资',
      kind: 'income',
    })) as { id: string };
    await blockOperationsDir(failProfile);
    await expect(
      fail.handlers.get('finance.importCsv')!({
        ...params,
        accountId: failAccount.id,
        defaultExpenseCategoryId: failExpense.id,
        defaultIncomeCategoryId: failIncome.id,
      }),
    ).rejects.toBeTruthy();
    const month = (await fail.handlers.get('finance.month')!({
      month: '2026-12',
    })) as { transactions: unknown[] };
    expect(month.transactions).toHaveLength(0);
  });
});
