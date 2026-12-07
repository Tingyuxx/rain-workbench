import fs from 'node:fs';
import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

test.setTimeout(90_000);

function today(): string {
  const now = new Date();
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

test('notes: properties, templates, daily note and task toggle', async () => {
  const profileDir = path.resolve('test-results/e2e-notes-features-profile');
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

    // 自定义属性：编辑并落盘
    await plugin.getByTestId('notes-new').click();
    await plugin.getByTestId('notes-title').fill('属性测试');
    await plugin.getByTestId('notes-properties').locator('summary').click();
    await plugin.getByTestId('notes-property-add-key').fill('项目');
    await plugin.getByTestId('notes-property-add-value').fill('工作台');
    await plugin.getByTestId('notes-property-add').click();
    await expect(plugin.getByTestId('notes-property-value-项目')).toHaveValue(
      '工作台',
    );
    await expect.poll(readNotes).toContain('项目: 工作台');

    // 属性筛选只保留命中的笔记
    await plugin.getByTestId('notes-new').click();
    await plugin.getByTestId('notes-title').fill('第二篇');
    await expect(plugin.locator('.note-item')).toHaveCount(2);
    await plugin.getByTestId('notes-property-filter-key').selectOption('项目');
    await plugin.getByTestId('notes-property-filter-value').fill('工作台');
    await expect(plugin.locator('.note-item')).toHaveCount(1);
    await expect(plugin.locator('.note-item').first()).toContainText(
      '属性测试',
    );
    await plugin.getByTestId('notes-property-filter-key').selectOption('');

    // 模板管理：创建带任务的模板
    await plugin.getByTestId('notes-template-manage').click();
    await expect(plugin.getByTestId('notes-template-manager')).toBeVisible();
    await plugin.getByTestId('notes-template-new').click();
    await plugin.getByTestId('notes-template-name').fill('任务模板');
    await plugin.getByTestId('notes-template-body').fill('- [ ] 模板任务\n');
    await plugin.getByTestId('notes-template-save').click();
    await expect(
      plugin.locator('.notes-template-row', { hasText: '任务模板' }),
    ).toBeVisible();
    await plugin.getByTestId('notes-template-manager-close').click();

    // 从模板新建笔记，待办面板出现任务
    await plugin.getByTestId('notes-new-template').click();
    await expect(plugin.getByTestId('notes-template-picker')).toBeVisible();
    await plugin
      .locator('.notes-template-choice', { hasText: '任务模板' })
      .click();
    await expect(plugin.getByTestId('notes-title')).toHaveValue('任务模板');
    const taskRow = plugin.locator('.notes-task', { hasText: '模板任务' });
    await expect(taskRow).toBeVisible();

    // 勾选任务会改写 Markdown
    await taskRow.locator('input[type=checkbox]').click();
    await expect.poll(readNotes).toContain('[x] 模板任务');

    // 今天按钮创建当天日记
    await plugin.getByTestId('notes-today').click();
    await expect(plugin.getByTestId('notes-title')).toHaveValue(today());
    await expect.poll(readNotes).toContain(`title: ${today()}`);
  } finally {
    await app.close();
  }
});
