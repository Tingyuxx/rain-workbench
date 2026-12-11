import fs from 'node:fs/promises';
import path from 'node:path';

/** 在 data.json 同目录写一份带时间戳的 JSON 备份，用于迁移与导入前回退。 */
export async function writeHabitBackup(
  dataPath: string,
  prefix: string,
  content: string,
): Promise<string> {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.dirname(dataPath);
  const target = path.join(dir, `${prefix}.${stamp}.json`);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(target, content, 'utf8');
  return target;
}
