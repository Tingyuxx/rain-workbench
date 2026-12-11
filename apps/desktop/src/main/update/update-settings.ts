import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_UPDATE_PREFERENCES,
  normalizeUpdatePreferences,
  type UpdatePreferences,
} from '@workbench/shared/update/update';

/** 更新偏好落盘；读取失败回退默认值，写失败由调用方决定是否提示。 */
export class UpdateSettingsStore {
  private readonly file: string;
  private chain: Promise<void> = Promise.resolve();

  constructor(dir: string) {
    this.file = path.join(dir, 'settings.json');
  }

  async load(): Promise<UpdatePreferences> {
    try {
      const raw = await fs.readFile(this.file, 'utf8');
      return normalizeUpdatePreferences(JSON.parse(raw) as unknown);
    } catch {
      return { ...DEFAULT_UPDATE_PREFERENCES };
    }
  }

  save(preferences: UpdatePreferences): Promise<void> {
    const next = this.chain
      .catch(() => {})
      .then(async () => {
        await fs.mkdir(path.dirname(this.file), { recursive: true });
        const temp = `${this.file}.tmp`;
        await fs.writeFile(
          temp,
          JSON.stringify(preferences, null, 2),
          'utf8',
        );
        await fs.rename(temp, this.file);
      });
    this.chain = next;
    return next;
  }
}
