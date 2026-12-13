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

test('backup: restore replaces data after a restart', async () => {
  const profileDir = path.resolve('test-results/e2e-restore-profile');
  const backupDir = path.resolve('test-results/e2e-restore-store');
  fs.rmSync(profileDir, { recursive: true, force: true });
  fs.rmSync(backupDir, { recursive: true, force: true });

  // 一个会被纳入备份的普通数据文件，内容 A
  const markerFile = path.join(profileDir, 'data', 'e2e-restore-marker.txt');
  fs.mkdirSync(path.dirname(markerFile), { recursive: true });
  fs.writeFileSync(markerFile, 'A', 'utf8');

  const launch = () =>
    launchWorkbench(profileDir, {
      WORKBENCH_BACKUP_DIR: backupDir,
      WORKBENCH_BACKUP_AUTO_DELAY_MS: '600000',
    });

  let app = await launch();

  try {
    let window = await app.firstWindow();
    window.setDefaultTimeout(20_000);
    await window.getByTestId('nav-settings').click();

    // 备份当前数据（含 marker A）
    await window.getByTestId('backup-create').click();
    await expect(window.getByTestId('backup-status')).toHaveText('已备份', {
      timeout: 30_000,
    });
    expect(backupDirs(backupDir)).toHaveLength(1);

    // 把数据改成 B
    fs.writeFileSync(markerFile, 'B', 'utf8');

    // 恢复前差异预览：marker 由 A 改成 B，应显示为「修改」
    await window.getByTestId('backup-restore-0').click();
    await window.getByTestId('backup-restore-diff').waitFor();
    await expect(
      window.getByTestId('backup-restore-diff-summary'),
    ).toContainText('修改');
    await expect(
      window
        .getByTestId('backup-restore-diff')
        .locator('.backup-diff-row', { hasText: 'e2e-restore-marker.txt' }),
    ).toContainText('修改');

    // 触发恢复：E2E 只写标记，不自动重启
    await window.getByTestId('backup-restore-confirm').click();
    await expect(
      window.getByTestId('backup-restore-notice'),
    ).toContainText('重启');
    await app.close();

    // 模拟重启：启动前完成恢复，数据回到 A
    app = await launch();
    window = await app.firstWindow();
    window.setDefaultTimeout(20_000);
    await expect
      .poll(() => fs.readFileSync(markerFile, 'utf8'), { timeout: 20_000 })
      .toBe('A');
    // 恢复标记已清除，安全副本保留一份
    expect(
      fs.existsSync(path.join(profileDir, '.restore-pending.json')),
    ).toBe(false);
    const safety = fs
      .readdirSync(profileDir)
      .filter((name) => name.startsWith('data.restore-backup-'));
    expect(safety).toHaveLength(1);
  } finally {
    await app.close();
  }
});
