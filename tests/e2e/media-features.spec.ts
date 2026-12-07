import fs from 'node:fs';
import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

const pngBase64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';
const gifBase64 =
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

test.setTimeout(90_000);

test('media features: sort, lightbox, batch tag, tag manager and batch delete', async () => {
  const profileDir = path.resolve('test-results/e2e-media-features-profile');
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

    await window.getByTestId('nav-plugin-media-images').click();
    const plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('media-library')).toBeVisible();

    await plugin.getByTestId('media-import').setInputFiles([
      {
        name: 'alpha.png',
        mimeType: 'image/png',
        buffer: Buffer.from(pngBase64, 'base64'),
      },
      {
        name: 'beta.gif',
        mimeType: 'image/gif',
        buffer: Buffer.from(gifBase64, 'base64'),
      },
    ]);
    const cards = plugin.locator('[data-testid^="media-card-"]');
    await expect(cards).toHaveCount(2);

    await plugin.getByTestId('media-sort').selectOption('title-asc');
    await expect(cards.first()).toContainText('alpha');
    await plugin.getByTestId('media-sort').selectOption('title-desc');
    await expect(cards.first()).toContainText('beta');
    await plugin.getByTestId('media-sort').selectOption('created-desc');

    await cards.first().click();
    await expect(plugin.getByTestId('media-detail')).toBeVisible();
    await plugin.getByTestId('media-detail-lightbox').click();
    await expect(plugin.getByTestId('media-lightbox')).toBeVisible();
    await expect(plugin.getByTestId('media-lightbox-meta')).toContainText(
      '1/2',
    );
    await window.keyboard.press('ArrowRight');
    await expect(plugin.getByTestId('media-lightbox-meta')).toContainText(
      '2/2',
    );
    await window.keyboard.press('Escape');
    await expect(plugin.getByTestId('media-lightbox')).toHaveCount(0);
    // 灯箱打开时 Esc 只关灯箱；灯箱关闭后再按 Esc 才关详情
    await expect(plugin.getByTestId('media-detail')).toBeVisible();
    await window.keyboard.press('Escape');
    await expect(plugin.getByTestId('media-detail')).toHaveCount(0);

    await plugin.getByTestId('media-select-toggle').click();
    await expect(plugin.getByTestId('media-batch-bar')).toBeVisible();
    await cards.nth(0).click();
    await cards.nth(1).click();
    await expect(plugin.getByTestId('media-batch-count')).toContainText(
      '已选 2 / 2',
    );
    await plugin.getByTestId('media-batch-tag').fill('合集');
    await plugin.getByTestId('media-batch-add-tag').click();
    await expect(cards.first()).toContainText('合集');
    await expect(cards.nth(1)).toContainText('合集');
    await plugin.getByTestId('media-batch-exit').click();

    await plugin.getByTestId('media-tags-manage').click();
    await expect(plugin.getByTestId('media-tag-manager')).toBeVisible();
    await expect(plugin.getByTestId('media-tag-row-合集')).toContainText('2');
    await plugin.getByTestId('media-tag-rename-合集').click();
    await plugin.getByTestId('media-tag-input-合集').fill('精选');
    await plugin.getByTestId('media-tag-save-合集').click();
    await expect(plugin.getByTestId('media-tag-row-精选')).toContainText('2');
    await plugin.getByTestId('media-tag-manager-close').click();

    await plugin.getByTestId('media-tag-filter').selectOption('精选');
    await expect(cards).toHaveCount(2);
    await plugin.getByTestId('media-tag-filter').selectOption('');

    await plugin.getByTestId('media-select-toggle').click();
    await cards.nth(0).click();
    await cards.nth(1).click();
    await plugin.getByTestId('media-batch-delete').click();
    await expect(plugin.getByTestId('media-batch-confirm')).toContainText(
      '确定删除 2 项',
    );
    await plugin.getByTestId('media-batch-delete-confirm').click();
    await expect(cards).toHaveCount(0);
    await expect(plugin.getByTestId('media-empty')).toBeVisible();
  } finally {
    await app.close();
  }
});
