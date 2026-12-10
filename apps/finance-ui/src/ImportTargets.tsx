import type { AccountView, Category } from './types';

interface ImportTargetsProps {
  accounts: AccountView[];
  expenseCategories: Category[];
  incomeCategories: Category[];
  accountId: string;
  onAccount: (value: string) => void;
  expenseCategoryId: string;
  onExpenseCategory: (value: string) => void;
  incomeCategoryId: string;
  onIncomeCategory: (value: string) => void;
  allowDuplicates: boolean;
  onAllowDuplicates: (value: boolean) => void;
}

export function ImportTargets({
  accounts,
  expenseCategories,
  incomeCategories,
  accountId,
  onAccount,
  expenseCategoryId,
  onExpenseCategory,
  incomeCategoryId,
  onIncomeCategory,
  allowDuplicates,
  onAllowDuplicates,
}: ImportTargetsProps) {
  return (
    <div className="import-targets">
      <label className="fin-field">
        <span>导入到账户</span>
        <select
          data-testid="finance-import-account"
          value={accountId}
          onChange={(event) => onAccount(event.target.value)}
        >
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </select>
      </label>
      <label className="fin-field">
        <span>默认支出分类</span>
        <select
          data-testid="finance-import-expense-category"
          value={expenseCategoryId}
          onChange={(event) => onExpenseCategory(event.target.value)}
        >
          {expenseCategories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
      </label>
      <label className="fin-field">
        <span>默认收入分类</span>
        <select
          data-testid="finance-import-income-category"
          value={incomeCategoryId}
          onChange={(event) => onIncomeCategory(event.target.value)}
        >
          {incomeCategories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
      </label>
      <label className="fin-field checkbox">
        <input
          type="checkbox"
          checked={allowDuplicates}
          onChange={(event) => onAllowDuplicates(event.target.checked)}
        />
        <span>允许重复（不按日期+金额+对方去重）</span>
      </label>
    </div>
  );
}
