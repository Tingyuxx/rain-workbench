import { useEffect, useState } from 'react';
import { useModalProps } from '../../shared-ui/src/use-modal';
import { CategoryPicker } from './CategoryPicker';
import { NoteField } from './NoteField';
import { PresetChips } from './PresetChips';
import { TagsInput } from './TagsInput';
import { errorMessage, formatInput, todayKey } from './money';
import { selectPreset } from './preset-selection';
import { invoke } from './rpc';
import type {
  AccountView,
  Category,
  EntryPreset,
  FinanceSuggestions,
  TransactionView,
} from './types';

type EntryType = 'expense' | 'income' | 'transfer';

interface TransactionDialogProps {
  transaction?: TransactionView;
  date?: string;
  preset?: EntryPreset;
  presets?: EntryPreset[];
  categories: Category[];
  accounts: AccountView[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  onDeleteTemplate?: (id: string) => void;
}

export function TransactionDialog({
  transaction,
  date,
  preset,
  presets,
  categories,
  accounts,
  onClose,
  onSaved,
  onDeleteTemplate,
}: TransactionDialogProps) {
  const modalProps = useModalProps(onClose);
  const categoryById = new Map(
    categories.map((category) => [category.id, category]),
  );
  const activeAccounts = accounts.filter((account) => !account.archived);
  // 只保留可用分类：自身未归档，且父分类（若有）也未归档
  const activeCategories = categories.filter((category) => {
    if (category.archived) return false;
    if (category.kind !== 'income' && category.kind !== 'expense') return false;
    if (category.parentId) {
      const parent = categoryById.get(category.parentId);
      if (!parent || parent.archived) return false;
    }
    return true;
  });

  const presetSelection = preset
    ? selectPreset(preset, activeAccounts, activeCategories)
    : null;

  const initialType: EntryType =
    preset?.kind ??
    (transaction?.kind === 'income'
      ? 'income'
      : transaction?.kind === 'transfer'
        ? 'transfer'
        : 'expense');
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
    presetSelection?.accountId ??
      primaryPosting?.accountId ??
      activeAccounts[0]?.id ??
      '',
  );
  const [toAccountId, setToAccountId] = useState(
    presetSelection?.toAccountId ||
      toPosting?.accountId ||
      activeAccounts[1]?.id ||
      '',
  );
  const [categoryId, setCategoryId] = useState(() => {
    if (presetSelection?.categoryId && preset?.kind !== 'transfer') {
      return presetSelection.categoryId;
    }
    if (categoryPosting?.categoryId) return categoryPosting.categoryId;
    const kind = initialType === 'income' ? 'income' : 'expense';
    return (
      activeCategories.find((category) => category.kind === kind)?.id ?? ''
    );
  });
  const [entryDate, setEntryDate] = useState(
    transaction?.date ?? date ?? todayKey(),
  );
  const [payee, setPayee] = useState(preset?.payee ?? transaction?.payee ?? '');
  const [note, setNote] = useState(preset?.note ?? transaction?.note ?? '');
  const [tags, setTags] = useState<string[]>(
    preset?.tags ?? transaction?.tags ?? [],
  );
  const [suggestions, setSuggestions] = useState<FinanceSuggestions>({
    tags: [],
    notes: [],
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(presetSelection?.error ?? '');

  useEffect(() => {
    void invoke<FinanceSuggestions>('finance.suggestions')
      .then((result) => setSuggestions(result ?? { tags: [], notes: [] }))
      .catch(() => {});
  }, []);

  const visibleCategories = activeCategories.filter(
    (category) => category.kind === (type === 'income' ? 'income' : 'expense'),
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

  function applyPreset(next: EntryPreset): void {
    const selection = selectPreset(next, activeAccounts, activeCategories);
    setType(next.kind);
    setPayee(next.payee);
    setNote(next.note);
    setTags(next.tags);
    // 金额与日期保持不变
    setAccountId(selection.accountId);
    if (next.kind === 'transfer') setToAccountId(selection.toAccountId);
    else setCategoryId(selection.categoryId);
    setError(selection.error);
  }

  async function saveAsTemplate(name: string): Promise<void> {
    setError('');
    try {
      await invoke('finance.savePreset', {
        name,
        kind: type,
        accountId: accountId || undefined,
        toAccountId: type === 'transfer' ? toAccountId || undefined : undefined,
        categoryId: type === 'transfer' ? undefined : categoryId || undefined,
        payee: payee.trim(),
        note: note.trim(),
        tags,
      });
      await onSaved();
    } catch (saveError) {
      setError(errorMessage(saveError));
      throw saveError;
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
        tags,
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

        <PresetChips
          presets={presets ?? []}
          onApply={applyPreset}
          onSaveTemplate={saveAsTemplate}
          onDeleteTemplate={onDeleteTemplate}
        />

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
          <CategoryPicker
            categories={visibleCategories}
            value={categoryId}
            onChange={(id) => {
              setError('');
              setCategoryId(id);
            }}
          />
        )}

        {type !== 'transfer' && (
          <NoteField
            value={note}
            onChange={setNote}
            suggestions={suggestions.notes}
          />
        )}

        <div className="entry-fields">
          <label className="fin-field">
            <span>{type === 'transfer' ? '转出账户' : '账户'}</span>
            <select
              data-testid="finance-tx-account"
              value={accountId}
              onChange={(event) => {
                setError('');
                setAccountId(event.target.value);
              }}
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
                onChange={(event) => {
                  setError('');
                  setToAccountId(event.target.value);
                }}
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
        </div>

        {type !== 'transfer' && (
          <TagsInput
            tags={tags}
            onChange={setTags}
            suggestions={suggestions.tags}
          />
        )}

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
