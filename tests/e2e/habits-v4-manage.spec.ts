import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchWorkbench } from './launch';

test.setTimeout(120_000);

test('habits v4 manage: editor, templates, groups, reorder and undo', async () => {
  const profileDir = path.resolve(
    'test-results/e2e-habits-v4-manage-profile',
  );
  fs.rmSync(profileDir, { recursive: true, force: true });

  const app = await launchWorkbench(profileDir, {
    WORKBENCH_HABITS_E2E: '1',
  });

  try {
    const window = await app.firstWindow();
    window.setDefaultTimeout(15_000);
    await window.waitForTimeout(600);

    await window.getByTestId('nav-plugin-habits-ui').click();
    const plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('habits-app')).toBeVisible();

    // 管理页与模板库
    await plugin.getByTestId('habits-tab-manage').click();
    await expect(plugin.getByTestId('habits-manage')).toBeVisible();
    await expect(plugin.getByTestId('habits-template-reading')).toBeVisible();

    // 新建一个时长习惯
    await plugin.getByTestId('habits-new').click();
    await expect(plugin.getByTestId('habit-editor')).toBeVisible();
    await plugin.getByTestId('habit-editor-name').fill('拉伸');
    await plugin
      .getByTestId('habit-editor-goal')
      .selectOption('duration');
    await plugin.getByTestId('habit-editor-amount').fill('15');
    await plugin.getByTestId('habit-editor-save').click();
    await expect(plugin.getByTestId('habit-editor')).toBeHidden();

    const rows = plugin.locator('.hv-manage-list li');
    const stretchRow = rows.filter({ hasText: '拉伸' });
    await expect(stretchRow).toHaveCount(1);
    await expect(stretchRow).toContainText('每天');
    await expect(stretchRow).toContainText('15 分钟');

    // 模板预填并保存
    await plugin.getByTestId('habits-template-reading').click();
    await expect(plugin.getByTestId('habit-editor-name')).toHaveValue('阅读');
    await plugin.getByTestId('habit-editor-save').click();
    const readingRow = rows.filter({ hasText: '阅读' });
    await expect(readingRow).toHaveCount(1);

    // 新建分组并分配
    await plugin.getByTestId('habits-group-name').fill('训练');
    await plugin.getByTestId('habits-group-add').click();
    const groupChip = plugin
      .locator('.hv-group-list > span')
      .filter({ hasText: '训练' });
    await expect(groupChip).toBeVisible();
    await stretchRow.locator('[data-testid^="habit-edit-"]').click();
    await plugin.getByTestId('habit-editor-group').selectOption({
      label: '训练',
    });
    await plugin.getByTestId('habit-editor-save').click();
    await expect(stretchRow).toContainText('训练');

    // 删除分组后撤销，成员归属恢复
    await groupChip.locator('[data-testid^="habits-group-delete-"]').click();
    await expect(groupChip).toBeHidden();
    await plugin.getByTestId('habits-toast-undo').click();
    await expect(groupChip).toBeVisible();
    await expect(stretchRow).toContainText('训练');

    // 上移排序
    await stretchRow.locator('[data-testid^="habit-move-up-"]').click();
    await expect(rows.nth(1)).toContainText('拉伸');

    // 停用与恢复
    await readingRow.locator('[data-testid^="habit-archive-"]').click();
    await expect(readingRow).toHaveClass(/archived/);
    await readingRow.locator('[data-testid^="habit-archive-"]').click();
    await expect(readingRow).not.toHaveClass(/archived/);

    // 今日页完成两个习惯（含恢复日志的删除撤销）
    await plugin.getByTestId('habits-tab-today').click();
    const sleepCard = plugin.locator('.hv-card').filter({ hasText: '早睡' });
    await sleepCard.locator('[data-testid^="habit-toggle-"]').click();
    await expect(plugin.getByTestId('habits-finished')).toContainText('早睡');

    const stretchCard = plugin.locator('.hv-card').filter({ hasText: '拉伸' });
    await stretchCard.locator('[data-testid^="habit-log-"]').click();
    await expect(plugin.getByTestId('habits-value-dialog')).toBeVisible();
    await plugin.getByTestId('habits-value-input').fill('15');
    await plugin.getByTestId('habits-value-save').click();
    await expect(plugin.getByTestId('habits-finished')).toContainText('拉伸');

    // 删除习惯后撤销，习惯与当日日志一起恢复
    await plugin.getByTestId('habits-tab-manage').click();
    const sleepRow = rows.filter({ hasText: '早睡' });
    await sleepRow.locator('[data-testid^="habit-delete-"]').click();
    await sleepRow
      .locator('[data-testid^="habit-delete-confirm-"]')
      .click();
    await expect(sleepRow).toHaveCount(0);
    await expect(plugin.getByTestId('habits-toast')).toContainText(
      '已删除「早睡」',
    );
    await plugin.getByTestId('habits-toast-undo').click();
    await expect(sleepRow).toHaveCount(1);

    await plugin.getByTestId('habits-tab-today').click();
    await expect(plugin.getByTestId('habits-finished')).toContainText('早睡');
    await expect(plugin.getByTestId('habits-finished')).toContainText('拉伸');
    await expect(plugin.getByTestId('habits-pending')).toContainText('阅读');
  } finally {
    await app.close();
  }
});
