import fs from 'node:fs';
import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

test.setTimeout(60_000);

test('notes: iframe stays mounted when switching tabs', async () => {
  const profileDir = path.resolve('test-results/e2e-keepalive-profile');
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
    window.setDefaultTimeout(15_000);
    await window.waitForTimeout(600);

    await window.getByTestId('nav-plugin-notes-ui').click();
    await expect(window.getByTestId('plugin-workspace')).toBeVisible();

    const plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('notes-app')).toBeVisible();

    // 给当前 iframe 元素打标记：若切页导致卸载重挂，新元素不会带这个标记
    await window.evaluate(() => {
      document
        .querySelector('iframe.plugin-frame')
        ?.setAttribute('data-keepalive-mark', '1');
    });

    await window.getByTestId('nav-workbench').click();
    await expect(window.getByTestId('nav-workbench')).toHaveClass(/active/);

    await window.getByTestId('nav-plugin-notes-ui').click();
    await expect(plugin.getByTestId('notes-app')).toBeVisible();

    const mark = await window.evaluate(
      () =>
        document
          .querySelector('iframe.plugin-frame')
          ?.getAttribute('data-keepalive-mark') ?? null,
    );
    expect(mark).toBe('1');
  } finally {
    await app.close();
  }
});
