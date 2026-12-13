import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchWorkbench } from './launch';

test.setTimeout(120_000);

test('backup: export and import a whole-backup zip', async () => {
  const profileDir = path.resolve('test-results/e2e-package-profile');
  const backupDir = path.resolve('test-results/e2e-package-store');
  const outDir = path.resolve('test-results/e2e-package-out');
  const zipPath = path.join(outDir, 'pkg.zip');
  fs.rmSync(profileDir, { recursive: true, force: true });
  fs.rmSync(backupDir, { recursive: true, force: true });
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const app = await launchWorkbench(profileDir, {
    WORKBENCH_BACKUP_DIR: backupDir,
    WORKBENCH_BACKUP_AUTO_DELAY_MS: '600000',
    WORKBENCH_PACKAGE_EXPORT_PATH: zipPath,
    WORKBENCH_PACKAGE_IMPORT_PATH: zipPath,
  });

  try {
    const window = await app.firstWindow();
    window.setDefaultTimeout(20_000);
    await window.getByTestId('nav-settings').click();

    await window.getByTestId('backup-create').click();
    await expect(window.getByTestId('backup-status')).toHaveText('已备份', {
      timeout: 30_000,
    });
    await expect(window.getByTestId('backup-item')).toHaveCount(1);

    await window.getByTestId('backup-export-0').click();
    await expect
      .poll(() => fs.existsSync(zipPath), { timeout: 30_000 })
      .toBe(true);
    expect(fs.statSync(zipPath).size).toBeGreaterThan(0);

    await window.getByTestId('backup-delete-0').click();
    await window.getByTestId('backup-delete-confirm').click();
    await expect(window.getByTestId('backup-item')).toHaveCount(0);

    await window.getByTestId('backup-import').click();
    await expect(window.getByTestId('backup-item')).toHaveCount(1, {
      timeout: 30_000,
    });
    await expect(window.getByTestId('backup-package-notice')).toContainText(
      '已导入',
    );
  } finally {
    await app.close();
  }
});
