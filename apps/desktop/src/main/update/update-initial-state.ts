import {
  DEFAULT_UPDATE_PREFERENCES,
  formatDisplayVersion,
  normalizeUpdatePreferences,
  type UpdatePreferences,
  type UpdateState,
} from '@workbench/shared/update/update';
import { releaseUrlFor } from './update-release-notes';

interface InitialUpdateStateOptions {
  packaged: boolean;
  currentVersion: string;
  releaseBaseUrl: string;
  preferences?: UpdatePreferences;
}

export function createInitialUpdateState(options: InitialUpdateStateOptions): {
  state: UpdateState;
  preferences: UpdatePreferences;
} {
  const currentVersion = formatDisplayVersion(options.currentVersion);
  const stored = normalizeUpdatePreferences(
    options.preferences ?? DEFAULT_UPDATE_PREFERENCES,
  );
  const updatedFromVersion =
    stored.lastRunVersion && stored.lastRunVersion !== currentVersion
      ? stored.lastRunVersion
      : undefined;
  const preferences = { ...stored, lastRunVersion: currentVersion };
  return {
    preferences,
    state: {
      phase: options.packaged ? 'idle' : 'disabled',
      currentVersion,
      currentReleaseUrl: releaseUrlFor(options.releaseBaseUrl, currentVersion),
      preferences: { ...preferences },
      ...(updatedFromVersion ? { updatedFromVersion } : {}),
      ...(options.packaged ? {} : { message: '开发环境不检查更新' }),
    },
  };
}
