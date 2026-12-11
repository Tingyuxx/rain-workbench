import path from 'node:path';
import { app, shell } from 'electron';
import { autoUpdater, CancellationToken } from 'electron-updater';
import { E2eDownloader, E2eUpdater } from './update-fake';
import { UpdateService } from './update-service';
import { fetchGitHubReleaseNotes } from './update-release-notes';
import { UpdateSettingsStore } from './update-settings';
import {
  UPDATE_RELEASE_BASE_URL,
  type UpdaterLike,
} from './update-types';
import { cleanupStaleDownloads } from './update-http-downloader';
import { AdaptiveUpdateDownloader } from './update-downloader';
import { electronRequestFactory } from './update-net-request';
import { runInstaller } from './update-installer';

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
  const cacheDir = path.join(options.profileDir, 'data', 'update', 'cache');
  void cleanupStaleDownloads(cacheDir, 7 * 24 * 60 * 60 * 1000);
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
    downloader: options.e2e
      ? new E2eDownloader()
      : new AdaptiveUpdateDownloader(cacheDir, electronRequestFactory),
    install: options.e2e
      ? () => {}
      : (filePath) => runInstaller(filePath, { app, shell }),
    installOnQuit: options.e2e
      ? () => {}
      : (filePath) => {
          const handler = (): void => {
            runInstaller(filePath, { app, shell }, { quit: false });
          };
          app.once('will-quit', handler);
          return () => app.removeListener('will-quit', handler);
        },
    createCancellationToken: () => {
      const token = new CancellationToken();
      return { token, cancel: () => token.cancel() };
    },
  });
}
