import { useState } from 'react';
import {
  Building2,
  CreditCard,
  Landmark,
  Plus,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  ACCOUNT_TYPE_LABELS,
  formatCents,
  isLiability,
} from './money';
import type { AccountType, AccountView } from './types';

interface AccountsViewProps {
  accounts: AccountView[];
  netWorthMinor: number;
  onAdd: () => void;
  onEdit: (account: AccountView) => void;
  onArchive: (account: AccountView) => void;
  onAdjust: (account: AccountView) => void;
}

const TYPE_ICONS: Record<AccountType, typeof Wallet> = {
  cash: Wallet,
  bank: Landmark,
  credit: CreditCard,
  loan: Building2,
  investment: TrendingUp,
};

function AccountRow({
  account,
  onEdit,
  onArchive,
  onAdjust,
}: {
  account: AccountView;
  onEdit: (account: AccountView) => void;
  onArchive: (account: AccountView) => void;
  onAdjust: (account: AccountView) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const Icon = TYPE_ICONS[account.type];
  const liability = isLiability(account.type);
  return (
    <li className="account-row" data-testid={`finance-account-row-${account.id}`}>
      <span className={`account-icon ${liability ? 'liability' : ''}`}>
        <Icon size={18} />
      </span>
      <span className="account-main">
        <strong>{account.name}</strong>
        <small>
          {ACCOUNT_TYPE_LABELS[account.type]}
          {account.archived ? ' · 已归档' : ''}
        </small>
      </span>
      <span className={`account-balance${liability ? ' liability' : ''}`}>
        {liability ? '欠款 ' : ''}
        {formatCents(Math.abs(account.balanceMinor))}
      </span>
      <span className="account-actions">
        <button
          data-testid={`finance-account-edit-${account.id}`}
          onClick={() => onEdit(account)}
        >
          编辑
        </button>
        <button
          data-testid={`finance-account-adjust-${account.id}`}
          onClick={() => onAdjust(account)}
        >
          调整余额
        </button>
        <button
          className={`account-archive${confirm ? ' confirm' : ''}`}
          data-testid={`finance-account-archive-${account.id}`}
          onClick={() => {
            if (!account.archived && !confirm) {
              setConfirm(true);
              return;
            }
            onArchive(account);
          }}
        >
          {account.archived ? '恢复' : confirm ? '确认归档' : '归档'}
        </button>
      </span>
    </li>
  );
}

export function AccountsView({
  accounts,
  netWorthMinor,
  onAdd,
  onEdit,
  onArchive,
  onAdjust,
}: AccountsViewProps) {
  const active = accounts.filter((account) => !account.archived);
  const assets = active.filter((account) => !isLiability(account.type));
  const debts = active.filter((account) => isLiability(account.type));
  const archived = accounts.filter((account) => account.archived);

  return (
    <div className="accounts-view">
      <header className="accounts-head">
        <div>
          <small>净资产</small>
          <strong>{formatCents(netWorthMinor)}</strong>
        </div>
        <button className="fin-primary" data-testid="finance-account-add" onClick={onAdd}>
          <Plus size={16} />
          新增账户
        </button>
      </header>

      <div className="accounts-scroll">
        <section className="fin-card">
          <header className="fin-card-head">
            <h2>资产</h2>
            <small>{assets.length} 个账户</small>
          </header>
          {assets.length === 0 ? (
            <div className="fin-empty">
              <p>还没有资产账户</p>
              <button
                className="fin-primary"
                data-testid="finance-account-empty-add"
                onClick={onAdd}
              >
                + 新增账户
              </button>
            </div>
          ) : (
            <ul className="account-list">
              {assets.map((account) => (
                <AccountRow
                  key={account.id}
                  account={account}
                  onEdit={onEdit}
                  onArchive={onArchive}
                  onAdjust={onAdjust}
                />
              ))}
            </ul>
          )}
        </section>

        <section className="fin-card">
          <header className="fin-card-head">
            <h2>负债</h2>
            <small>{debts.length} 个账户</small>
          </header>
          {debts.length === 0 ? (
            <p className="fin-empty">还没有负债账户</p>
          ) : (
            <ul className="account-list">
              {debts.map((account) => (
                <AccountRow
                  key={account.id}
                  account={account}
                  onEdit={onEdit}
                  onArchive={onArchive}
                  onAdjust={onAdjust}
                />
              ))}
            </ul>
          )}
        </section>

        {archived.length > 0 && (
          <section className="fin-card">
            <header className="fin-card-head">
              <h2>已归档</h2>
            </header>
            <ul className="account-list">
              {archived.map((account) => (
                <AccountRow
                  key={account.id}
                  account={account}
                  onEdit={onEdit}
                  onArchive={onArchive}
                  onAdjust={onAdjust}
                />
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
