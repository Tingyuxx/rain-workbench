import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchWorkbench } from './launch';

test.setTimeout(120_000);

function backupDirs(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.startsWith('workbench-'))
    .sort();
}

test('backup: manual backup writes a folder with manifest and keeps manual copies', async () => {
  const profileDir = path.resolve('test-results/e2e-backup-profile');
  const backupDir = path.resolve('test-results/e2e-backup-store');
  fs.rmSync(profileDir, { recursive: true, force: true });
  fs.rmSync(backupDir, { recursive: true, force: true });

  const app = await launchWorkbench(profileDir, {
    WORKBENCH_BACKUP_DIR: backupDir,
    // 本 spec 只测手动备份；把每日自动备份推迟到测试结束之后
    WORKBENCH_BACKUP_AUTO_DELAY_MS: '600000',
  });

  try {
    const window = await app.firstWindow();
    window.setDefaultTimeout(20_000);
    await window.getByTestId('nav-settings').click();

    await expect(window.getByTestId('backup-card')).toBeVisible();
    await expect(window.getByTestId('backup-status')).toHaveText('尚未备份');
    await expect(window.getByTestId('backup-target-path')).toHaveText(
      backupDir,
    );

    await window.getByTestId('backup-create').click();
    await expect(window.getByTestId('backup-status')).toHaveText('已备份', {
      timeout: 30_000,
    });
    await expect(window.getByTestId('backup-last')).toContainText('上次成功');
    await expect(window.getByTestId('backup-list')).toBeVisible();
    await expect(window.getByTestId('backup-create')).toBeEnabled();

    const first = backupDirs(backupDir);
    expect(first).toHaveLength(1);

    const backupPath = path.join(backupDir, first[0]);
    const manifest = JSON.parse(
      fs.readFileSync(path.join(backupPath, 'manifest.json'), 'utf8'),
    ) as {
      format: number;
      kind: string;
      databases: Array<{ path: string; integrity: string }>;
      files: unknown[];
      totalBytes: number;
    };
    expect(manifest.format).toBe(1);
    expect(manifest.kind).toBe('manual');
    expect(manifest.totalBytes).toBeGreaterThan(0);
    expect(Array.isArray(manifest.files)).toBe(true);
    // 共享存储库总是存在，必然被快照
    const dbPaths = manifest.databases.map((db) => db.path);
    expect(dbPaths).toContain('data/_shared/storage.db');
    for (const db of manifest.databases) {
      expect(db.integrity).toBe('ok');
    }
    expect(
      fs.existsSync(
        path.join(backupPath, 'db', 'data', '_shared', 'storage.db'),
      ),
    ).toBe(true);

    // 体检：校验刚生成的备份
    await window.getByTestId('backup-verify-0').click();
    await expect(window.getByText('校验通过')).toBeVisible({
      timeout: 20_000,
    });

    // 第二份手动备份：manual 永久保留，不会互相清理
    await window.getByTestId('backup-create').click();
    await expect
      .poll(() => backupDirs(backupDir).length, { timeout: 30_000 })
      .toBe(2);
  } finally {
    await app.close();
  }
});
