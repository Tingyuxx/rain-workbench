import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchWorkbench } from './launch';

test.setTimeout(120_000);

test('backup ops: health panel, drill, cleanup preview and restore version hint', async () => {
  const profileDir = path.resolve('test-results/e2e-backup-ops-profile');
  const backupDir = path.resolve('test-results/e2e-backup-ops-store');
  fs.rmSync(profileDir, { recursive: true, force: true });
  fs.rmSync(backupDir, { recursive: true, force: true });

  const app = await launchWorkbench(profileDir, {
    WORKBENCH_BACKUP_DIR: backupDir,
    WORKBENCH_BACKUP_AUTO_DELAY_MS: '600000',
  });

  try {
    const window = await app.firstWindow();
    window.setDefaultTimeout(20_000);
    await window.getByTestId('nav-settings').click();

    await expect(window.getByTestId('backup-health')).toBeVisible();
    await expect(window.getByTestId('backup-health-state')).toHaveText(
      '从未备份',
    );
    await expect(window.getByTestId('backup-health-next')).toContainText(
      '今天启动后',
    );
    await expect(window.getByTestId('backup-health-verify')).toContainText(
      '尚未校验',
    );
    await expect(window.getByTestId('backup-health-drill')).toContainText(
      '尚未演练',
    );

    await window.getByTestId('backup-create').click();
    await expect(window.getByTestId('backup-status')).toHaveText('已备份', {
      timeout: 30_000,
    });
    await expect(window.getByTestId('backup-health-state')).toHaveText('正常');
    await expect(window.getByTestId('backup-item').first()).toContainText(
      '来自 v',
    );

    await window.getByTestId('backup-verify-0').click();
    await expect(window.getByText('校验通过')).toBeVisible({
      timeout: 20_000,
    });
    await expect(window.getByTestId('backup-health-verify')).toContainText(
      '通过',
    );

    await window.getByTestId('backup-drill').click();
    await expect(window.getByTestId('backup-health-drill')).toContainText(
      '通过',
      { timeout: 60_000 },
    );
    await expect(window.getByTestId('backup-drill')).toBeEnabled();

    await window.getByTestId('backup-cleanup-preview').click();
    await expect(window.getByTestId('backup-cleanup-panel')).toBeVisible();
    await expect(window.getByTestId('backup-cleanup-empty')).toContainText(
      '不会删除任何备份',
    );
    expect(fs.existsSync(path.join(backupDir, '.workbench-trash'))).toBe(false);

    await window.getByTestId('backup-restore-0').click();
    await expect(window.getByTestId('backup-restore-version')).toContainText(
      '此备份创建于 v',
    );
    await window.getByText('取消', { exact: true }).click();
    await expect(window.getByTestId('backup-restore-version')).toHaveCount(0);
  } finally {
    await app.close();
  }
});
