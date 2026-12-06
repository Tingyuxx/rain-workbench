export type UpdatePhase =
  | 'idle'
  | 'disabled'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface UpdateProgress {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

export interface UpdateState {
  phase: UpdatePhase;
  currentVersion: string;
  availableVersion?: string;
  progress?: UpdateProgress;
  message?: string;
}

/** 把 semver `2026.12.6-1` 还原成展示用的 `v2026.12.06.1`。 */
export function formatDisplayVersion(version: string): string {
  const match = /^(\d{4})\.(\d{1,2})\.(\d{1,2})-(\d+)$/.exec(version);
  if (!match) {
    return version.startsWith('v') ? version : `v${version}`;
  }

  const [, year, month, day, sequence] = match;
  return `v${year}.${month.padStart(2, '0')}.${day.padStart(2, '0')}.${sequence}`;
}
