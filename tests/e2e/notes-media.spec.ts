import fs from 'node:fs';
import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

const pngBase64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';

test.setTimeout(90_000);

test('notes: insert image and video from media library', async () => {
  const profileDir = path.resolve('test-results/e2e-notes-media-profile');
  fs.rmSync(profileDir, { recursive: true, force: true });

  const launch = () =>
    electron.launch({
      args: ['.'],
      env: {
        ...process.env,
        WORKBENCH_PROFILE_DIR: profileDir,
      } as Record<string, string>,
    });

  let app = await launch();

  try {
    const window = await app.firstWindow();
    window.setDefaultTimeout(20_000);
    await window.waitForTimeout(600);

    // 先往图片库和视频库各放一个素材
    await window.getByTestId('nav-plugin-media-images').click();
    let plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('media-library')).toBeVisible();
    await plugin.getByTestId('media-import').setInputFiles({
      name: 'note-image.png',
      mimeType: 'image/png',
      buffer: Buffer.from(pngBase64, 'base64'),
    });
    await expect(plugin.locator('[data-testid^="media-card-"]')).toHaveCount(1);

    await window.getByTestId('nav-plugin-media-videos').click();
    plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('media-library')).toBeVisible();
    await plugin
      .getByTestId('media-import')
      .setInputFiles(path.resolve('tests/fixtures/flower.mp4'));
    await expect(plugin.locator('[data-testid^="media-card-"]')).toHaveCount(1);

    // 笔记里从媒体库插入
    await window.getByTestId('nav-plugin-notes-ui').click();
    plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('notes-app')).toBeVisible();
    await plugin.getByTestId('notes-new').click();
    await plugin.getByTestId('notes-title').fill('媒体插入');

    await plugin.getByTestId('notes-insert-media').click();
    await expect(plugin.getByTestId('media-picker')).toBeVisible();
    const pickerItems = plugin.locator('[data-testid^="media-picker-item-"]');
    await expect(pickerItems).toHaveCount(1);
    await pickerItems.first().click();
    await expect(plugin.getByTestId('media-picker')).toHaveCount(0);

    const editor = plugin.locator(
      '[data-testid=notes-editor] [contenteditable=true]',
    );
    await expect(editor.locator('img[src^="workbench-media://"]')).toHaveCount(
      1,
    );

    await plugin.getByTestId('notes-insert-media').click();
    await plugin.getByTestId('media-picker-tab-video').click();
    await expect(
      plugin.locator('[data-testid^="media-picker-item-"]'),
    ).toHaveCount(1);
    await plugin
      .locator('[data-testid^="media-picker-item-"]')
      .first()
      .click();
    await expect(plugin.getByTestId('media-picker')).toHaveCount(0);
    await expect(editor.locator('[data-media-embed]')).toHaveCount(1);

    // 点击视频卡片可以预览播放
    await editor.locator('[data-media-embed]').click();
    const preview = plugin.getByTestId('notes-media-preview');
    await expect(preview).toBeVisible();
    const previewVideo = plugin.getByTestId('notes-media-preview-video');
    await expect
      .poll(
        () =>
          previewVideo.evaluate(
            (el) => (el as HTMLVideoElement).readyState,
          ),
        { timeout: 15_000 },
      )
      .toBeGreaterThan(0);
    await plugin.getByTestId('notes-media-preview-close').click();

    // 落盘 Markdown 同时包含图片与视频引用
    const notesDir = path.join(profileDir, 'data', 'notes-store', 'notes');
    await expect
      .poll(
        () => {
          if (!fs.existsSync(notesDir)) return '';
          return fs
            .readdirSync(notesDir)
            .filter((name) => name.endsWith('.md'))
            .map((name) => fs.readFileSync(path.join(notesDir, name), 'utf8'))
            .join('\n');
        },
        { timeout: 10_000 },
      )
      .toContain('workbench-media://asset/images/');

    // 视频写入有防抖，需等它同样落盘后再做整体断言
    await expect
      .poll(
        () => {
          if (!fs.existsSync(notesDir)) return '';
          return fs
            .readdirSync(notesDir)
            .filter((name) => name.endsWith('.md'))
            .map((name) => fs.readFileSync(path.join(notesDir, name), 'utf8'))
            .join('\n');
        },
        { timeout: 10_000 },
      )
      .toContain('workbench-media://asset/videos/');

    const content = fs
      .readdirSync(notesDir)
      .filter((name) => name.endsWith('.md'))
      .map((name) => fs.readFileSync(path.join(notesDir, name), 'utf8'))
      .join('\n');
    expect(content).toContain('workbench-media://asset/videos/');

    // 重启后仍能从 Markdown 还原图片和视频卡片
    await app.close();
    app = await launch();
    const restarted = await app.firstWindow();
    restarted.setDefaultTimeout(20_000);
    await restarted.waitForTimeout(600);
    await restarted.getByTestId('nav-plugin-notes-ui').click();
    const notesFrame = restarted.frameLocator('iframe.plugin-frame');
    await expect(notesFrame.getByTestId('notes-title')).toHaveValue('媒体插入');
    const restoredEditor = notesFrame.locator(
      '[data-testid=notes-editor] [contenteditable=true]',
    );
    await expect(
      restoredEditor.locator('img[src^="workbench-media://"]'),
    ).toHaveCount(1);
    await expect(restoredEditor.locator('[data-media-embed]')).toHaveCount(1);
  } finally {
    await app.close();
  }
});

test('notes: dropping an image imports it into the image library', async () => {
  const profileDir = path.resolve('test-results/e2e-notes-drop-profile');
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
    await plugin.getByTestId('notes-new').click();
    await plugin.getByTestId('notes-title').fill('拖拽图片');

    const editor = plugin.locator(
      '[data-testid=notes-editor] [contenteditable=true]',
    );
    await editor.evaluate((element, base64) => {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
      }
      const transfer = new DataTransfer();
      transfer.items.add(
        new File([bytes], 'dropped.png', { type: 'image/png' }),
      );
      for (const type of ['dragover', 'drop']) {
        element.dispatchEvent(
          new DragEvent(type, {
            dataTransfer: transfer,
            bubbles: true,
            cancelable: true,
            clientX: 120,
            clientY: 160,
          }),
        );
      }
    }, pngBase64);

    await expect(editor.locator('img[src^="workbench-media://"]')).toHaveCount(
      1,
    );
    await expect(plugin.getByTestId('notes-title')).toHaveValue('拖拽图片');

    // 自动保存发生在笔记页仍处于前台时
    const notesDir = path.join(profileDir, 'data', 'notes-store', 'notes');
    await expect
      .poll(
        () => {
          if (!fs.existsSync(notesDir)) return '';
          return fs
            .readdirSync(notesDir)
            .filter((name) => name.endsWith('.md'))
            .map((name) => fs.readFileSync(path.join(notesDir, name), 'utf8'))
            .join('\n');
        },
        { timeout: 10_000 },
      )
      .toContain('workbench-media://asset/images/');

    // 拖拽的图片已经进入媒体库
    await window.getByTestId('nav-plugin-media-images').click();
    const mediaPlugin = window.frameLocator('iframe.plugin-frame');
    await expect(
      mediaPlugin.locator('[data-testid^="media-card-"]'),
    ).toHaveCount(1);
  } finally {
    await app.close();
  }
});
