import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchWorkbench } from './launch';

test.setTimeout(90_000);

test('backup: dashboard shows totals and charts after a backup', async () => {
  const profileDir = path.resolve('test-results/e2e-dashboard-profile');
  const backupDir = path.resolve('test-results/e2e-dashboard-store');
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
    await window.getByTestId('backup-create').click();
    await expect(window.getByTestId('backup-status')).toHaveText('已备份', {
      timeout: 30_000,
    });

    await window.getByTestId('nav-backup').click();
    await expect(window.getByTestId('backup-dashboard')).toBeVisible();
    await expect(window.getByTestId('backup-dashboard-success')).toHaveText(
      '1',
    );
    await expect(window.getByTestId('backup-dashboard-failure')).toHaveText(
      '0',
    );
    await expect(
      window.getByTestId('backup-dashboard-growth-text'),
    ).toBeVisible();
    await expect(
      window
        .getByTestId('backup-dashboard-trend')
        .getByRole('application'),
    ).toBeVisible();
  } finally {
    await app.close();
  }
});
