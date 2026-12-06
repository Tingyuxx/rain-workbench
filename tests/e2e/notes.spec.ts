import fs from 'node:fs';
import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

test.setTimeout(60_000);

test('notes: create, edit, search, tag and persist after restart', async () => {
  const profileDir = path.resolve('test-results/e2e-notes-profile');
  fs.rmSync(profileDir, { recursive: true, force: true });

  const launch = () =>
    electron.launch({
      args: ['.'],
      env: {
        ...process.env,
        WORKBENCH_PROFILE_DIR: profileDir,
      } as Record<string, string>,
    });

  const notesDir = path.join(
    profileDir,
    'data',
    'notes-store',
    'notes',
  );

  let app = await launch();

  try {
    let window = await app.firstWindow();
    window.setDefaultTimeout(15_000);
    await window.waitForTimeout(600);

    await window.getByTestId('nav-plugin-notes-ui').click();
    await expect(window.getByTestId('plugin-workspace')).toBeVisible();

    let plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('notes-app')).toBeVisible();

    await plugin.getByTestId('notes-new').click();
    await expect(plugin.locator('[data-testid^="note-item-"]')).toHaveCount(1);

    await plugin.getByTestId('notes-title').fill('E2E 笔记');
    await plugin.getByTestId('notes-tag-input').fill('工作');
    await plugin.getByTestId('notes-tag-input').press('Enter');

    const editor = plugin.locator(
      '[data-testid=notes-editor] [contenteditable=true]',
    );
    await editor.click();
    await editor.type('这是 E2E 正文');

    await expect
      .poll(
        () => {
          if (!fs.existsSync(notesDir)) return '';
          const files = fs
            .readdirSync(notesDir)
            .filter((name) => name.endsWith('.md'));
          if (!files[0]) return '';
          return fs.readFileSync(path.join(notesDir, files[0]), 'utf8');
        },
        { timeout: 8_000 },
      )
      .toContain('这是 E2E 正文');

    await expect(plugin.getByTestId('notes-save-status')).toHaveText(
      '已保存',
    );

    await plugin.getByTestId('notes-search').fill('E2E');
    await expect(plugin.locator('[data-testid^="note-item-"]')).toHaveCount(1);
    await plugin.getByTestId('notes-tag-filter').selectOption('工作');
    await expect(plugin.locator('[data-testid^="note-item-"]')).toHaveCount(1);

    await app.close();
    app = await launch();

    window = await app.firstWindow();
    window.setDefaultTimeout(15_000);
    await window.waitForTimeout(600);
    await window.getByTestId('nav-plugin-notes-ui').click();

    plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('notes-title')).toHaveValue('E2E 笔记');
    await expect(plugin.getByTestId('notes-editor')).toContainText(
      '这是 E2E 正文',
    );
  } finally {
    await app.close();
  }
});
