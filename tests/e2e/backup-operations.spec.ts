import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchWorkbench } from './launch';

test.setTimeout(90_000);

test('backup: deleting a note creates an operation snapshot', async () => {
  const profileDir = path.resolve('test-results/e2e-ops-profile');
  const backupDir = path.resolve('test-results/e2e-ops-backups');
  fs.rmSync(profileDir, { recursive: true, force: true });
  fs.rmSync(backupDir, { recursive: true, force: true });

  const app = await launchWorkbench(profileDir, {
    WORKBENCH_BACKUP_DIR: backupDir,
    WORKBENCH_BACKUP_AUTO_DELAY_MS: '600000',
  });

  try {
    const window = await app.firstWindow();
    window.setDefaultTimeout(20_000);

    await window.getByTestId('nav-plugin-notes-ui').click();
    const plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('notes-app')).toBeVisible();

    await plugin.getByTestId('notes-new').click();
    await expect(plugin.locator('[data-testid^="note-item-"]')).toHaveCount(1);
    await plugin.getByTestId('notes-title').fill('操作快照用例');
    const editor = plugin.locator(
      '[data-testid=notes-editor] [contenteditable=true]',
    );
    await editor.click();
    await editor.type('删除前应自动快照');
    await expect(plugin.getByTestId('notes-save-status')).toHaveText('已保存');

    await plugin.getByTestId('notes-delete').click();
    await plugin.getByTestId('notes-delete-confirm').click();
    await expect(plugin.locator('[data-testid^="note-item-"]')).toHaveCount(0);

    await window.getByTestId('nav-settings').click();
    await expect(window.getByTestId('backup-operations')).toBeVisible();
    await expect(window.getByTestId('backup-operation-0')).toContainText(
      '删除笔记',
    );
  } finally {
    await app.close();
  }
});
