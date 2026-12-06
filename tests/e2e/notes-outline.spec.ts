import fs from 'node:fs';
import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

test.setTimeout(60_000);

test('notes: outline lists headings and toggles', async () => {
  const profileDir = path.resolve('test-results/e2e-notes-outline-profile');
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
    const plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('notes-app')).toBeVisible();

    await plugin.getByTestId('notes-new').click();
    await expect(plugin.getByTestId('notes-title')).toHaveValue('未命名笔记');
    await plugin.getByTestId('notes-title').fill('大纲测试');

    const editor = plugin.locator(
      '[data-testid=notes-editor] [contenteditable=true]',
    );
    await editor.click();
    await editor.type('# 第一章');
    await editor.press('Enter');
    await editor.type('## 第一节');
    await editor.press('Enter');
    await editor.type('正文内容');

    await expect(plugin.getByTestId('notes-outline')).toHaveCount(0);
    await plugin.getByTestId('notes-outline-toggle').click();

    const outline = plugin.getByTestId('notes-outline');
    await expect(outline).toBeVisible();
    const items = plugin.locator('[data-testid^="notes-outline-item-"]');
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toHaveText('第一章');
    await expect(items.nth(1)).toHaveText('第一节');

    await items.nth(1).click();
    await plugin.getByTestId('notes-outline-toggle').click();
    await expect(plugin.getByTestId('notes-outline')).toHaveCount(0);
  } finally {
    await app.close();
  }
});
