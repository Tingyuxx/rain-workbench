import fs from 'node:fs';
import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

test.setTimeout(120_000);

test('notes: search syntax, unlinked mentions and history restore', async () => {
  const profileDir = path.resolve('test-results/e2e-notes-search-history');
  fs.rmSync(profileDir, { recursive: true, force: true });

  const app = await electron.launch({
    args: ['.'],
    env: {
      ...process.env,
      WORKBENCH_PROFILE_DIR: profileDir,
      WORKBENCH_HISTORY_INTERVAL_MS: '0',
    } as Record<string, string>,
  });

  try {
    const window = await app.firstWindow();
    window.setDefaultTimeout(20_000);
    await window.waitForTimeout(600);

    await window.getByTestId('nav-plugin-notes-ui').click();
    const plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('notes-app')).toBeVisible();

    const notesDir = path.join(profileDir, 'data', 'notes-store', 'notes');
    const readNotes = (): string => {
      if (!fs.existsSync(notesDir)) return '';
      return fs
        .readdirSync(notesDir)
        .filter((name) => name.endsWith('.md'))
        .map((name) => fs.readFileSync(path.join(notesDir, name), 'utf8'))
        .join('\n');
    };

    // 建一个正文提及目标标题的模板，再从模板新建
    await plugin.getByTestId('notes-template-manage').click();
    await plugin.getByTestId('notes-template-new').click();
    await plugin.getByTestId('notes-template-name').fill('提及模板');
    await plugin
      .getByTestId('notes-template-body')
      .fill('这里提到 目标笔记 但没有链接\n');
    await plugin.getByTestId('notes-template-save').click();
    await expect(
      plugin.locator('.notes-template-row', { hasText: '提及模板' }),
    ).toBeVisible();
    await plugin.getByTestId('notes-template-manager-close').click();

    await plugin.getByTestId('notes-new-template').click();
    await plugin
      .locator('.notes-template-choice', { hasText: '提及模板' })
      .click();
    await expect(plugin.getByTestId('notes-title')).toHaveValue('提及模板');

    // 再建目标笔记
    await plugin.getByTestId('notes-new').click();
    await plugin.getByTestId('notes-title').fill('目标笔记');
    await expect.poll(readNotes).toContain('title: 目标笔记\n');

    // 搜索语法：title: 只匹配标题
    await plugin.getByTestId('notes-search').fill('title:目标');
    await expect(plugin.locator('.note-item')).toHaveCount(1);
    await expect(plugin.locator('.note-item').first()).toContainText(
      '目标笔记',
    );
    await plugin.getByTestId('notes-search').fill('"目标笔记" -不存在');
    await expect(plugin.locator('.note-item')).toHaveCount(1);
    await plugin.getByTestId('notes-search').fill('');

    // 打开目标笔记，未链接提及出现
    await plugin.locator('.note-item', { hasText: '目标笔记' }).click();
    await expect(plugin.getByTestId('notes-mentions')).toContainText(
      '提及模板',
    );

    // 历史：修改标题后再恢复旧快照
    await plugin.getByTestId('notes-title').fill('目标笔记2');
    await expect.poll(readNotes).toContain('title: 目标笔记2');

    await plugin.getByTestId('notes-history-open').click();
    await expect(plugin.getByTestId('notes-history')).toBeVisible();
    const items = plugin.locator('[data-testid^="notes-history-item-"]');
    await expect(items.first()).toBeVisible();
    await items.last().click();
    await expect(plugin.getByTestId('notes-history-preview')).toContainText(
      '目标笔记',
    );
    await plugin.getByTestId('notes-history-restore').click();
    await plugin.getByTestId('notes-history-restore-confirm').click();
    await expect(plugin.getByTestId('notes-history')).toHaveCount(0);
    await expect(plugin.getByTestId('notes-title')).toHaveValue('目标笔记');
  } finally {
    await app.close();
  }
});
