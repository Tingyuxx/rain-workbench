import fs from 'node:fs';
import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

test.setTimeout(120_000);

test('notes: table view, inline property edit and board grouping', async () => {
  const profileDir = path.resolve('test-results/e2e-notes-database');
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
    const readNote = (title: string): string => {
      if (!fs.existsSync(notesDir)) return '';
      for (const name of fs.readdirSync(notesDir)) {
        if (!name.endsWith('.md')) continue;
        const content = fs.readFileSync(path.join(notesDir, name), 'utf8');
        if (content.includes(`title: ${title}\n`)) return content;
      }
      return '';
    };

    async function openProperties(): Promise<void> {
      await plugin.getByTestId('notes-properties').evaluate((element) => {
        (element as HTMLDetailsElement).open = true;
      });
    }

    async function createNote(title: string): Promise<void> {
      await plugin.getByTestId('notes-new').click();
      // 等新建的笔记真正切换完成，避免把标题写到上一篇
      await expect(plugin.getByTestId('notes-title')).toHaveValue(
        '未命名笔记',
      );
      await plugin.getByTestId('notes-title').fill(title);
      await expect(plugin.getByTestId('notes-title')).toHaveValue(title);
    }

    async function addProperty(key: string, value: string): Promise<void> {
      await openProperties();
      await plugin.getByTestId('notes-property-add-key').fill(key);
      await plugin.getByTestId('notes-property-add-value').fill(value);
      await plugin.getByTestId('notes-property-add').click();
      await expect(
        plugin.getByTestId(`notes-property-value-${key}`),
      ).toHaveValue(value);
    }

    await createNote('表格甲');
    await addProperty('状态', '进行中');
    await addProperty('优先级', '高');

    await createNote('表格乙');
    await addProperty('状态', '完成');
    await addProperty('优先级', '低');
    await expect.poll(readNotes).toContain('title: 表格乙\n');

    // 清掉上一次运行留下的视图排序设置（iframe 的 localStorage 共用）
    await plugin.locator('body').evaluate(() => localStorage.clear());

    // 表格：两行、按标题排序
    await plugin.getByTestId('notes-database-open').click();
    await expect(plugin.getByTestId('notes-database')).toBeVisible();
    await expect(plugin.locator('tbody tr')).toHaveCount(2);
    await plugin.getByTestId('notes-table-sort-title').click();
    await expect(plugin.locator('tbody tr').first()).toContainText('表格甲');

    // 内联编辑非当前笔记的属性
    const rowB = plugin.locator('tbody tr', { hasText: '表格乙' });
    await rowB.locator('[data-testid$="-状态"]').click();
    await rowB.locator('input').fill('已归档');
    await rowB.locator('input').press('Enter');
    await expect.poll(readNotes).toContain('状态: 已归档');

    // Esc 取消不保存，且不影响后续编辑
    const priorityCell = rowB.locator('[data-testid$="-优先级"]');
    await priorityCell.click();
    await rowB.locator('input').fill('临时值');
    await rowB.locator('input').press('Escape');
    await expect(priorityCell).toContainText('低');
    await window.waitForTimeout(500);
    expect(readNote('表格乙')).toContain('优先级: 低');

    // 看板：按状态分组
    await plugin.getByTestId('notes-db-tab-board').click();
    await expect(plugin.getByTestId('notes-board')).toBeVisible();
    await expect(plugin.getByTestId('notes-board-group')).toHaveValue('状态');
    const runningColumn = plugin.locator('.notes-board-column', {
      hasText: '进行中',
    });
    const archivedColumn = plugin.locator('.notes-board-column', {
      hasText: '已归档',
    });
    await expect(runningColumn).toContainText('表格甲');
    await expect(archivedColumn).toContainText('表格乙');

    // 点击卡片打开笔记
    await archivedColumn.locator('.notes-board-card').first().click();
    await expect(plugin.getByTestId('notes-database')).toHaveCount(0);
    await expect(plugin.getByTestId('notes-title')).toHaveValue('表格乙');

    // 内联编辑当前笔记：先 flush，再刷新编辑器属性
    await plugin.locator('.note-item', { hasText: '表格甲' }).click();
    await plugin.getByTestId('notes-database-open').click();
    // 上次停留在看板，重新打开时切回表格
    await plugin.getByTestId('notes-db-tab-table').click();
    const rowA = plugin.locator('tbody tr', { hasText: '表格甲' });
    await rowA.locator('[data-testid$="-优先级"]').click();
    await rowA.locator('input').fill('中');
    await rowA.locator('input').press('Enter');
    await expect.poll(readNotes).toContain('优先级: 中');
    await expect(
      plugin.getByTestId('notes-property-value-优先级'),
    ).toHaveValue('中');
    // 内联编辑只改属性，标题/正文保持
    expect(readNote('表格甲')).toContain('title: 表格甲\n');

    // 清空单元格等于删除属性
    const priorityB = plugin
      .locator('tbody tr', { hasText: '表格乙' })
      .locator('[data-testid$="-优先级"]');
    await priorityB.click();
    await plugin
      .locator('tbody tr', { hasText: '表格乙' })
      .locator('input')
      .fill('');
    await plugin
      .locator('tbody tr', { hasText: '表格乙' })
      .locator('input')
      .press('Enter');
    await expect
      .poll(() => readNote('表格乙'))
      .not.toContain('优先级');
    expect(readNote('表格甲')).toContain('优先级: 中');

    // 看板：拖拽换列
    await plugin.getByTestId('notes-db-tab-board').click();
    await expect(plugin.getByTestId('notes-board')).toBeVisible();
    const cardA = plugin.locator('.notes-board-card', { hasText: '表格甲' });
    const archivedDropColumn = plugin.locator('.notes-board-column', {
      hasText: '已归档',
    });
    await cardA.dragTo(archivedDropColumn);
    await expect.poll(() => readNote('表格甲')).toContain('状态: 已归档');

    // 看板：卡片内联改分组值
    const cardB = plugin.locator('.notes-board-card', { hasText: '表格乙' });
    await cardB.locator('[data-testid^="notes-board-value-"]').click();
    await cardB.locator('input').fill('进行中');
    await cardB.locator('input').press('Enter');
    await expect.poll(() => readNote('表格乙')).toContain('状态: 进行中');
    await expect(
      plugin.locator('.notes-board-column', { hasText: '进行中' }),
    ).toContainText('表格乙');
  } finally {
    await app.close();
  }
});
