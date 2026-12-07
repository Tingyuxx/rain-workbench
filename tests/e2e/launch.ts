import {
  _electron as electron,
  type ElectronApplication,
} from '@playwright/test';

/**
 * 统一的 E2E 启动入口：固定带上 WORKBENCH_E2E，
 * 让主进程把窗口移到屏幕外并跳过任务栏，不打扰用户。
 */
export function launchWorkbench(
  profileDir: string,
  env: Record<string, string> = {},
): Promise<ElectronApplication> {
  return electron.launch({
    args: ['.'],
    env: {
      ...process.env,
      WORKBENCH_PROFILE_DIR: profileDir,
      WORKBENCH_E2E: '1',
      ...env,
    } as Record<string, string>,
  });
}
