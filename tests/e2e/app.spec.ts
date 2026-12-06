import { _electron as electron, expect, test } from '@playwright/test';

test('M0.5 vertical slice: renderer -> main -> host -> plugin', async () => {
  const app = await electron.launch({ args: ['.'] });

  try {
    const window = await app.firstWindow();

    await expect(window).toHaveTitle('听雨工作台');

    await window.getByRole('button', { name: '调用 app.ping' }).click();
    await expect(window.locator('.result')).toContainText('"pong": true');
    await expect(window.locator('.result')).toContainText('来自 bundle');

    const plugin = window.frameLocator('iframe.plugin-frame');
    await plugin.getByRole('button', { name: '经宿主调用 app.ping' }).click();
    await expect(plugin.locator('#output')).toContainText('"pong": true');
    await expect(plugin.locator('#output')).toContainText('来自 bundle');
  } finally {
    await app.close();
  }
});
