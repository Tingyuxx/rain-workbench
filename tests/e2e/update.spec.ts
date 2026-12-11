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

    // 退出时安装与立即安装都可用
    await window.getByTestId('update-install-quit').click();
    await expect(window.getByTestId('update-status')).toHaveText(
      '将在退出应用时安装更新',
    );

    // 下载并发段数可调，备用镜像可填写
    await expect(window.getByTestId('update-segments')).toHaveValue('4');
    await window.getByTestId('update-segments').selectOption('2');
    await expect(window.getByTestId('update-segments')).toHaveValue('2');
    await expect(window.getByTestId('update-mirror')).toBeVisible();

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
    await expect(window.getByTestId('update-segments')).toHaveValue('2');
    await expect(window.getByTestId('update-status')).toHaveText(
      '尚未检查更新',
    );
  } finally {
    await app.close();
  }
});

test('download can be paused, resumed and cancelled', async () => {
  const profileDir = path.resolve('test-results/e2e-update-pause-profile');
  fs.rmSync(profileDir, { recursive: true, force: true });

  const app = await launchWorkbench(profileDir, {
    WORKBENCH_UPDATE_E2E: '1',
    WORKBENCH_UPDATE_E2E_SCENARIO: 'slow',
  });

  try {
    const window = await app.firstWindow();
    window.setDefaultTimeout(15_000);
    await window.waitForTimeout(600);
    await window.getByTestId('nav-settings').click();
    await window.getByTestId('update-check').click();
    await expect(window.getByTestId('update-status')).toHaveText(
      '发现新版本 v2026.12.11.9',
    );

    // 取消下载回到可下载状态
    await window.getByTestId('update-download').click();
    await expect(window.getByTestId('update-cancel-download')).toBeVisible();
    await window.getByTestId('update-cancel-download').click();
    await expect(window.getByTestId('update-status')).toHaveText(
      '发现新版本 v2026.12.11.9',
    );
    await expect(window.getByTestId('update-download')).toBeVisible();

    // 暂停后保留进度，继续下载直到完成
    await window.getByTestId('update-download').click();
    await expect(window.getByTestId('update-pause')).toBeVisible();
    await window.getByTestId('update-pause').click();
    await expect(window.getByTestId('update-status')).toHaveText('下载已暂停');
    await expect(window.getByTestId('update-resume')).toBeVisible();

    await window.getByTestId('update-resume').click();
    await expect(window.getByTestId('update-status')).toContainText(
      '正在下载更新',
    );
    await expect(window.getByTestId('update-install')).toBeVisible({
      timeout: 20_000,
    });
    await expect(window.getByTestId('update-status')).toHaveText(
      '下载完成，点击「重启并安装」',
    );
  } finally {
    await app.close();
  }
});

test('update failure is visible and retryable', async () => {
  const profileDir = path.resolve('test-results/e2e-update-error-profile');
  fs.rmSync(profileDir, { recursive: true, force: true });

  const app = await launchWorkbench(profileDir, {
    WORKBENCH_UPDATE_E2E: '1',
    WORKBENCH_UPDATE_E2E_SCENARIO: 'error',
  });

  try {
    const window = await app.firstWindow();
    window.setDefaultTimeout(15_000);
    await window.waitForTimeout(600);
    await window.getByTestId('nav-settings').click();
    await window.getByTestId('update-check').click();
    await expect(window.getByTestId('update-status')).toContainText(
      '更新失败',
    );
    await expect(window.getByTestId('update-check')).toBeEnabled();
  } finally {
    await app.close();
  }
});

test('updated banner links to the current release notes', async () => {
  const profileDir = path.resolve('test-results/e2e-update-upgraded-profile');
  fs.rmSync(profileDir, { recursive: true, force: true });
  const settingsDir = path.join(profileDir, 'data', 'update');
  fs.mkdirSync(settingsDir, { recursive: true });
  fs.writeFileSync(
    path.join(settingsDir, 'settings.json'),
    JSON.stringify({ lastRunVersion: 'v2026.12.10.2' }),
    'utf8',
  );

  const app = await launchWorkbench(profileDir, {
    WORKBENCH_UPDATE_E2E: '1',
  });

  try {
    const window = await app.firstWindow();
    window.setDefaultTimeout(15_000);
    await window.waitForTimeout(600);
    await expect(window.getByTestId('updated-banner')).toContainText(
      '已更新到',
    );
    await expect(window.getByTestId('updated-banner-release')).toBeVisible();
    await window.getByTestId('updated-banner-close').click();
    await expect(window.getByTestId('updated-banner')).toHaveCount(0);
  } finally {
    await app.close();
  }
});
