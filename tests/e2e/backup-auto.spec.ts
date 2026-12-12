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

function manifestKind(dir: string, name: string): string {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(dir, name, 'manifest.json'), 'utf8'),
  ) as { kind: string };
  return manifest.kind;
}

test('backup: daily auto backup runs once per day and respects the toggle', async () => {
  const profileDir = path.resolve('test-results/e2e-backup-auto-profile');
  const backupDir = path.resolve('test-results/e2e-backup-auto-store');
  fs.rmSync(profileDir, { recursive: true, force: true });
  fs.rmSync(backupDir, { recursive: true, force: true });

  const launch = () =>
    launchWorkbench(profileDir, {
      WORKBENCH_BACKUP_DIR: backupDir,
      WORKBENCH_BACKUP_AUTO_DELAY_MS: '0',
    });

  let app = await launch();

  try {
    let window = await app.firstWindow();
    window.setDefaultTimeout(20_000);
    await window.getByTestId('nav-settings').click();

    // 启动后立即自动备份；状态经主进程推送刷新到界面
    await expect(window.getByTestId('backup-status')).toHaveText('已备份', {
      timeout: 30_000,
    });
    const dirs = backupDirs(backupDir);
    expect(dirs).toHaveLength(1);
    expect(manifestKind(backupDir, dirs[0])).toBe('auto');

    // 同一天重启：lastAutoDate 去重，不再新增
    await app.close();
    app = await launch();
    window = await app.firstWindow();
    window.setDefaultTimeout(20_000);
    await window.getByTestId('nav-settings').click();
    await expect(window.getByTestId('backup-status')).toHaveText('已备份', {
      timeout: 20_000,
    });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(backupDirs(backupDir)).toHaveLength(1);

    // 关闭每日自动备份
    await window.getByLabel('每日自动备份').click();
    await expect(window.getByLabel('每日自动备份')).not.toBeChecked();
    await app.close();

    // 清空 lastAutoDate，验证 enabled=false 时即使到期也不备份
    const settingsFile = path.join(
      profileDir,
      'data',
      'backup',
      'settings.json',
    );
    const settings = JSON.parse(
      fs.readFileSync(settingsFile, 'utf8'),
    ) as Record<string, unknown>;
    fs.writeFileSync(
      settingsFile,
      JSON.stringify({ ...settings, lastAutoDate: null }),
      'utf8',
    );

    app = await launch();
    window = await app.firstWindow();
    window.setDefaultTimeout(20_000);
    await window.getByTestId('nav-settings').click();
    await expect(window.getByLabel('每日自动备份')).not.toBeChecked();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(backupDirs(backupDir)).toHaveLength(1);
  } finally {
    await app.close();
  }
});
