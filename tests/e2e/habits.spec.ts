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

test('habits: today cards, count, note and month report', async () => {
  const profileDir = path.resolve('test-results/e2e-habits-profile');
  fs.rmSync(profileDir, { recursive: true, force: true });

  const app = await launchWorkbench(profileDir, {
    WORKBENCH_HABITS_E2E: '1',
  });

  try {
    const window = await app.firstWindow();
    window.setDefaultTimeout(15_000);
    await window.waitForTimeout(600);

    await expect(window.getByTestId('workbench-today')).toContainText(
      '今日打卡',
    );

    await window.getByTestId('nav-plugin-habits-ui').click();
    const plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('habits-app')).toBeVisible();
    await expect(plugin.getByTestId('habit-card-e2e-sleep')).toBeVisible();
    await expect(plugin.getByTestId('habit-card-e2e-water')).toBeVisible();
    await expect(plugin.locator('.habits-heading')).toContainText(
      '今天还有 2 项',
    );

    // 一键完成、撤销、再完成
    const sleep = plugin.getByTestId('habit-card-e2e-sleep');
    await sleep.getByTestId('habit-toggle-e2e-sleep').click();
    await expect(sleep).toContainText('今日已完成');
    await expect(sleep).toContainText('连续 1 天');
    await sleep.getByTestId('habit-toggle-e2e-sleep').click();
    await expect(sleep).toContainText('今日未完成');
    await sleep.getByTestId('habit-toggle-e2e-sleep').click();
    await expect(sleep).toContainText('今日已完成');

    // 完成后可写备注
    const note = sleep.getByTestId('habit-note-e2e-sleep');
    await expect(note).toBeVisible();
    await note.fill('睡得不错');
    await note.press('Enter');
    await expect(note).toHaveValue('睡得不错');

    // 数量习惯累计
    const water = plugin.getByTestId('habit-card-e2e-water');
    const plus = water.getByTestId('habit-plus-e2e-water');
    await plus.click();
    await expect(water).toContainText('今日 1 / 8 杯');
    await plus.click();
    await expect(water).toContainText('今日 2 / 8 杯');
    await water.getByTestId('habit-complete-e2e-water').click();
    await expect(water).toContainText('今日 8 / 8 杯');

    await expect(plugin.locator('.habits-heading')).toContainText(
      '今天还有 0 项',
    );

    // 自由打卡：临时项新增、编辑、删除
    const free = plugin.getByTestId('habits-free');
    await expect(free).toBeVisible();
    await free.getByTestId('habits-free-name').fill('俯卧撑');
    await free.getByTestId('habits-free-value').fill('30');
    await free.getByTestId('habits-free-unit').fill('个');
    await free.getByTestId('habits-free-note').fill('3 组');
    await free.getByTestId('habits-free-save').click();
    const freeList = free.getByTestId('habits-free-list');
    await expect(freeList).toContainText('俯卧撑');
    await expect(freeList).toContainText('30 个');
    await expect(freeList).toContainText('3 组');

    await free.getByLabel('编辑 俯卧撑').click();
    await free.getByTestId('habits-free-value').fill('35');
    await free.getByTestId('habits-free-save').click();
    await expect(freeList).toContainText('35 个');

    // 临时项删除
    await free.getByTestId('habits-free-name').fill('开合跳');
    await free.getByTestId('habits-free-value').fill('20');
    await free.getByTestId('habits-free-unit').fill('个');
    await free.getByTestId('habits-free-save').click();
    await expect(freeList).toContainText('开合跳');
    await free.getByLabel('删除 开合跳').click();
    await expect(freeList).not.toContainText('开合跳');

    // 勾选「存为常用项」后进入打卡网格，并可用数值弹窗记录
    await free.getByTestId('habits-free-name').fill('深蹲');
    await free.getByTestId('habits-free-value').fill('50');
    await free.getByTestId('habits-free-unit').fill('个');
    await free.getByTestId('habits-free-persist').check();
    await free.getByTestId('habits-free-save').click();
    const customCard = plugin
      .locator('.habit-card')
      .filter({ hasText: '深蹲' });
    await expect(customCard).toContainText('今日 50 个');
    await expect(
      plugin.getByTestId('habits-custom-manage'),
    ).toContainText('深蹲');

    await customCard.locator('[data-testid^="habit-record-"]').click();
    await expect(plugin.getByTestId('habits-checkin-dialog')).toBeVisible();
    await plugin.getByTestId('habits-checkin-value').fill('60');
    await plugin.getByTestId('habits-checkin-save').click();
    await expect(customCard).toContainText('今日 60 个');

    // 常用项可停用/恢复
    const customChip = plugin
      .getByTestId('habits-custom-manage')
      .locator('.habits-custom-chip')
      .filter({ hasText: '深蹲' });
    await customChip.locator('button').click();
    await expect(
      plugin.locator('.habit-card').filter({ hasText: '深蹲' }),
    ).toHaveCount(0);
    await expect(customChip).toHaveClass(/archived/);
    await customChip.locator('button').click();
    await expect(
      plugin.locator('.habit-card').filter({ hasText: '深蹲' }),
    ).toContainText('今日 60 个');

    // 内置卡片仍不提供编辑/删除/暂停/归档，也没有旧的整体管理入口
    await expect(sleep.getByRole('button', { name: '编辑' })).toHaveCount(0);
    await expect(sleep.getByRole('button', { name: '删除' })).toHaveCount(0);
    await expect(sleep.getByRole('button', { name: '暂停' })).toHaveCount(0);
    await expect(sleep.getByRole('button', { name: '归档' })).toHaveCount(0);
    await expect(plugin.getByTestId('habits-add')).toHaveCount(0);

    // 月报与补卡
    await plugin.getByTestId('habits-tab-month').click();
    await expect(plugin.locator('.month-view')).toBeVisible();
    await expect(plugin.getByTestId('month-habit-e2e-sleep')).toBeVisible();
    await expect(plugin.getByTestId('month-habit-e2e-water')).toBeVisible();
    await expect(plugin.locator('.month-summary')).toContainText('本月完成率');
    // 临时项进入「自由记录」，常用项进入月报
    await expect(plugin.getByTestId('month-free')).toContainText('俯卧撑');
    await expect(plugin.getByTestId('month-free')).toContainText('35 个');
    await expect(
      plugin.locator('.month-habit').filter({ hasText: '深蹲' }),
    ).toBeVisible();

    const todayKey = dateKey(0);
    const backfill =
      dateKey(-1).slice(0, 7) === todayKey.slice(0, 7)
        ? dateKey(-1)
        : todayKey;
    const sleepMonth = plugin.getByTestId('month-habit-e2e-sleep');
    await sleepMonth.getByTestId(`month-cell-${backfill}`).click();
    await expect(plugin.getByTestId('habits-checkin-dialog')).toBeVisible();
    await plugin.getByTestId('habits-checkin-note').fill('补卡');
    await plugin.getByTestId('habits-checkin-save').click();
    await expect(plugin.getByTestId('habits-checkin-dialog')).toHaveCount(0);

    await sleepMonth.getByTestId(`month-cell-${backfill}`).click();
    await expect(plugin.getByTestId('habits-checkin-note')).toHaveValue(
      '补卡',
    );
    await plugin.getByTestId('habits-checkin-remove').click();
    await expect(plugin.getByTestId('habits-checkin-dialog')).toHaveCount(0);

    // 月初没有上一天可补时，清除的是今天，重新完成一次
    if (backfill === todayKey) {
      await plugin.getByTestId('habits-tab-today').click();
      await plugin.getByTestId('habit-toggle-e2e-sleep').click();
      await expect(
        plugin.getByTestId('habit-card-e2e-sleep'),
      ).toContainText('今日已完成');
    }

    // 首页今日概览同步
    await window.getByTestId('nav-workbench').click();
    await expect(window.getByTestId('workbench-today')).toContainText('3 / 3 项');
  } finally {
    await app.close();
  }
});
