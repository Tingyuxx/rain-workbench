import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchWorkbench } from './launch';

test.setTimeout(90_000);

test('navigation: groups, links, search, edit, drag and delete', async () => {
  const profileDir = path.resolve('test-results/e2e-navigation-profile');
  fs.rmSync(profileDir, { recursive: true, force: true });

  const app = await launchWorkbench(profileDir, {
    WORKBENCH_DISABLE_ICON_FETCH: '1',
    WORKBENCH_DISABLE_SITE_CHECK: '1',
  });

  try {
    const window = await app.firstWindow();
    window.setDefaultTimeout(15_000);
    await window.waitForTimeout(600);

    await window.getByTestId('nav-plugin-navigation-ui').click();
    const plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('nav-app')).toBeVisible();

    // 新增分组
    await plugin.getByTestId('nav-add-group').click();
    await plugin.getByTestId('nav-group-name').fill('常用');
    await plugin.getByTestId('nav-group-save').click();
    await expect(
      plugin.locator('.nav-section-head', { hasText: '常用' }),
    ).toBeVisible();

    // 新增站点到「常用」
    await plugin.getByTestId('nav-add-link').click();
    await plugin.getByTestId('nav-link-title').fill('GitHub');
    await plugin.getByTestId('nav-link-url').fill('https://github.com');
    await plugin.getByTestId('nav-link-group').selectOption({ label: '常用' });
    await plugin.getByTestId('nav-link-save').click();
    const githubCard = plugin.locator('.nav-card', { hasText: 'GitHub' });
    await expect(githubCard).toBeVisible();
    await expect(githubCard).toContainText('github.com');

    // 新增未分组站点
    await plugin.getByTestId('nav-add-link').click();
    await plugin.getByTestId('nav-link-title').fill('示例站');
    await plugin.getByTestId('nav-link-url').fill('https://example.com');
    await plugin.getByTestId('nav-link-save').click();
    await expect(
      plugin.locator('.nav-card', { hasText: '示例站' }),
    ).toBeVisible();

    // 本地文件夹链接
    await plugin.getByTestId('nav-add-link').click();
    await plugin.getByTestId('nav-link-title').fill('Windows 目录');
    await plugin.getByTestId('nav-link-kind').selectOption('folder');
    await plugin.getByTestId('nav-link-url').fill('C:\\Windows');
    await plugin.getByTestId('nav-link-save').click();
    const localCard = plugin.locator('.nav-card', { hasText: 'Windows 目录' });
    await expect(localCard).toBeVisible();
    await expect(localCard).toContainText('Windows');
    // E2E 模式下不会真正打开资源管理器
    await localCard.click();
    await expect(plugin.locator('.nav-error')).toHaveCount(0);

    // 搜索
    await plugin.getByTestId('nav-search').fill('git');
    await expect(githubCard).toBeVisible();
    await expect(
      plugin.locator('.nav-card', { hasText: '示例站' }),
    ).toHaveCount(0);
    await plugin.getByTestId('nav-search').fill('');

    // 分组布局：3 列 + 紧凑模式 + 折叠
    const commonSection = plugin.locator('.nav-section', { hasText: '常用' });
    await commonSection.hover();
    await commonSection.getByRole('button', { name: '分组设置' }).click();
    await plugin.getByTestId('nav-layout-columns').selectOption('3');
    await plugin.getByTestId('nav-layout-display').selectOption('compact');
    await plugin.getByTestId('nav-layout-save').click();
    await expect(plugin.getByTestId('nav-group-layout-dialog')).toHaveCount(0);
    await expect(commonSection).toHaveClass(/compact/);
    await expect(
      commonSection.locator('.nav-card', { hasText: 'GitHub' }),
    ).toBeVisible();

    await commonSection.getByRole('button', { name: '折叠分组' }).click();
    await expect(
      commonSection.locator('.nav-card', { hasText: 'GitHub' }),
    ).toHaveCount(0);

    // 折叠状态下搜索应临时展开显示结果
    await plugin.getByTestId('nav-search').fill('git');
    await expect(
      commonSection.locator('.nav-card', { hasText: 'GitHub' }),
    ).toBeVisible();
    await plugin.getByTestId('nav-search').fill('');
    await expect(
      commonSection.locator('.nav-card', { hasText: 'GitHub' }),
    ).toHaveCount(0);

    await commonSection.getByRole('button', { name: '展开分组' }).click();
    await expect(
      commonSection.locator('.nav-card', { hasText: 'GitHub' }),
    ).toBeVisible();

    // 状态检查禁用时手动刷新不报错
    await plugin.getByTestId('nav-check-status').click();
    await expect(plugin.locator('.nav-error')).toHaveCount(0);

    // 跨组拖拽：GitHub 拖到未分组
    const ungroupedGrid = plugin.locator(
      '[data-testid="nav-section-ungrouped"] .nav-grid',
    );
    await githubCard.dragTo(ungroupedGrid);
    await expect(
      plugin.locator('[data-testid="nav-section-ungrouped"] .nav-card', {
        hasText: 'GitHub',
      }),
    ).toBeVisible();

    // 编辑
    await githubCard.hover();
    await githubCard.getByRole('button', { name: '编辑' }).click();
    await plugin.getByTestId('nav-link-title').fill('GitHub 主页');
    await plugin.getByTestId('nav-link-save').click();
    await expect(plugin.getByTestId('nav-link-dialog')).toHaveCount(0);
    const renamed = plugin.locator('.nav-card', { hasText: 'GitHub 主页' });
    await expect(renamed).toBeVisible();

    // 点击打开（E2E 模式不真正打开浏览器）
    await renamed.click();
    await expect(plugin.getByTestId('nav-link-dialog')).toHaveCount(0);
    await expect(plugin.locator('.nav-error')).toHaveCount(0);

    // 删除本地链接与网页站点
    await localCard.hover();
    await localCard.getByRole('button', { name: '删除站点' }).click();
    await localCard.getByRole('button', { name: '确认删除站点' }).click();
    await expect(localCard).toHaveCount(0);

    await renamed.hover();
    await renamed.getByRole('button', { name: '删除站点' }).click();
    await renamed.getByRole('button', { name: '确认删除站点' }).click();
    await expect(renamed).toHaveCount(0);

    // 删除分组（二次确认）
    const section = plugin.locator('.nav-section', { hasText: '常用' });
    await section.hover();
    await section.getByRole('button', { name: '删除' }).click();
    await section.getByRole('button', { name: '确认删除' }).click();
    await expect(
      plugin.locator('.nav-section-head', { hasText: '常用' }),
    ).toHaveCount(0);

    // 数据已落盘
    const dataFile = path.join(profileDir, 'data', 'nav-store', 'data.json');
    await expect
      .poll(() => JSON.parse(fs.readFileSync(dataFile, 'utf8')).groups.length)
      .toBe(0);
    const data = JSON.parse(fs.readFileSync(dataFile, 'utf8')) as {
      links: Array<{ title: string }>;
    };
    expect(data.links.map((link) => link.title)).toEqual(['示例站']);
  } finally {
    await app.close();
  }
});
