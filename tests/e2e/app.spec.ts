import fs from 'node:fs';
import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

test('Fluent UI: sidebar, plugin workspace, settings and update panel', async () => {
  const profileDir = path.resolve('test-results/e2e-profile');
  fs.rmSync(profileDir, { recursive: true, force: true });

  const app = await electron.launch({
    args: ['.'],
    env: {
      ...process.env,
      WORKBENCH_PROFILE_DIR: profileDir,
    } as Record<string, string>,
  });

  try {
    const window = await app.firstWindow();

    await expect(window).toHaveTitle('听雨工作台');
    await expect(window.getByTestId('window-controls')).toBeVisible();
    await expect(window.getByTestId('nav-workbench')).toBeVisible();

    await expect(window.getByTestId('workbench-home')).toBeVisible();
    await expect(window.getByTestId('quick-plugin-demo')).toBeVisible();
    await window.getByTestId('quick-plugin-demo').click();

    await expect(window.getByTestId('plugin-workspace')).toBeVisible();
    const plugin = window.frameLocator('iframe.plugin-frame');
    await plugin.getByRole('button', { name: '经宿主调用 app.ping' }).click();
    await expect(plugin.locator('#output')).toContainText('"pong": true');
    await expect(plugin.locator('#output')).toContainText('来自 bundle');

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

    await expect(window.getByTestId('bundle-example-ping')).toBeVisible();
    await expect(window.getByTestId('bundle-example-shared')).toBeVisible();
    await expect(window.getByTestId('plugin-ping')).toBeVisible();
    await expect(window.getByTestId('plugin-greeter')).toBeVisible();
    await expect(window.getByTestId('plugin-demo')).toBeVisible();
    await expect(window.getByTestId('plugin-echo-worker')).toBeVisible();

    await window.getByTestId('plugin-ping').getByRole('checkbox').uncheck();
    await expect(window.getByText('已保存，重启后生效')).toBeVisible();

    const patch = fs.readFileSync(
      path.join(profileDir, 'workbench.patch.yml'),
      'utf8',
    );
    expect(patch).toContain('disabled: true');

    await window.getByTestId('dev-tools').locator('summary').click();

    await window.getByRole('button', { name: '调用 app.ping' }).click();
    await expect(window.locator('.dev-result')).toContainText('"pong": true');
    await expect(window.locator('.dev-result')).toContainText('来自 bundle');

    await window.getByRole('button', { name: '调用 app.greet' }).click();
    await expect(window.locator('.dev-result')).toContainText('"from": "greeter"');

    await window.getByRole('button', { name: '调用 worker.echo' }).click();
    await expect(window.locator('.dev-result')).toContainText('"pid"');
    const firstPid = (
      JSON.parse(await window.locator('.dev-result').innerText()) as {
        result?: { pid?: number };
      }
    ).result?.pid;

    await window.getByRole('button', { name: '让 worker 崩溃' }).click();
    await window.waitForTimeout(2000);
    await window.getByRole('button', { name: '调用 worker.echo' }).click();
    await expect(window.locator('.dev-result')).toContainText('"pid"');
    const secondPid = (
      JSON.parse(await window.locator('.dev-result').innerText()) as {
        result?: { pid?: number };
      }
    ).result?.pid;

    expect(secondPid).not.toBe(firstPid);
  } finally {
    await app.close();
  }
});
