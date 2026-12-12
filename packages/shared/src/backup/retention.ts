/** GFS 保留选择的公共实现：宿主清理与主进程清理预览共用。 */

export interface RetentionPolicy {
  daily: number;
  weekly: number;
  monthly: number;
}

export interface RetentionEntry {
  dir: string;
  createdAt: number;
}

function weekKey(ms: number): string {
  const date = new Date(ms);
  const offset = (date.getDay() + 6) % 7; // 周一为一周起点
  const monday = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() - offset,
  );
  return `${monday.getFullYear()}-${monday.getMonth() + 1}-${monday.getDate()}`;
}

function monthKey(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${date.getMonth() + 1}`;
}

/**
 * GFS 保留选择：最近 daily 份 + 每周最新 1 份（最近 weekly 周）+ 每月最新 1 份
 * （最近 monthly 月）。autos 必须按 createdAt 降序。manual 不在此列。
 */
export function selectAutoKeep<T extends RetentionEntry>(
  autos: T[],
  retention: RetentionPolicy,
): Set<string> {
  const keep = new Set<string>();
  const daily = Math.max(0, retention.daily);
  const weekly = Math.max(0, retention.weekly);
  const monthly = Math.max(0, retention.monthly);

  for (const entry of autos.slice(0, daily)) keep.add(entry.dir);

  const weeks = new Map<string, string>();
  for (const entry of autos) {
    const key = weekKey(entry.createdAt);
    if (!weeks.has(key)) weeks.set(key, entry.dir);
  }
  let count = 0;
  for (const dir of weeks.values()) {
    if (count >= weekly) break;
    keep.add(dir);
    count += 1;
  }

  const months = new Map<string, string>();
  for (const entry of autos) {
    const key = monthKey(entry.createdAt);
    if (!months.has(key)) months.set(key, entry.dir);
  }
  count = 0;
  for (const dir of months.values()) {
    if (count >= monthly) break;
    keep.add(dir);
    count += 1;
  }

  return keep;
}
