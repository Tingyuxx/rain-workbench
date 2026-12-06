import fs from 'node:fs';
import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

const pngBase64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';

test.setTimeout(60_000);

test('media poc: import, serve with range and delete', async () => {
  const profileDir = path.resolve('test-results/e2e-media-poc-profile');
  fs.rmSync(profileDir, { recursive: true, force: true });
  const png = Buffer.from(pngBase64, 'base64');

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

    await window.getByTestId('nav-plugin-media-poc').click();
    const plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('media-app')).toBeVisible();

    await plugin.getByTestId('media-file-input').setInputFiles({
      name: 'pixel.png',
      mimeType: 'image/png',
      buffer: png,
    });

    await expect(plugin.getByTestId('media-status')).toContainText('已导入');
    const asset = plugin.locator('[data-testid^="media-asset-"]').first();
    await expect(asset).toHaveCount(1);
    await asset.click();

    const image = plugin.getByTestId('media-image');
    await expect(image).toBeVisible();
    const src = await image.getAttribute('src');
    expect(src).toMatch(/^workbench-media:\/\/asset\/images\//);

    const result = await app.evaluate(async ({ net }, url) => {
      const ranged = await net.fetch(url, {
        headers: { Range: 'bytes=0-3' },
      });
      const full = await net.fetch(url);
      return {
        status: ranged.status,
        contentRange: ranged.headers.get('content-range'),
        rangeLength: ranged.headers.get('content-length'),
        fullStatus: full.status,
        fullLength: full.headers.get('content-length'),
      };
    }, src);

    expect(result.status).toBe(206);
    expect(result.contentRange).toMatch(/^bytes 0-3\/\d+$/);
    expect(result.rangeLength).toBe('4');
    expect(result.fullStatus).toBe(200);
    expect(result.fullLength).toBe(String(png.length));

    await plugin.getByTestId('media-delete').click();
    await expect(plugin.locator('[data-testid^="media-asset-"]')).toHaveCount(0);
    await expect(plugin.getByTestId('media-status')).toContainText('已删除');

    // 本地样本存在时验证视频解码与拖动进度；CI 无样本会跳过这一段
    const videoFixture = path.resolve('test-results/fixtures/flower.mp4');
    if (fs.existsSync(videoFixture)) {
      await plugin.getByTestId('media-tab-video').click();
      await plugin.getByTestId('media-file-input').setInputFiles(videoFixture);
      await expect(plugin.getByTestId('media-status')).toContainText('已导入');
      await plugin.locator('[data-testid^="media-asset-"]').first().click();

      const video = plugin.getByTestId('media-video');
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
    }
  } finally {
    await app.close();
  }
});
