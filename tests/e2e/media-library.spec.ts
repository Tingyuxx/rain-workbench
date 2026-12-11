import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchWorkbench } from './launch';

const pngBase64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';

test.setTimeout(60_000);

test('media library: import, edit, filter and delete', async () => {
  const profileDir = path.resolve('test-results/e2e-media-library-profile');
  fs.rmSync(profileDir, { recursive: true, force: true });

  const app = await launchWorkbench(profileDir);

  try {
    const window = await app.firstWindow();
    window.setDefaultTimeout(15_000);
    await window.waitForTimeout(600);

    await window.getByTestId('nav-plugin-media-ui').click();
    const plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('media-library')).toBeVisible();
    await plugin.getByTestId('media-tab-images').click();
    await expect(plugin.getByTestId('media-empty')).toBeVisible();

    await plugin.getByTestId('media-import').setInputFiles({
      name: 'pixel.png',
      mimeType: 'image/png',
      buffer: Buffer.from(pngBase64, 'base64'),
    });
    const cards = plugin.locator('[data-testid^="media-card-"]');
    await expect(cards).toHaveCount(1);

    const cardThumb = cards.first().locator('img.media-thumb');
    await expect(cardThumb).toHaveAttribute('src', /\/thumbs\/images\//);
    await expect
      .poll(() =>
        cardThumb.evaluate((el) => (el as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);

    await plugin.getByTestId('media-search').fill('不存在');
    await expect(cards).toHaveCount(0);
    // 有筛选条件但无命中时走「无结果」态，而不是导入引导
    await expect(plugin.getByTestId('media-no-result')).toBeVisible();
    await plugin.getByTestId('media-search').fill('pixel');
    await expect(cards).toHaveCount(1);

    await cards.first().click();
    await expect(plugin.getByTestId('media-detail')).toBeVisible();
    await expect(plugin.getByTestId('media-detail-image')).toBeVisible();

    const title = plugin.getByTestId('media-detail-title');
    await title.fill('测试图片');
    await title.press('Tab');
    await expect(title).toHaveValue('测试图片');

    await plugin.getByTestId('media-tag-input').fill('风景');
    await plugin.getByTestId('media-tag-input').press('Enter');
    await plugin.getByTestId('media-favorite').click();
    await expect(plugin.getByTestId('media-usage')).toContainText('还没有');
    await plugin.getByTestId('media-detail-close').click();

    await expect(cards.first()).toContainText('测试图片');
    await plugin.getByTestId('media-tag-filter').selectOption('风景');
    await expect(cards).toHaveCount(1);
    await plugin.getByTestId('media-tag-filter').selectOption('');

    await plugin.getByTestId('media-favorite-filter').click();
    await expect(cards).toHaveCount(1);
    await plugin.getByTestId('media-favorite-filter').click();

    await cards.first().click();
    await plugin.getByTestId('media-delete').click();
    await plugin.getByTestId('media-delete-confirm').click();
    await expect(cards).toHaveCount(0);
    // 搜索框仍有关键字，删空后应显示无结果态
    await expect(plugin.getByTestId('media-no-result')).toBeVisible();
  } finally {
    await app.close();
  }
});
