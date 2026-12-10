import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchWorkbench } from './launch';

test('Fluent UI: sidebar, plugin workspace, settings and update panel', async () => {
  const profileDir = path.resolve('test-results/e2e-profile');
  fs.rmSync(profileDir, { recursive: true, force: true });

  const app = await launchWorkbench(profileDir);

  try {
    const window = await app.firstWindow();

    // E2E 模式窗口应位于屏幕外，避免运行时弹窗打扰用户
    const bounds = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.getBounds(),
    );
    expect(bounds?.x).toBeLessThan(-1000);

    await expect(window).toHaveTitle('听雨工作台');
    await expect(window.getByTestId('window-controls')).toBeVisible();
    await expect(window.getByTestId('nav-workbench')).toBeVisible();

    await expect(window.getByTestId('workbench-home')).toBeVisible();
    await expect(window.getByTestId('workbench-today')).toBeVisible();
    await expect(window.getByText('今日任务')).toBeVisible();
    await expect(window.getByTestId('nav-plugin-notes-ui')).toBeVisible();
    // 侧边栏插件入口固定顺序，不受 bundle 目录名影响
    const navOrder = await window
      .locator('.sidebar-nav .nav-item')
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute('data-testid')),
      );
    expect(navOrder).toEqual([
      'nav-workbench',
      'nav-ai',
      'nav-plugin-notes-ui',
      'nav-plugin-media-images',
      'nav-plugin-media-videos',
      'nav-plugin-navigation-ui',
      'nav-plugin-habits-ui',
      'nav-plugin-finance-ui',
      'nav-settings',
    ]);
    await window.getByTestId('nav-plugin-notes-ui').click();

    await expect(window.getByTestId('plugin-workspace')).toBeVisible();
    await expect(window.locator('iframe.plugin-frame')).toBeVisible();

    await window.getByTestId('nav-settings').click();
    await expect(window.getByTestId('update-version')).toHaveText(
      /^v\d{4}\.\d{2}\.\d{2}\.\d+$/,
    );
    await expect(window.getByTestId('update-status')).toHaveText(
      '开发环境不检查更新',
    );
    await window.getByTestId('update-check').click();
    await expect(window.getByTestId('update-status')).toHaveText(
      '开发环境不检查更新',
    );

    await expect(window.getByTestId('bundle-notes')).toBeVisible();
    await expect(window.getByTestId('bundle-media')).toBeVisible();
    await expect(window.getByTestId('bundle-navigation')).toBeVisible();
    await expect(window.getByTestId('bundle-finance')).toBeVisible();
    await expect(window.getByTestId('plugin-notes-store')).toBeVisible();
    await expect(window.getByTestId('plugin-notes-ui')).toBeVisible();
    await expect(window.getByTestId('plugin-media-store')).toBeVisible();
    await expect(window.getByTestId('plugin-finance-store')).toBeVisible();

    await expect(window.getByTestId('bundle-ai')).toBeVisible();
    await expect(window.getByTestId('plugin-ai-core')).toBeVisible();
    await expect(window.getByTestId('ai-base-url')).toBeVisible();
    await window
      .getByTestId('ai-base-url')
      .fill('https://api.example.com/v1');
    await window.getByTestId('ai-save').click();
    await expect(window.getByTestId('ai-notice')).toHaveText('已保存');

    await window
      .getByTestId('plugin-media-store')
      .getByRole('checkbox')
      .uncheck();
    await expect(window.getByText('已保存，重启后生效')).toBeVisible();

    const patch = fs.readFileSync(
      path.join(profileDir, 'workbench.patch.yml'),
      'utf8',
    );
    expect(patch).toContain('disabled: true');
  } finally {
    await app.close();
  }
});
