import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchWorkbench } from './launch';

test.setTimeout(120_000);

function todayKey(): string {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

test('finance: accounts, ledger, reports, calendar and csv import', async () => {
  const profileDir = path.resolve('test-results/e2e-finance-profile');
  fs.rmSync(profileDir, { recursive: true, force: true });

  const csvPath = path.resolve('test-results/finance-import.csv');
  const today = todayKey();
  fs.mkdirSync(path.dirname(csvPath), { recursive: true });
  fs.writeFileSync(
    csvPath,
    `date,amount,payee,note\n${today},-20.50,早餐,\n${today},-30.00,水果,\n${today},-30.00,水果,\n`,
    'utf8',
  );

  const app = await launchWorkbench(profileDir);

  try {
    const window = await app.firstWindow();
    window.setDefaultTimeout(20_000);
    await expect(
      window.getByTestId('nav-plugin-finance-ui'),
    ).toBeVisible({ timeout: 20_000 });
    await window.getByTestId('nav-plugin-finance-ui').click();
    const plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('finance-app')).toBeVisible();

    // 账户
    await plugin.getByTestId('finance-tab-accounts').click();
    await plugin.getByTestId('finance-account-add').click();
    await plugin.getByTestId('finance-account-name').fill('现金');
    await plugin.getByTestId('finance-account-opening').fill('1000.00');
    await plugin.getByTestId('finance-account-save').click();
    const cashRow = plugin.locator('.account-row', { hasText: '现金' });
    await expect(cashRow).toContainText('1,000.00');

    await plugin.getByTestId('finance-account-add').click();
    await plugin.getByTestId('finance-account-name').fill('工资卡');
    await plugin.getByTestId('finance-account-type').selectOption('bank');
    await plugin.getByTestId('finance-account-opening').fill('0.00');
    await plugin.getByTestId('finance-account-save').click();
    const bankRow = plugin.locator('.account-row', { hasText: '工资卡' });
    await expect(bankRow).toContainText('0.00');

    await plugin.getByTestId('finance-account-add').click();
    await plugin.getByTestId('finance-account-name').fill('信用卡');
    await plugin.getByTestId('finance-account-type').selectOption('credit');
    await plugin.getByTestId('finance-account-opening').fill('500.00');
    await plugin.getByTestId('finance-account-save').click();
    const cardRow = plugin.locator('.account-row', { hasText: '信用卡' });
    await expect(cardRow).toContainText('欠款 500.00');

    // 支出
    await plugin.getByTestId('finance-tab-ledger').click();
    await plugin.getByTestId('finance-add-ledger').click();
    await plugin.getByTestId('finance-tx-amount').fill('50.00');
    await plugin.getByTestId('finance-tx-category-cat-food').click();
    await plugin.getByTestId('finance-tx-account').selectOption({ label: '现金' });
    await plugin.getByTestId('finance-tx-payee').fill('午餐');
    await plugin.getByTestId('finance-tx-save').click();
    const lunch = plugin.locator('.tx-row', { hasText: '午餐' });
    await expect(lunch).toContainText('-50.00');

    // 收入
    await plugin.getByTestId('finance-add-ledger').click();
    await plugin.getByTestId('finance-tx-type-income').click();
    await plugin.getByTestId('finance-tx-amount').fill('2000.00');
    await plugin.getByTestId('finance-tx-category-cat-salary').click();
    await plugin.getByTestId('finance-tx-account').selectOption({ label: '工资卡' });
    await plugin.getByTestId('finance-tx-payee').fill('工资');
    await plugin.getByTestId('finance-tx-save').click();
    await expect(
      plugin.locator('.tx-row', { hasText: '工资' }),
    ).toContainText('+2,000.00');

    // 转账
    await plugin.getByTestId('finance-add-ledger').click();
    await plugin.getByTestId('finance-tx-type-transfer').click();
    await plugin.getByTestId('finance-tx-amount').fill('100.00');
    await plugin.getByTestId('finance-tx-account').selectOption({ label: '工资卡' });
    await plugin.getByTestId('finance-tx-to-account').selectOption({ label: '现金' });
    await plugin.getByTestId('finance-tx-payee').fill('转账');
    await plugin.getByTestId('finance-tx-save').click();
    await expect(
      plugin.locator('.tx-row', { hasText: '工资卡 → 现金' }),
    ).toBeVisible();

    // 余额与净资产
    await plugin.getByTestId('finance-tab-accounts').click();
    await expect(cashRow).toContainText('1,050.00');
    await expect(bankRow).toContainText('1,900.00');
    await expect(cardRow).toContainText('欠款 500.00');

    await plugin.getByTestId('finance-tab-overview').click();
    await expect(plugin.locator('.stat-card.net')).toContainText('2,450.00');
    await expect(plugin.locator('.stat-card.income')).toContainText('2,000.00');
    await expect(plugin.getByTestId('finance-month-expense')).toContainText(
      '50.00',
    );

    // 报表与账单日历
    await plugin.getByTestId('finance-tab-reports').click();
    await expect(plugin.locator('.ledger-summary')).toContainText('2,000.00');
    await expect(plugin.locator('.ledger-summary')).toContainText('50.00');
    await expect(plugin.locator('.category-bars', { hasText: '餐饮' })).toBeVisible();
    const todayCell = plugin.getByTestId(`finance-day-${today}`);
    await expect(todayCell).toContainText('-50.00');
    await todayCell.click();
    await expect(plugin.locator('.tx-row', { hasText: '午餐' })).toBeVisible();

    // 编辑流水
    await plugin.getByTestId('finance-tab-ledger').click();
    await plugin.locator('.tx-row', { hasText: '午餐' }).click();
    await plugin.getByTestId('finance-tx-amount').fill('60.00');
    await plugin.getByTestId('finance-tx-save').click();
    await expect(lunch).toContainText('-60.00');

    // CSV 导入与撤销
    await plugin.getByTestId('finance-import').click();
    await plugin.getByTestId('finance-import-file').setInputFiles(csvPath);
    await expect(plugin.locator('.csv-preview')).toBeVisible();
    await plugin
      .getByTestId('finance-import-account')
      .selectOption({ label: '现金' });
    await plugin.getByTestId('finance-import-check').click();
    await expect(plugin.locator('.import-summary')).toContainText(
      '预计导入 2 条',
    );
    await expect(plugin.locator('.import-summary')).toContainText(
      '跳过重复 1 条',
    );
    await plugin.getByTestId('finance-import-run').click();
    await expect(plugin.getByTestId('finance-import-result')).toContainText(
      '已导入 2 条',
    );
    await plugin.getByTestId('finance-import-undo').click();
    await expect(plugin.getByTestId('finance-import-result')).toHaveCount(0);
    await plugin
      .getByTestId('finance-import-dialog')
      .getByLabel('关闭')
      .click();
  } finally {
    await app.close();
  }
});

test('finance: two-level categories, tags and tag report', async () => {
  const profileDir = path.resolve('test-results/e2e-finance-tags-profile');
  fs.rmSync(profileDir, { recursive: true, force: true });
  const today = todayKey();

  const app = await launchWorkbench(profileDir);

  try {
    const window = await app.firstWindow();
    window.setDefaultTimeout(20_000);
    await expect(
      window.getByTestId('nav-plugin-finance-ui'),
    ).toBeVisible({ timeout: 20_000 });
    await window.getByTestId('nav-plugin-finance-ui').click();
    const plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('finance-app')).toBeVisible();

    // 账户
    await plugin.getByTestId('finance-tab-accounts').click();
    await plugin.getByTestId('finance-account-add').click();
    await plugin.getByTestId('finance-account-name').fill('现金');
    await plugin.getByTestId('finance-account-opening').fill('1000.00');
    await plugin.getByTestId('finance-account-save').click();

    // 分类管理：给默认「餐饮」加子项「早餐」
    await plugin.getByTestId('finance-tab-ledger').click();
    await plugin.getByTestId('finance-categories').click();
    await expect(
      plugin.getByTestId('finance-category-manager'),
    ).toBeVisible();
    await plugin.getByTestId('finance-category-name').fill('早餐');
    await plugin
      .getByTestId('finance-category-parent')
      .selectOption({ label: '属于：餐饮' });
    await plugin.getByTestId('finance-category-add').click();
    await expect(
      plugin.locator('.category-list', { hasText: '早餐' }),
    ).toBeVisible();
    await plugin
      .getByTestId('finance-category-manager')
      .getByLabel('关闭')
      .click();

    // 记一笔：选子分类 + 用途 + 标签
    await plugin.getByTestId('finance-add-ledger').click();
    await plugin.getByTestId('finance-tx-amount').fill('12.00');
    await plugin.getByTestId('finance-tx-category-cat-food').click();
    await plugin.locator('.category-children button', { hasText: '早餐' }).click();
    await plugin.getByTestId('finance-tx-note').fill('早餐');
    await plugin.getByTestId('finance-tx-tag-input').fill('日常');
    await plugin.getByTestId('finance-tx-tag-input').press('Enter');
    await plugin.getByTestId('finance-tx-account').selectOption({ label: '现金' });
    await plugin.getByTestId('finance-tx-save').click();

    // 流水显示标签
    const row = plugin.locator('.tx-row', { hasText: '早餐' });
    await expect(row).toContainText('日常');

    // 概览今日花费
    await plugin.getByTestId('finance-tab-overview').click();
    await expect(plugin.getByTestId('finance-today-spend')).toContainText(
      '12.00',
    );
    await plugin.getByTestId('finance-tab-ledger').click();

    // 存为模板
    await plugin.getByTestId('finance-add-ledger').click();
    await plugin.getByTestId('finance-tx-category-cat-food').click();
    await plugin.getByTestId('finance-tx-note').fill('早餐');
    await plugin.getByTestId('finance-tx-tag-input').fill('日常');
    await plugin.getByTestId('finance-tx-tag-input').press('Enter');
    await plugin
      .getByTestId('finance-tx-account')
      .selectOption({ label: '现金' });
    await plugin.getByTestId('finance-preset-name').fill('早餐模板');
    await plugin.getByTestId('finance-preset-save').click();
    await expect(plugin.getByTestId('finance-preset-name')).toHaveValue('');
    await plugin.getByTestId('finance-tx-dialog').getByLabel('关闭').click();

    // 流水页快捷项带出模板，金额保持为空
    await plugin
      .locator('[data-testid^="finance-preset-template-"]')
      .first()
      .click();
    await expect(plugin.getByTestId('finance-tx-note')).toHaveValue('早餐');
    await expect(plugin.getByTestId('finance-tx-amount')).toHaveValue('');
    await expect(plugin.getByTestId('finance-tx-tag-日常')).toBeVisible();
    await plugin.getByTestId('finance-tx-dialog').getByLabel('关闭').click();

    // 流水筛选与重置
    await plugin.getByTestId('finance-filter-query').fill('早餐');
    await expect(plugin.getByTestId('finance-search-results')).toContainText(
      '找到 1 条',
    );
    await expect(plugin.locator('.tx-row', { hasText: '早餐' })).toBeVisible();
    await plugin.getByTestId('finance-filter-reset').click();
    await expect(plugin.getByTestId('finance-search-results')).toHaveCount(0);

    // 报表：按分类看到大项，按标签看到标签
    await plugin.getByTestId('finance-tab-reports').click();
    await expect(
      plugin.locator('.category-bars', { hasText: '餐饮' }),
    ).toBeVisible();
    await plugin.getByTestId('finance-category-expand-cat-food').click();
    await expect(
      plugin.locator('.category-bars', { hasText: '早餐' }),
    ).toBeVisible();
    await plugin.getByTestId('finance-report-dim-tag').click();
    await expect(
      plugin.locator('.category-bars', { hasText: '日常' }),
    ).toBeVisible();

    // 年度报告、热力图与账户/标签对比
    await plugin.getByTestId('finance-report-mode-year').click();
    await expect(plugin.getByTestId('finance-year-report')).toBeVisible();
    await expect(plugin.getByTestId('finance-year-expense')).toContainText(
      '12.00',
    );
    await expect(plugin.getByTestId(`finance-heat-${today}`)).toBeVisible();
    await expect(
      plugin.locator('.category-bars', { hasText: '现金' }),
    ).toBeVisible();
    await expect(
      plugin.locator('.category-bars', { hasText: '日常' }),
    ).toBeVisible();
  } finally {
    await app.close();
  }
});
