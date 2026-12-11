import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchWorkbench } from './launch';

test.setTimeout(90_000);

test('habits v4: today cards, quick logs, skip and undo', async () => {
  const profileDir = path.resolve('test-results/e2e-habits-v4-profile');
  fs.rmSync(profileDir, { recursive: true, force: true });

  const launch = () =>
    launchWorkbench(profileDir, { WORKBENCH_HABITS_E2E: '1' });

  let app = await launch();

  try {
    let window = await app.firstWindow();
    window.setDefaultTimeout(15_000);
    await window.waitForTimeout(600);

    await window.getByTestId('nav-plugin-habits-ui').click();
    let plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('habits-app')).toBeVisible();
    await expect(plugin.locator('.hv-card')).toHaveCount(2);
    await expect(plugin.getByTestId('habits-pending')).toContainText('早睡');
    await expect(plugin.getByTestId('habits-pending')).toContainText('喝水');

    // 完成后可撤销
    const sleep = plugin.locator('.hv-card').filter({ hasText: '早睡' });
    await sleep.locator('[data-testid^="habit-toggle-"]').click();
    await expect(plugin.getByTestId('habits-finished')).toContainText('早睡');
    await expect(plugin.getByTestId('habits-toast')).toBeVisible();
    await plugin.getByTestId('habits-toast-undo').click();
    await expect(plugin.getByTestId('habits-pending')).toContainText('早睡');

    // 跳过与取消跳过
    await sleep.locator('[data-testid^="habit-skip-"]').click();
    await expect(plugin.getByTestId('habits-finished')).toContainText(
      '今天已跳过',
    );
    await sleep.locator('[data-testid^="habit-unskip-"]').click();
    await expect(plugin.getByTestId('habits-pending')).toContainText(
      '今日未完成',
    );

    // 数值习惯：+1 与弹窗记录
    const water = plugin.locator('.hv-card').filter({ hasText: '喝水' });
    await water.locator('[data-testid^="habit-plus-"]').click();
    await expect(water).toContainText('今日 1 / 8 杯');
    await water.locator('[data-testid^="habit-log-"]').click();
    await expect(plugin.getByTestId('habits-value-dialog')).toBeVisible();
    await plugin.getByTestId('habits-value-input').fill('8');
    await plugin.getByTestId('habits-value-save').click();
    await expect(plugin.getByTestId('habits-finished')).toContainText('喝水');

    // 自由记录：新增、删除与撤销删除
    const quick = plugin.getByTestId('habits-quick');
    await quick.getByTestId('habits-quick-name').fill('俯卧撑');
    await quick.getByTestId('habits-quick-value').fill('30');
    await quick.getByTestId('habits-quick-unit').fill('个');
    await quick.getByTestId('habits-quick-note').fill('3 组');
    await quick.getByTestId('habits-quick-save').click();
    await expect(quick.getByTestId('habits-quick-list')).toContainText(
      '俯卧撑',
    );
    await expect(quick.getByTestId('habits-quick-list')).toContainText('30 个');
    await quick.getByLabel('删除 俯卧撑').click();
    await expect(quick.getByTestId('habits-quick-list')).toHaveCount(0);
    await plugin.getByTestId('habits-toast-undo').click();
    await expect(quick.getByTestId('habits-quick-list')).toContainText(
      '俯卧撑',
    );

    // 回顾页与管理页已可用
    await plugin.getByTestId('habits-tab-review').click();
    await expect(plugin.getByTestId('habits-review')).toBeVisible();
    await expect(plugin.getByTestId('habits-month-calendar')).toBeVisible();
    await plugin.getByTestId('habits-tab-manage').click();
    await expect(plugin.getByTestId('habits-manage')).toBeVisible();
    await expect(plugin.getByTestId('habits-manage')).toContainText('早睡');
    await plugin.getByTestId('habits-tab-today').click();

    // 重启后数据保留
    await app.close();
    app = await launch();
    window = await app.firstWindow();
    window.setDefaultTimeout(15_000);
    await window.waitForTimeout(600);
    await window.getByTestId('nav-plugin-habits-ui').click();
    plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('habits-app')).toBeVisible();
    await expect(plugin.getByTestId('habits-finished')).toContainText('喝水');
    await expect(plugin.getByTestId('habits-quick-list')).toContainText(
      '俯卧撑',
    );
  } finally {
    await app.close();
  }
});
