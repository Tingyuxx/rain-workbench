import { useCallback, useEffect, useRef, useState } from 'react';
import { AccountDialog } from './AccountDialog';
import { AccountsView } from './AccountsView';
import { AdjustDialog } from './AdjustDialog';
import { CategoryManager } from './CategoryManager';
import { ImportDialog } from './ImportDialog';
import { LedgerView } from './LedgerView';
import { OverviewView } from './OverviewView';
import { ReportsView } from './ReportsView';
import { TransactionDialog } from './TransactionDialog';
import { invoke } from './rpc';
import {
  currentMonthKey,
  errorMessage,
  shiftMonth,
} from './money';
import type {
  AccountView,
  EntryPreset,
  FinanceState,
  MonthReport,
  TransactionView,
} from './types';

type Tab = 'overview' | 'ledger' | 'accounts' | 'reports';

const TABS: Array<[Tab, string]> = [
  ['overview', '概览'],
  ['ledger', '流水'],
  ['accounts', '资产'],
  ['reports', '报表'],
];

export default function App() {
  const [state, setState] = useState<FinanceState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('overview');
  const [month, setMonth] = useState(currentMonthKey());
  const [report, setReport] = useState<MonthReport | null>(null);
  const [monthLoading, setMonthLoading] = useState(false);
  const [txDialog, setTxDialog] = useState<{
    transaction?: TransactionView;
    date?: string;
    preset?: EntryPreset;
  } | null>(null);
  const [accountDialog, setAccountDialog] = useState<{
    account?: AccountView;
  } | null>(null);
  const [adjustAccount, setAdjustAccount] = useState<AccountView | null>(null);
  const [categoryManager, setCategoryManager] = useState(false);
  const [importDialog, setImportDialog] = useState(false);

  const stateSeq = useRef(0);
  const monthSeq = useRef(0);

  const loadState = useCallback(async () => {
    const seq = stateSeq.current + 1;
    stateSeq.current = seq;
    try {
      const next = await invoke<FinanceState>('finance.state');
      if (seq !== stateSeq.current) return;
      setState(next);
      setError('');
    } catch (loadError) {
      if (seq !== stateSeq.current) return;
      setError(errorMessage(loadError));
    } finally {
      if (seq === stateSeq.current) setLoading(false);
    }
  }, []);

  const loadMonth = useCallback(async (key: string) => {
    const seq = monthSeq.current + 1;
    monthSeq.current = seq;
    setMonthLoading(true);
    try {
      const next = await invoke<MonthReport>('finance.month', { month: key });
      if (seq !== monthSeq.current) return;
      setReport(next);
      setError('');
    } catch (loadError) {
      if (seq !== monthSeq.current) return;
      setError(errorMessage(loadError));
    } finally {
      if (seq === monthSeq.current) setMonthLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  useEffect(() => {
    if (tab === 'ledger' || tab === 'reports') void loadMonth(month);
  }, [tab, month, loadMonth]);

  const refreshAll = useCallback(async () => {
    await loadState();
    if (tab === 'ledger' || tab === 'reports') await loadMonth(month);
  }, [loadState, loadMonth, tab, month]);

  async function deleteTransaction(id: string): Promise<void> {
    try {
      await invoke('finance.deleteTransaction', { id });
      await refreshAll();
    } catch (deleteError) {
      setError(errorMessage(deleteError));
    }
  }

  async function archiveAccount(account: AccountView): Promise<void> {
    try {
      await invoke('finance.archiveAccount', {
        id: account.id,
        archived: !account.archived,
      });
      await refreshAll();
    } catch (archiveError) {
      setError(errorMessage(archiveError));
    }
  }

  async function deletePreset(id: string): Promise<void> {
    try {
      await invoke('finance.deletePreset', { id });
      await refreshAll();
    } catch (deleteError) {
      setError(errorMessage(deleteError));
    }
  }

  function editTransaction(transaction: TransactionView): void {
    if (transaction.kind === 'adjust') return;
    if (transaction.postings.length > 2) {
      setError('拆分交易暂不支持编辑，请删除后重新记录');
      return;
    }
    setTxDialog({ transaction });
  }

  return (
    <div className="finance-app" data-testid="finance-app">
      <header className="finance-header">
        <div className="finance-heading">
          <strong>财务</strong>
          <small>
            {state
              ? `净资产 ${(state.netWorthMinor / 100).toLocaleString('zh-CN', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}`
              : '正在加载…'}
          </small>
        </div>
        <nav className="finance-tabs" role="tablist">
          {TABS.map(([value, label]) => (
            <button
              key={value}
              role="tab"
              aria-selected={tab === value}
              className={tab === value ? 'active' : ''}
              data-testid={`finance-tab-${value}`}
              onClick={() => setTab(value)}
            >
              {label}
            </button>
          ))}
        </nav>
      </header>

      {error && (
        <p className="fin-error">
          {error}
          <button
            className="fin-error-retry"
            data-testid="finance-error-retry"
            onClick={() => {
              void loadState();
              if (tab === 'ledger' || tab === 'reports') {
                void loadMonth(month);
              }
            }}
          >
            重试
          </button>
        </p>
      )}

      <div className="finance-body">
        {!state && loading ? (
          <p className="fin-empty">正在加载…</p>
        ) : tab === 'overview' && state ? (
          <OverviewView
            state={state}
            loading={loading}
            onAdd={() => setTxDialog({})}
            onEdit={editTransaction}
            onDelete={(id) => void deleteTransaction(id)}
            onOpenLedger={() => setTab('ledger')}
          />
        ) : tab === 'ledger' ? (
          <LedgerView
            report={report}
            categories={state?.categories ?? []}
            accounts={state?.accounts ?? []}
            month={month}
            loading={monthLoading}
            onShiftMonth={(delta) => {
              const next = shiftMonth(month, delta);
              if (next <= currentMonthKey()) setMonth(next);
            }}
            onAdd={() => setTxDialog({})}
            onEdit={editTransaction}
            onDelete={(id) => void deleteTransaction(id)}
            onImport={() => setImportDialog(true)}
            onManageCategories={() => setCategoryManager(true)}
            presets={
              state?.presets
                ? [...state.presets.templates, ...state.presets.recent]
                : []
            }
            onUsePreset={(preset) => setTxDialog({ preset })}
          />
        ) : tab === 'accounts' && state ? (
          <AccountsView
            accounts={state.accounts}
            netWorthMinor={state.netWorthMinor}
            onAdd={() => setAccountDialog({})}
            onEdit={(account) => setAccountDialog({ account })}
            onArchive={(account) => void archiveAccount(account)}
            onAdjust={(account) => setAdjustAccount(account)}
          />
        ) : tab === 'reports' ? (
          <ReportsView
            report={report}
            categories={state?.categories ?? []}
            month={month}
            loading={monthLoading}
            onShiftMonth={(delta) => {
              const next = shiftMonth(month, delta);
              if (next <= currentMonthKey()) setMonth(next);
            }}
            onEdit={editTransaction}
            onDelete={(id) => void deleteTransaction(id)}
            onAdd={(date) => setTxDialog({ date })}
          />
        ) : null}
      </div>

      {txDialog && state && (
        <TransactionDialog
          transaction={txDialog.transaction}
          date={txDialog.date}
          preset={txDialog.preset}
          presets={[...state.presets.templates, ...state.presets.recent]}
          categories={state.categories}
          accounts={state.accounts}
          onClose={() => setTxDialog(null)}
          onSaved={refreshAll}
          onDeleteTemplate={(id) => void deletePreset(id)}
        />
      )}

      {accountDialog && (
        <AccountDialog
          account={accountDialog.account}
          onClose={() => setAccountDialog(null)}
          onSaved={refreshAll}
        />
      )}

      {adjustAccount && (
        <AdjustDialog
          account={adjustAccount}
          onClose={() => setAdjustAccount(null)}
          onSaved={refreshAll}
        />
      )}

      {categoryManager && state && (
        <CategoryManager
          categories={state.categories}
          onClose={() => setCategoryManager(false)}
          onChanged={refreshAll}
        />
      )}

      {importDialog && state && (
        <ImportDialog
          accounts={state.accounts}
          categories={state.categories}
          onClose={() => setImportDialog(false)}
          onSaved={refreshAll}
        />
      )}
    </div>
  );
}
