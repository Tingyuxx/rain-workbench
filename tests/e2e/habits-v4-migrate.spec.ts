import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchWorkbench } from './launch';

test.setTimeout(120_000);

function logicalToday(): string {
  const date = new Date();
  date.setHours(date.getHours() - 4);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

test('habits v4 migrates v3 data with backup', async () => {
  const profileDir = path.resolve('test-results/e2e-habits-v4-migrate-profile');
  fs.rmSync(profileDir, { recursive: true, force: true });

  const dataDir = path.join(profileDir, 'data', 'habits-store');
  fs.mkdirSync(dataDir, { recursive: true });
  const today = logicalToday();
  const updated = new Date().toISOString();
  const legacy = {
    version: 3,
    records: [
      {
        habitId: 'custom-legacy',
        date: today,
        value: 30,
        note: '旧记录',
        updated,
      },
    ],
    freeRecords: [
      {
        id: 'free-legacy',
        date: today,
        name: '拉伸',
        value: 10,
        unit: '分钟',
        note: '',
        updated,
      },
    ],
    customHabits: [
      {
        id: 'custom-legacy',
        name: '深蹲',
        unit: '个',
        since: today,
        pauses: [{ from: '2025-01-01', to: '2025-01-02' }],
        sort: 0,
        created: `${today}T00:00:00.000Z`,
      },
    ],
  };
  const dataFile = path.join(dataDir, 'data.json');
  fs.writeFileSync(dataFile, JSON.stringify(legacy), 'utf8');

  const launch = () => launchWorkbench(profileDir);

  let app = await launch();

  try {
    let window = await app.firstWindow();
    window.setDefaultTimeout(15_000);
    await window.waitForTimeout(600);
    await window.getByTestId('nav-plugin-habits-ui').click();
    let plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('habits-app')).toBeVisible();
    await expect(plugin.locator('.hv-card')).toHaveCount(1);
    await expect(plugin.getByTestId('habits-finished')).toContainText('深蹲');
    await expect(plugin.getByTestId('habits-finished')).toContainText(
      '今日 30 个',
    );
    await expect(plugin.getByTestId('habits-quick-list')).toContainText(
      '拉伸',
    );
    await expect(plugin.getByTestId('habits-quick-list')).toContainText(
      '10 分钟',
    );

    // 写一次记录触发持久化：迁移备份与 v4 文件在此刻落盘
    const card = plugin.locator('.hv-card').filter({ hasText: '深蹲' });
    await card.locator('[data-testid^="habit-log-"]').click();
    await expect(plugin.getByTestId('habits-value-dialog')).toBeVisible();
    await plugin.getByTestId('habits-value-input').fill('40');
    await plugin.getByTestId('habits-value-save').click();
    await expect(plugin.getByTestId('habits-finished')).toContainText(
      '今日 40 个',
    );

    await app.close();
    app = await launch();

    const files = fs.readdirSync(dataDir);
    expect(files.some((name) => name.startsWith('data.v3.backup.'))).toBe(true);
    const upgraded = JSON.parse(fs.readFileSync(dataFile, 'utf8')) as {
      version: number;
      habits: Array<{ id: string; name: string }>;
      logs: Array<{ habitId: string; value: number }>;
      quickLogs: Array<{ name: string }>;
    };
    expect(upgraded.version).toBe(4);
    expect(upgraded.habits[0]).toMatchObject({
      id: 'custom-legacy',
      name: '深蹲',
    });
    expect(upgraded.logs[0]).toMatchObject({
      habitId: 'custom-legacy',
      value: 40,
    });
    expect(upgraded.quickLogs[0].name).toBe('拉伸');

    // 重启后仍是 v4 数据，没有被重复迁移
    window = await app.firstWindow();
    window.setDefaultTimeout(15_000);
    await window.waitForTimeout(600);
    await window.getByTestId('nav-plugin-habits-ui').click();
    plugin = window.frameLocator('iframe.plugin-frame');
    await expect(plugin.getByTestId('habits-finished')).toContainText('深蹲');
    await expect(plugin.getByTestId('habits-finished')).toContainText(
      '今日 40 个',
    );
    await expect(plugin.getByTestId('habits-quick-list')).toContainText(
      '拉伸',
    );
  } finally {
    await app.close();
  }
});
