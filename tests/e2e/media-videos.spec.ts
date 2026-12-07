import fs from 'node:fs';
import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

const videoFixture = path.resolve('tests/fixtures/flower.mp4');

test.setTimeout(60_000);

test('video library: import, play, seek, range and delete', async () => {
  const profileDir = path.resolve('test-results/e2e-media-videos-profile');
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

    await window.getByTestId('nav-plugin-media-videos').click();
    const plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('media-library')).toBeVisible();
    await expect(plugin.getByTestId('media-empty')).toBeVisible();

    await plugin.getByTestId('media-import').setInputFiles(videoFixture);
    const cards = plugin.locator('[data-testid^="media-card-"]');
    await expect(cards).toHaveCount(1);

    const cardThumb = cards.first().locator('img.media-thumb');
    await expect(cardThumb).toHaveAttribute('src', /\/thumbs\/videos\//);
    await expect(cards.first().locator('.media-duration')).toBeVisible();
    await expect
      .poll(() =>
        cardThumb.evaluate((el) => (el as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);

    await cards.first().click();
    const video = plugin.getByTestId('media-detail-video');
    await expect(video).toBeVisible();
    await expect
      .poll(() => video.evaluate((el) => (el as HTMLVideoElement).readyState), {
        timeout: 15_000,
      })
      .toBeGreaterThan(0);

    const duration = await video.evaluate(
      (el) => (el as HTMLVideoElement).duration,
    );
    expect(duration).toBeGreaterThan(0.5);

    await video.evaluate((el) => {
      (el as HTMLVideoElement).currentTime = 0.5;
    });
    await expect
      .poll(() => video.evaluate((el) => (el as HTMLVideoElement).currentTime))
      .toBeGreaterThan(0.3);

    const src = await video.getAttribute('src');
    expect(src).toMatch(/^workbench-media:\/\/asset\/videos\//);
    const range = await app.evaluate(async ({ net }, url) => {
      const response = await net.fetch(url, {
        headers: { Range: 'bytes=0-3' },
      });
      return {
        status: response.status,
        contentRange: response.headers.get('content-range'),
        length: response.headers.get('content-length'),
      };
    }, src);
    expect(range.status).toBe(206);
    expect(range.contentRange).toMatch(/^bytes 0-3\/\d+$/);
    expect(range.length).toBe('4');

    const title = plugin.getByTestId('media-detail-title');
    await title.fill('测试视频');
    await title.press('Tab');
    await plugin.getByTestId('media-tag-input').fill('片段');
    await plugin.getByTestId('media-tag-input').press('Enter');
    await plugin.getByTestId('media-favorite').click();
    await expect(plugin.getByTestId('media-usage')).toContainText('暂无');
    await plugin.getByTestId('media-detail-close').click();

    await plugin.getByTestId('media-tag-filter').selectOption('片段');
    await expect(cards).toHaveCount(1);

    await cards.first().click();
    await plugin.getByTestId('media-delete').click();
    await plugin.getByTestId('media-delete-confirm').click();
    await expect(cards).toHaveCount(0);
    await expect(plugin.getByTestId('media-empty')).toBeVisible();
  } finally {
    await app.close();
  }
});
