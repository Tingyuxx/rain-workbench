export type UpdatePhase =
  | 'idle'
  | 'disabled'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'skipped'
  | 'snoozed'
  | 'downloading'
  | 'paused'
  | 'downloaded'
  | 'installing'
  | 'error';

export interface UpdateProgress {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

export interface UpdatePreferences {
  autoCheck: boolean;
  autoDownload: boolean;
  downloadSegments: number;
  downloadMirror: string | null;
  skippedVersion: string | null;
  snoozeVersion: string | null;
  snoozeUntil: string | null;
  lastCheckedAt: string | null;
  lastAttemptAt: string | null;
  lastCheckFailed: boolean;
  lastRunVersion: string | null;
}

export const DEFAULT_UPDATE_PREFERENCES: UpdatePreferences = {
  autoCheck: true,
  autoDownload: false,
  downloadSegments: 4,
  downloadMirror: null,
  skippedVersion: null,
  snoozeVersion: null,
  snoozeUntil: null,
  lastCheckedAt: null,
  lastAttemptAt: null,
  lastCheckFailed: false,
  lastRunVersion: null,
};

export interface UpdateState {
  phase: UpdatePhase;
  currentVersion: string;
  availableVersion?: string;
  progress?: UpdateProgress;
  message?: string;
  releaseNotes?: string[];
  releaseDate?: string;
  updateSize?: number;
  releaseUrl?: string;
  currentReleaseUrl?: string;
  updatedFromVersion?: string;
  errorStage?: 'check' | 'download' | 'install';
  canPause?: boolean;
  preferences: UpdatePreferences;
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

/** 兼容旧偏好文件或手写配置，避免把非法值带进状态。 */
export function normalizeUpdatePreferences(
  value: unknown,
): UpdatePreferences {
  const record =
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)
      : {};
  const text = (input: unknown): string | null =>
    typeof input === 'string' && input.trim() ? input.slice(0, 200) : null;
  const mirror =
    typeof record.downloadMirror === 'string'
      ? record.downloadMirror.trim().slice(0, 500)
      : '';
  return {
    autoCheck:
      typeof record.autoCheck === 'boolean'
        ? record.autoCheck
        : DEFAULT_UPDATE_PREFERENCES.autoCheck,
    autoDownload:
      typeof record.autoDownload === 'boolean'
        ? record.autoDownload
        : DEFAULT_UPDATE_PREFERENCES.autoDownload,
    downloadSegments:
      typeof record.downloadSegments === 'number' &&
      Number.isFinite(record.downloadSegments)
        ? Math.min(8, Math.max(1, Math.round(record.downloadSegments)))
        : DEFAULT_UPDATE_PREFERENCES.downloadSegments,
    downloadMirror: mirror.startsWith('https://') ? mirror : null,
    skippedVersion: text(record.skippedVersion),
    snoozeVersion: text(record.snoozeVersion),
    snoozeUntil: text(record.snoozeUntil),
    lastCheckedAt: text(record.lastCheckedAt),
    lastAttemptAt: text(record.lastAttemptAt),
    lastCheckFailed:
      typeof record.lastCheckFailed === 'boolean'
        ? record.lastCheckFailed
        : DEFAULT_UPDATE_PREFERENCES.lastCheckFailed,
    lastRunVersion: text(record.lastRunVersion),
  };
}
