import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchWorkbench } from './launch';

test.setTimeout(150_000);

test('backup manage: preview, delete, run log and selective restore', async () => {
  const profileDir = path.resolve('test-results/e2e-manage-profile');
  const backupDir = path.resolve('test-results/e2e-manage-store');
  fs.rmSync(profileDir, { recursive: true, force: true });
  fs.rmSync(backupDir, { recursive: true, force: true });

  const noteFile = path.join(
    profileDir,
    'data',
    'notes-store',
    'notes',
    'e2e-keep.md',
  );
  fs.mkdirSync(path.dirname(noteFile), { recursive: true });
  fs.writeFileSync(noteFile, 'backup-notes', 'utf8');
  const aiFile = path.join(
    profileDir,
    'data',
    'ai-core',
    'sessions',
    'keep.txt',
  );
  fs.mkdirSync(path.dirname(aiFile), { recursive: true });
  fs.writeFileSync(aiFile, 'backup-ai', 'utf8');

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

    // 变更预览：首次备份全部为新增
    await window.getByTestId('backup-preview').click();
    await expect(window.getByTestId('backup-preview-panel')).toBeVisible();
    await expect(window.getByTestId('backup-preview-panel')).toContainText(
      '新增',
    );
    await window.getByTestId('backup-preview-cancel').click();
    await expect(window.getByTestId('backup-preview-panel')).toHaveCount(0);

    // 通过预览面板开始第一份备份，再直接创建第二份
    await window.getByTestId('backup-preview').click();
    await window.getByTestId('backup-preview-start').click();
    await expect(window.getByTestId('backup-status')).toHaveText('已备份', {
      timeout: 30_000,
    });
    await window.getByTestId('backup-create').click();
    await expect(window.getByTestId('backup-item')).toHaveCount(2, {
      timeout: 30_000,
    });

    // 删除最新一份：强提醒 + 移入隔离区
    await window.getByTestId('backup-delete-0').click();
    await expect(window.getByTestId('backup-delete-warning')).toContainText(
      '最近一次成功备份',
    );
    await window.getByTestId('backup-delete-confirm').click();
    await expect(window.getByTestId('backup-item')).toHaveCount(1, {
      timeout: 20_000,
    });
    expect(fs.readdirSync(path.join(backupDir, '.workbench-trash'))).toHaveLength(
      1,
    );

    // 运行记录与占用
    await window.getByTestId('backup-runlog-toggle').click();
    await expect(window.getByTestId('backup-runlog-list')).toBeVisible();
    await expect(window.getByTestId('backup-runlog-list')).toContainText(
      '成功',
    );
    await expect(window.getByTestId('backup-storage')).toContainText('共 1 份');

    // 改动笔记、AI 会话与一个根文件，随后只恢复笔记模块
    fs.writeFileSync(noteFile, 'changed-notes', 'utf8');
    fs.writeFileSync(aiFile, 'changed-ai', 'utf8');
    const rootMarker = path.join(profileDir, 'e2e-root-marker.txt');
    fs.writeFileSync(rootMarker, 'changed-root', 'utf8');

    await window.getByTestId('backup-restore-0').click();
    await window.getByTestId('backup-restore-mode-partial').click();
    await expect(
      window.getByTestId('backup-restore-module-notes'),
    ).toBeChecked();
    const aiCheckbox = window.getByTestId('backup-restore-module-ai');
    if (await aiCheckbox.isVisible().catch(() => false)) {
      await aiCheckbox.uncheck();
    }
    await window.getByTestId('backup-restore-confirm').click();
    await expect(window.getByTestId('backup-restore-notice')).toContainText(
      '重启',
    );
    await app.close();

    // 重启后只恢复笔记，根文件保持当前内容
    app = await launch();
    window = await app.firstWindow();
    window.setDefaultTimeout(20_000);
    await expect
      .poll(() => fs.readFileSync(noteFile, 'utf8'), { timeout: 20_000 })
      .toBe('backup-notes');
    expect(fs.readFileSync(aiFile, 'utf8')).toBe('changed-ai');
    expect(fs.readFileSync(rootMarker, 'utf8')).toBe('changed-root');
    expect(
      fs.existsSync(path.join(profileDir, '.restore-pending.json')),
    ).toBe(false);
  } finally {
    await app.close();
  }
});
