import path from 'node:path';
import { autoUpdater, CancellationToken } from 'electron-updater';
import { E2eUpdater } from './update-fake';
import { UpdateService } from './update-service';
import { fetchGitHubReleaseNotes } from './update-release-notes';
import { UpdateSettingsStore } from './update-settings';
import {
  UPDATE_RELEASE_BASE_URL,
  type UpdaterLike,
} from './update-types';

interface CreateUpdateServiceOptions {
  profileDir: string;
  currentVersion: string;
  isPackaged: boolean;
  e2e: boolean;
}

export async function createUpdateService(
  options: CreateUpdateServiceOptions,
): Promise<UpdateService> {
  const settings = new UpdateSettingsStore(
    path.join(options.profileDir, 'data', 'update'),
  );
  autoUpdater.logger = console;
  return new UpdateService({
    updater: options.e2e
      ? new E2eUpdater()
      : (autoUpdater as unknown as UpdaterLike),
    currentVersion: options.currentVersion,
    isPackaged: options.isPackaged,
    preferences: await settings.load(),
    savePreferences: (preferences) => settings.save(preferences),
    releaseBaseUrl: UPDATE_RELEASE_BASE_URL,
    fetchReleaseNotes: fetchGitHubReleaseNotes,
    createCancellationToken: () => {
      const token = new CancellationToken();
      return { token, cancel: () => token.cancel() };
    },
  });
}
