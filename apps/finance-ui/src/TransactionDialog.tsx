import { useState } from 'react';
import { useModalProps } from '../../shared-ui/src/use-modal';
import { categoryIcon } from './icons';
import { errorMessage, formatInput, todayKey } from './money';
import { invoke } from './rpc';
import type {
  AccountView,
  Category,
  TransactionView,
} from './types';

type EntryType = 'expense' | 'income' | 'transfer';

interface TransactionDialogProps {
  transaction?: TransactionView;
  date?: string;
  categories: Category[];
  accounts: AccountView[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export function TransactionDialog({
  transaction,
  date,
  categories,
  accounts,
  onClose,
  onSaved,
}: TransactionDialogProps) {
  const modalProps = useModalProps(onClose);
  const activeAccounts = accounts.filter((account) => !account.archived);
  const activeCategories = categories.filter(
    (category) =>
      !category.archived &&
      (category.kind === 'income' || category.kind === 'expense'),
  );
  const initialType: EntryType =
    transaction?.kind === 'income'
      ? 'income'
      : transaction?.kind === 'transfer'
        ? 'transfer'
        : 'expense';
  const [type, setType] = useState<EntryType>(initialType);
  const [amount, setAmount] = useState(
    transaction ? formatInput(transaction.amountMinor) : '',
  );
  const primaryPosting = transaction?.postings.find(
    (posting) =>
      posting.accountId &&
      (transaction.kind === 'income'
        ? posting.amountMinor > 0
        : posting.amountMinor < 0),
  );
  const toPosting = transaction?.postings.find(
    (posting) => posting.accountId && posting.amountMinor > 0,
  );
  const categoryPosting = transaction?.postings.find(
    (posting) => posting.categoryId,
  );
  const [accountId, setAccountId] = useState(
    primaryPosting?.accountId ?? activeAccounts[0]?.id ?? '',
  );
  const [toAccountId, setToAccountId] = useState(
    toPosting?.accountId ?? activeAccounts[1]?.id ?? '',
  );
  const [categoryId, setCategoryId] = useState(() => {
    if (categoryPosting?.categoryId) return categoryPosting.categoryId;
    const kind = initialType === 'income' ? 'income' : 'expense';
    return (
      activeCategories.find((category) => category.kind === kind)?.id ?? ''
    );
  });
  const [entryDate, setEntryDate] = useState(transaction?.date ?? date ?? todayKey());
  const [payee, setPayee] = useState(transaction?.payee ?? '');
  const [note, setNote] = useState(transaction?.note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const visibleCategories = activeCategories.filter(
    (category) =>
      category.kind === (type === 'income' ? 'income' : 'expense'),
  );

  function switchType(next: EntryType): void {
    setType(next);
    if (next !== 'transfer') {
      const first = activeCategories.find(
        (category) =>
          category.kind === (next === 'income' ? 'income' : 'expense'),
      );
      setCategoryId(first?.id ?? '');
    }
  }

  async function save(): Promise<void> {
    setBusy(true);
    setError('');
    try {
      const numeric = Number(amount);
      if (!Number.isFinite(numeric) || numeric <= 0) {
        throw new Error('请输入有效金额');
      }
      if (!accountId) throw new Error('请选择账户');
      const text = numeric.toFixed(2);
      let postings;
      if (type === 'transfer') {
        if (!toAccountId || toAccountId === accountId) {
          throw new Error('请选择不同的转入账户');
        }
        postings = [
          { accountId, amount: `-${text}` },
          { accountId: toAccountId, amount: text },
        ];
      } else {
        if (!categoryId) throw new Error('请选择分类');
        postings =
          type === 'expense'
            ? [
                { accountId, amount: `-${text}` },
                { categoryId, amount: text },
              ]
            : [
                { accountId, amount: text },
                { categoryId, amount: `-${text}` },
              ];
      }
      await invoke('finance.saveTransaction', {
        ...(transaction ? { id: transaction.id } : {}),
        date: entryDate,
        payee: payee.trim(),
        note: note.trim(),
        postings,
      });
      await onSaved();
      onClose();
    } catch (saveError) {
      setError(errorMessage(saveError));
      setBusy(false);
    }
  }

  return (
    <div
      className="fin-dialog"
      data-testid="finance-tx-dialog"
      {...modalProps}
    >
      <div className="fin-dialog-box wide">
        <header className="fin-dialog-head">
          <strong>{transaction ? '编辑流水' : '记一笔'}</strong>
          <button onClick={onClose} aria-label="关闭">×</button>
        </header>
        {error && <p className="fin-error">{error}</p>}

        <div className="entry-types">
          {(
            [
              ['expense', '支出'],
              ['income', '收入'],
              ['transfer', '转账'],
            ] as Array<[EntryType, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              className={type === value ? 'active' : ''}
              data-testid={`finance-tx-type-${value}`}
              onClick={() => switchType(value)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="entry-amount">
          <span>¥</span>
          <input
            data-testid="finance-tx-amount"
            inputMode="decimal"
            autoFocus
            placeholder="0.00"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </div>
        <div className="amount-chips">
          {['10.00', '20.00', '50.00', '100.00'].map((value) => (
            <button key={value} onClick={() => setAmount(value)}>
              ¥{Number(value)}
            </button>
          ))}
        </div>

        {type !== 'transfer' && (
          <div className="category-grid">
            {visibleCategories.map((category) => {
              const Icon = categoryIcon(category.icon);
              return (
                <button
                  key={category.id}
                  className={categoryId === category.id ? 'active' : ''}
                  data-testid={`finance-tx-category-${category.id}`}
                  onClick={() => setCategoryId(category.id)}
                >
                  <Icon size={16} />
                  <span>{category.name}</span>
                </button>
              );
            })}
            {visibleCategories.length === 0 && (
              <p className="fin-empty">没有可用分类，请先到分类管理添加。</p>
            )}
          </div>
        )}

        <div className="entry-fields">
          <label className="fin-field">
            <span>{type === 'transfer' ? '转出账户' : '账户'}</span>
            <select
              data-testid="finance-tx-account"
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
            >
              {activeAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </select>
          </label>

          {type === 'transfer' && (
            <label className="fin-field">
              <span>转入账户</span>
              <select
                data-testid="finance-tx-to-account"
                value={toAccountId}
                onChange={(event) => setToAccountId(event.target.value)}
              >
                {activeAccounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="fin-field">
            <span>日期</span>
            <input
              data-testid="finance-tx-date"
              type="date"
              max={todayKey()}
              value={entryDate}
              onChange={(event) => setEntryDate(event.target.value)}
            />
          </label>

          <label className="fin-field">
            <span>对方</span>
            <input
              data-testid="finance-tx-payee"
              value={payee}
              maxLength={60}
              placeholder="如：便利店"
              onChange={(event) => setPayee(event.target.value)}
            />
          </label>

          <label className="fin-field">
            <span>备注</span>
            <input
              data-testid="finance-tx-note"
              value={note}
              maxLength={200}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
        </div>

        <footer className="fin-dialog-actions">
          <button onClick={onClose}>取消</button>
          <button
            className="fin-primary"
            data-testid="finance-tx-save"
            onClick={() => void save()}
            disabled={busy || activeAccounts.length === 0}
          >
            {busy ? '保存中…' : '保存'}
          </button>
        </footer>
        {activeAccounts.length === 0 && (
          <p className="fin-hint">还没有账户，请先在「资产」页新增账户。</p>
        )}
      </div>
    </div>
  );
}
