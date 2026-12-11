import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchWorkbench } from './launch';

test.setTimeout(150_000);

function logicalToday(): string {
  const date = new Date();
  date.setHours(date.getHours() - 4);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

test('habits v4 review and data: month, year and JSON round-trip', async () => {
  const profileDir = path.resolve(
    'test-results/e2e-habits-v4-review-profile',
  );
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

    // 完成一个习惯，供统计与导入使用
    const sleepCard = plugin.locator('.hv-card').filter({ hasText: '早睡' });
    await sleepCard.locator('[data-testid^="habit-toggle-"]').click();
    await expect(plugin.getByTestId('habits-finished')).toContainText('早睡');

    // 回顾：月历、单习惯明细、年度热力图
    await plugin.getByTestId('habits-tab-review').click();
    await expect(plugin.getByTestId('habits-review')).toBeVisible();
    await expect(plugin.getByTestId('habits-month-calendar')).toBeVisible();
    await expect(plugin.getByTestId('habits-month-overall')).toContainText(
      '完成率',
    );
    const todayCell = plugin.getByTestId(`habits-day-${logicalToday()}`);
    await expect(todayCell).toBeVisible();
    await expect(todayCell).toHaveClass(/hv-cal-partial/);

    const sleepReport = plugin
      .locator('.hv-habit-report')
      .filter({ hasText: '早睡' });
    await sleepReport.locator('.hv-report-row').click();
    await expect(
      plugin.locator('[data-testid^="habits-report-grid-"]'),
    ).toBeVisible();

    const monthLabel = await plugin
      .getByTestId('habits-month-label')
      .textContent();
    await plugin.getByTestId('habits-month-prev').click();
    await expect(plugin.getByTestId('habits-month-label')).not.toHaveText(
      monthLabel ?? '',
    );
    await plugin.getByTestId('habits-month-next').click();
    await expect(plugin.getByTestId('habits-month-label')).toHaveText(
      monthLabel ?? '',
    );

    await expect(plugin.getByTestId('habits-year-heatmap')).toBeVisible();
    await expect(plugin.getByTestId('habits-year-overall')).toContainText(
      '全勤天数',
    );
    expect(
      await plugin.locator('.hv-year-cell').count(),
    ).toBeGreaterThanOrEqual(365);

    // 数据：导出 JSON → 改名 → 合并导入
    await plugin.getByTestId('habits-tab-data').click();
    await expect(plugin.getByTestId('habits-data')).toBeVisible();
    await plugin.getByTestId('habits-export-json').click();
    const jsonText = await plugin
      .getByTestId('habits-export-json-text')
      .inputValue();
    const bundle = JSON.parse(jsonText) as {
      format: string;
      version: number;
      data: { habits: Array<{ id: string; name: string }> };
    };
    expect(bundle.format).toBe('tingyu-habits');
    expect(bundle.version).toBe(4);
    expect(bundle.data.habits.length).toBeGreaterThanOrEqual(2);

    const target = bundle.data.habits.find((habit) => habit.name === '早睡');
    expect(target).toBeTruthy();
    target!.name = '早睡改';
    await plugin
      .getByTestId('habits-import-text')
      .fill(JSON.stringify(bundle));
    await plugin.getByTestId('habits-import-preview').click();
    await expect(
      plugin.getByTestId('habits-import-preview-result'),
    ).toContainText('更新习惯 2');
    await plugin.getByTestId('habits-import-merge').click();
    await expect(plugin.getByTestId('habits-data-status')).toContainText(
      '已合并导入数据',
    );

    await plugin.getByTestId('habits-tab-today').click();
    await expect(plugin.getByTestId('habits-finished')).toContainText(
      '早睡改',
    );

    // CSV 导出
    await plugin.getByTestId('habits-tab-data').click();
    await plugin.getByTestId('habits-export-csv').click();
    const csv = await plugin
      .getByTestId('habits-export-csv-text')
      .inputValue();
    expect(csv).toContain('type,date,habit,value,unit,note,skipped');
    expect(csv).toContain('habit,');

    // 重启后导入结果仍在
    await app.close();
    app = await launch();
    window = await app.firstWindow();
    window.setDefaultTimeout(15_000);
    await window.waitForTimeout(600);
    await window.getByTestId('nav-plugin-habits-ui').click();
    plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('habits-finished')).toContainText(
      '早睡改',
    );
  } finally {
    await app.close();
  }
});
