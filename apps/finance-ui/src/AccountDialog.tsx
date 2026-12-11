import { useState } from 'react';
import { useModalProps } from '../../shared-ui/src/use-modal';
import { invoke } from './rpc';
import {
  ACCOUNT_TYPE_LABELS,
  errorMessage,
  formatInput,
  isLiability,
} from './money';
import type { AccountType, AccountView } from './types';

const TYPES: AccountType[] = ['cash', 'bank', 'credit', 'loan', 'investment'];

interface AccountDialogProps {
  account?: AccountView;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export function AccountDialog({
  account,
  onClose,
  onSaved,
}: AccountDialogProps) {
  const modalProps = useModalProps(onClose);
  const [name, setName] = useState(account?.name ?? '');
  const [type, setType] = useState<AccountType>(account?.type ?? 'cash');
  const [opening, setOpening] = useState(() => {
    if (!account) return '0.00';
    return isLiability(account.type)
      ? formatInput(Math.abs(account.openingBalanceMinor))
      : formatInput(account.openingBalanceMinor);
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const liability = isLiability(type);

  async function save(): Promise<void> {
    setBusy(true);
    setError('');
    try {
      const raw = opening.trim() || '0';
      const value = liability
        ? `-${raw.replace(/^-/, '')}`
        : raw;
      await invoke('finance.saveAccount', {
        ...(account ? { id: account.id } : {}),
        name: name.trim(),
        type,
        openingBalance: value,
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
      data-testid="finance-account-dialog"
      {...modalProps}
    >
      <div className="fin-dialog-box">
        <header className="fin-dialog-head">
          <strong>{account ? '编辑账户' : '新增账户'}</strong>
          <button onClick={onClose} aria-label="关闭">×</button>
        </header>
        {error && <p className="fin-error">{error}</p>}

        <label className="fin-field">
          <span>名称</span>
          <input
            data-testid="finance-account-name"
            value={name}
            maxLength={40}
            autoFocus
            placeholder="如：工资卡、现金、基金"
            onChange={(event) => setName(event.target.value)}
          />
        </label>

        <label className="fin-field">
          <span>类型</span>
          <select
            data-testid="finance-account-type"
            value={type}
            onChange={(event) => setType(event.target.value as AccountType)}
          >
            {TYPES.map((item) => (
              <option key={item} value={item}>
                {ACCOUNT_TYPE_LABELS[item]}
              </option>
            ))}
          </select>
        </label>

        <label className="fin-field">
          <span>{liability ? '期初欠款' : '期初余额'}</span>
          <input
            data-testid="finance-account-opening"
            inputMode="decimal"
            value={opening}
            onChange={(event) => setOpening(event.target.value)}
            placeholder="0.00"
          />
        </label>
        {liability && (
          <small className="fin-hint">
            信用卡/贷款按期初欠款正数填写，保存后自动计入负债。
          </small>
        )}

        <footer className="fin-dialog-actions">
          <button onClick={onClose}>取消</button>
          <button
            className="fin-primary"
            data-testid="finance-account-save"
            onClick={() => void save()}
            disabled={busy || !name.trim()}
          >
            {busy ? '保存中…' : '保存'}
          </button>
        </footer>
      </div>
    </div>
  );
}
