import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchWorkbench } from './launch';

test.setTimeout(90_000);

function dateKey(offsetDays: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

test('habits: create, check in, backfill, archive and home card', async () => {
  const profileDir = path.resolve('test-results/e2e-habits-profile');
  fs.rmSync(profileDir, { recursive: true, force: true });

  const app = await launchWorkbench(profileDir);

  try {
    const window = await app.firstWindow();
    window.setDefaultTimeout(15_000);
    await window.waitForTimeout(600);

    // 首页今日概览包含今日打卡卡片
    await expect(window.getByTestId('workbench-today')).toContainText(
      '今日打卡',
    );

    await window.getByTestId('nav-plugin-habits-ui').click();
    const plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('habits-app')).toBeVisible();

    // 新增每日打卡
    await plugin.getByTestId('habits-add').click();
    await plugin.getByTestId('habits-name').fill('运动');
    await plugin.getByTestId('habits-save').click();
    const row = plugin.locator('.habit-row', { hasText: '运动' });
    await expect(row).toBeVisible();
    await expect(row).toContainText('连续 0 天');

    // 今日打卡
    await row.getByRole('button', { name: '打卡' }).click();
    await expect(row).toContainText('今日已完成');
    await expect(row).toContainText('连续 1 天');

    // 热力图补卡昨天并写备注
    await row.getByRole('button', { name: '历史' }).click();
    await expect(plugin.locator('.habits-heatmap')).toBeVisible();
    await plugin.locator(`.heat-cell[title="${dateKey(-1)}"]`).click();
    await plugin.getByTestId('habits-checkin-note').fill('补卡');
    await plugin.getByTestId('habits-checkin-save').click();
    await expect(row).toContainText('连续 2 天');

    // 编辑名称
    await row.getByRole('button', { name: '编辑' }).click();
    await plugin.getByTestId('habits-name').fill('晨间运动');
    await plugin.getByTestId('habits-save').click();
    const renamed = plugin.locator('.habit-row', { hasText: '晨间运动' });
    await expect(renamed).toBeVisible();

    // 暂停与恢复
    await renamed.getByRole('button', { name: '暂停' }).click();
    await expect(renamed).toContainText('已暂停');
    await renamed.getByRole('button', { name: '恢复' }).click();

    // 归档、查看归档、恢复
    await renamed.getByRole('button', { name: '归档' }).click();
    await expect(
      plugin.locator('.habit-row', { hasText: '晨间运动' }),
    ).toHaveCount(0);
    await plugin.getByTestId('habits-show-archived').click();
    await expect(plugin.getByText('已归档')).toBeVisible();
    await plugin
      .locator('.habit-archived-row', { hasText: '晨间运动' })
      .getByRole('button', { name: '恢复' })
      .click();
    await expect(
      plugin.locator('.habit-row', { hasText: '晨间运动' }),
    ).toBeVisible();

    // 首页卡片显示今日打卡进度
    await window.getByTestId('nav-workbench').click();
    await expect(window.getByTestId('workbench-today')).toContainText('1 / 1 项');
  } finally {
    await app.close();
  }
});
