import { useState } from 'react';
import { useModalProps } from '../../shared-ui/src/use-modal';
import { invoke } from './rpc';
import {
  errorMessage,
  formatCents,
  formatInput,
  isLiability,
  todayKey,
} from './money';
import type { AccountView } from './types';

interface AdjustDialogProps {
  account: AccountView;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export function AdjustDialog({
  account,
  onClose,
  onSaved,
}: AdjustDialogProps) {
  const modalProps = useModalProps(onClose);
  const liability = isLiability(account.type);
  const [target, setTarget] = useState(
    formatInput(Math.abs(account.balanceMinor)),
  );
  const [date, setDate] = useState(todayKey());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(): Promise<void> {
    setBusy(true);
    setError('');
    try {
      const raw = target.trim() || '0';
      const value = liability ? `-${raw.replace(/^-/, '')}` : raw;
      await invoke('finance.adjustBalance', {
        accountId: account.id,
        targetBalance: value,
        date,
        note: note.trim(),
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
      data-testid="finance-adjust-dialog"
      {...modalProps}
    >
      <div className="fin-dialog-box">
        <header className="fin-dialog-head">
          <strong>调整余额 · {account.name}</strong>
          <button onClick={onClose} aria-label="关闭">×</button>
        </header>
        {error && <p className="fin-error">{error}</p>}
        <p className="fin-hint">
          当前{liability ? '欠款' : '余额'}：
          {formatCents(Math.abs(account.balanceMinor))}。调整会生成一笔「余额调整」，不计入收支。
        </p>

        <label className="fin-field">
          <span>{liability ? '调整后欠款' : '调整后余额'}</span>
          <input
            data-testid="finance-adjust-target"
            inputMode="decimal"
            value={target}
            onChange={(event) => setTarget(event.target.value)}
          />
        </label>

        <label className="fin-field">
          <span>日期</span>
          <input
            data-testid="finance-adjust-date"
            type="date"
            max={todayKey()}
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </label>

        <label className="fin-field">
          <span>备注</span>
          <input
            data-testid="finance-adjust-note"
            value={note}
            maxLength={200}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>

        <footer className="fin-dialog-actions">
          <button onClick={onClose}>取消</button>
          <button
            className="fin-primary"
            data-testid="finance-adjust-save"
            onClick={() => void save()}
            disabled={busy}
          >
            {busy ? '保存中…' : '保存调整'}
          </button>
        </footer>
      </div>
    </div>
  );
}
