import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  fullyParallel: false,
  // 每个 spec 使用独立 profile；实测 5 并发收益很小且更吃 CPU，维持 3
  workers: 3,
  reporter: 'list',
  retries: process.env.CI ? 1 : 0,
  use: {
    trace: 'on-first-retry',
  },
});
