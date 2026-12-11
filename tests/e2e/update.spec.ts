import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchWorkbench } from './launch';

test.setTimeout(120_000);

test('update experience: check, notes, snooze, skip, auto download and install', async () => {
  const profileDir = path.resolve('test-results/e2e-update-profile');
  fs.rmSync(profileDir, { recursive: true, force: true });

  const launch = () =>
    launchWorkbench(profileDir, { WORKBENCH_UPDATE_E2E: '1' });

  let app = await launch();

  try {
    let window = await app.firstWindow();
    window.setDefaultTimeout(15_000);
    await window.waitForTimeout(600);
    await window.getByTestId('nav-settings').click();

    await expect(window.getByTestId('update-version')).toHaveText(
      /^v\d{4}\.\d{2}\.\d{2}\.\d+$/,
    );
    await expect(window.getByTestId('update-status')).toHaveText(
      '尚未检查更新',
    );
    await expect(window.getByLabel('自动检查更新')).toBeChecked();
    await expect(window.getByLabel('自动下载更新')).not.toBeChecked();

    // 检查更新：版本、说明、大小与操作
    await window.getByTestId('update-check').click();
    await expect(window.getByTestId('update-status')).toHaveText(
      '发现新版本 v2026.12.11.9',
    );
    await expect(window.getByTestId('update-meta')).toContainText(
      'v2026.12.11.9',
    );
    await expect(window.getByTestId('update-meta')).toContainText('安装包');
    await expect(window.getByTestId('update-notes')).toContainText(
      '更新体验测试说明',
    );
    await expect(window.getByTestId('update-release')).toBeVisible();

    // 全局横幅可直达设置
    await window.getByTestId('nav-workbench').click();
    await expect(window.getByTestId('update-banner')).toBeVisible();
    await window.getByTestId('update-banner-open').click();
    await expect(window.getByTestId('update-check')).toBeVisible();

    // 稍后提醒；手动检查仍可看到
    await window.getByTestId('update-snooze').click();
    await expect(window.getByTestId('update-status')).toContainText(
      '已稍后提醒',
    );
    await window.getByTestId('update-check').click();
    await expect(window.getByTestId('update-status')).toHaveText(
      '发现新版本 v2026.12.11.9',
    );

    // 跳过版本与取消跳过
    await window.getByTestId('update-skip').click();
    await expect(window.getByTestId('update-status')).toContainText('已跳过');
    await window.getByTestId('update-unskip').click();
    await expect(window.getByTestId('update-status')).toHaveText(
      '发现新版本 v2026.12.11.9',
    );

    // 自动下载：开启后当前可用版本会立即下载到可安装状态
    await window.getByLabel('自动下载更新').check();
    await expect(window.getByLabel('自动下载更新')).toBeChecked();
    await expect(window.getByTestId('update-install')).toBeVisible();
    await expect(window.getByTestId('update-status')).toHaveText(
      '下载完成，点击「重启并安装」',
    );

    // 安装需二次确认，且假 updater 不会真的退出
    await window.getByTestId('update-install').click();
    await expect(window.getByTestId('update-install-confirm')).toBeVisible();
    await window.getByTestId('update-install-confirm').click();
    await expect(window.getByTestId('update-status')).toHaveText(
      '正在重启并安装…',
    );

    // 偏好跨重启保留
    await app.close();
    app = await launch();
    window = await app.firstWindow();
    window.setDefaultTimeout(15_000);
    await window.waitForTimeout(600);
    await window.getByTestId('nav-settings').click();
    await expect(window.getByLabel('自动下载更新')).toBeChecked();
    await expect(window.getByTestId('update-status')).toHaveText(
      '尚未检查更新',
    );
  } finally {
    await app.close();
  }
});
