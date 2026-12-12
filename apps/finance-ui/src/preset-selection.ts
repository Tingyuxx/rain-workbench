import type { AccountView, Category, EntryPreset } from './types';

export interface PresetSelection {
  accountId: string;
  toAccountId: string;
  categoryId: string;
  error: string;
}

/** 把模板解析成可用的账户/分类；引用已归档时回退默认并给出提示。 */
export function selectPreset(
  preset: EntryPreset,
  accounts: AccountView[],
  categories: Category[],
): PresetSelection {
  const accountOk = Boolean(
    preset.accountId && accounts.some((item) => item.id === preset.accountId),
  );
  const accountId = accountOk
    ? preset.accountId!
    : (accounts[0]?.id ?? '');

  if (preset.kind === 'transfer') {
    const toOk = Boolean(
      preset.toAccountId &&
        accounts.some((item) => item.id === preset.toAccountId),
    );
    return {
      accountId,
      toAccountId: toOk
        ? preset.toAccountId!
        : (accounts[1]?.id ?? ''),
      categoryId: '',
      error: [
        accountOk ? '' : '账户已不可用',
        toOk ? '' : '转入账户已不可用',
      ]
        .filter(Boolean)
        .join('；'),
    };
  }

  const categoryOk = Boolean(
    preset.categoryId &&
      categories.some((item) => item.id === preset.categoryId),
  );
  const kind = preset.kind === 'income' ? 'income' : 'expense';
  return {
    accountId,
    toAccountId: '',
    categoryId: categoryOk
      ? preset.categoryId!
      : (categories.find((item) => item.kind === kind)?.id ?? ''),
    error: categoryOk ? '' : '分类已不可用，已改回默认',
  };
}
