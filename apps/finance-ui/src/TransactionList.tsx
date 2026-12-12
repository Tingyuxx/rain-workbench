import { useState } from 'react';
import { ArrowRightLeft, Trash2 } from 'lucide-react';
import { categoryIcon } from './icons';
import { formatCents } from './money';
import type { Category, TransactionView } from './types';

interface TransactionListProps {
  transactions: TransactionView[];
  categories: Category[];
  onEdit: (transaction: TransactionView) => void;
  onDelete: (id: string) => void;
  emptyText?: string;
}

function categoryOf(transaction: TransactionView) {
  return transaction.postings.find(
    (posting) => posting.categoryId && posting.categoryKind !== 'adjust',
  );
}

function accountLabel(transaction: TransactionView): string {
  const names = transaction.postings
    .map((posting) => posting.accountName)
    .filter((name): name is string => Boolean(name));
  if (transaction.kind === 'transfer') {
    return names.join(' → ');
  }
  return names[0] ?? '';
}

function amountTone(kind: TransactionView['kind']): string {
  if (kind === 'income') return 'income';
  if (kind === 'expense') return 'expense';
  if (kind === 'adjust') return 'adjust';
  return 'transfer';
}

function TransactionRow({
  transaction,
  categories,
  onEdit,
  onDelete,
}: {
  transaction: TransactionView;
  categories: Category[];
  onEdit: (transaction: TransactionView) => void;
  onDelete: (id: string) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const category = categoryOf(transaction);
  const Icon =
    transaction.kind === 'transfer'
      ? ArrowRightLeft
      : categoryIcon(
          categories.find((item) => item.id === category?.categoryId)?.icon ??
            'more',
        );
  const title =
    transaction.payee ||
    category?.categoryName ||
    (transaction.kind === 'transfer' ? '转账' : '未命名');
  const tone = amountTone(transaction.kind);
  const sign =
    transaction.kind === 'income'
      ? '+'
      : transaction.kind === 'expense'
        ? '-'
        : '';

  return (
    <li
      className="tx-row"
      role="button"
      tabIndex={0}
      data-testid={`finance-tx-row-${transaction.id}`}
      onClick={() => onEdit(transaction)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onEdit(transaction);
        }
      }}
    >
      <span className={`tx-icon ${tone}`}>
        <Icon size={16} />
      </span>
      <span className="tx-main">
        <strong>{title}</strong>
        <small>
          {accountLabel(transaction)}
          {transaction.note ? ` · ${transaction.note}` : ''}
        </small>
        {transaction.tags && transaction.tags.length > 0 && (
          <span className="tx-tags">
            {transaction.tags.map((tag) => (
              <span key={tag} className="tx-tag">
                {tag}
              </span>
            ))}
          </span>
        )}
      </span>
      <span className={`tx-amount ${tone}`}>
        {sign}
        {formatCents(transaction.amountMinor)}
      </span>
      <button
        className={`tx-delete${confirm ? ' confirm' : ''}`}
        data-testid={`finance-tx-delete-${transaction.id}`}
        title="删除"
        onKeyDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          if (!confirm) {
            setConfirm(true);
            return;
          }
          onDelete(transaction.id);
        }}
      >
        {confirm ? '确认' : <Trash2 size={14} />}
      </button>
    </li>
  );
}

export function TransactionList({
  transactions,
  categories,
  onEdit,
  onDelete,
  emptyText = '还没有流水，点「记一笔」开始。',
}: TransactionListProps) {
  if (transactions.length === 0) {
    return <p className="fin-empty">{emptyText}</p>;
  }
  return (
    <ul className="tx-list">
      {transactions.map((transaction) => (
        <TransactionRow
          key={transaction.id}
          transaction={transaction}
          categories={categories}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      ))}
    </ul>
  );
}
