import fs from 'node:fs';
import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

test.setTimeout(60_000);

test('notes: wiki link navigates and backlinks appear', async () => {
  const profileDir = path.resolve('test-results/e2e-notes-links-profile');
  fs.rmSync(profileDir, { recursive: true, force: true });

  const app = await electron.launch({
    args: ['.'],
    env: {
      ...process.env,
      WORKBENCH_PROFILE_DIR: profileDir,
    } as Record<string, string>,
  });

  const notesDir = path.join(profileDir, 'data', 'notes-store', 'notes');

  const readNotes = (): string => {
    if (!fs.existsSync(notesDir)) return '';
    return fs
      .readdirSync(notesDir)
      .filter((name) => name.endsWith('.md'))
      .map((name) => fs.readFileSync(path.join(notesDir, name), 'utf8'))
      .join('\n');
  };

  try {
    const window = await app.firstWindow();
    window.setDefaultTimeout(15_000);
    await window.waitForTimeout(600);

    await window.getByTestId('nav-plugin-notes-ui').click();
    const plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('notes-app')).toBeVisible();

    const items = plugin.locator('[data-testid^="note-item-"]');

    await plugin.getByTestId('notes-new').click();
    await expect(items).toHaveCount(1);
    await expect(plugin.getByTestId('notes-title')).toHaveValue('未命名笔记');
    await plugin.getByTestId('notes-title').fill('项目计划');

    await plugin.getByTestId('notes-new').click();
    await expect(items).toHaveCount(2);
    await expect(plugin.getByTestId('notes-title')).toHaveValue('未命名笔记');
    await plugin.getByTestId('notes-title').fill('会议记录');

    const editor = plugin.locator(
      '[data-testid=notes-editor] [contenteditable=true]',
    );
    await editor.click();
    await editor.type('参见 [[项目计划]] 的内容');

    const wikiLink = plugin.locator('span.wiki-link');
    await expect(wikiLink).toHaveCount(1);
    await expect(wikiLink).toHaveText('[[项目计划]]');

    // 落盘内容必须保持 [[标题]]，不能被 Markdown 转义
    await expect
      .poll(readNotes, { timeout: 8_000 })
      .toContain('[[项目计划]]');

    await wikiLink.click();
    await expect(plugin.getByTestId('notes-title')).toHaveValue('项目计划');

    await expect(plugin.getByTestId('notes-backlinks')).toContainText(
      '会议记录',
    );

    await plugin.locator('[data-testid^="notes-backlink-"]').first().click();
    await expect(plugin.getByTestId('notes-title')).toHaveValue('会议记录');

    // 点击不存在的双链时自动新建同名笔记
    await plugin.getByTestId('notes-new').click();
    await expect(items).toHaveCount(3);
    await plugin.getByTestId('notes-title').fill('待办');
    await editor.click();
    await editor.type('[[新主题]]');
    const missingLink = plugin.locator('span.wiki-link', {
      hasText: '新主题',
    });
    await expect(missingLink).toHaveCount(1);
    await missingLink.click();
    await expect(plugin.getByTestId('notes-title')).toHaveValue('新主题');
    await expect(items).toHaveCount(4);
  } finally {
    await app.close();
  }
});
