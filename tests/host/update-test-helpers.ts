import { EventEmitter } from 'node:events';
import { UpdateService } from '../../apps/desktop/src/main/update/update-service';
import type { UpdaterLike } from '../../apps/desktop/src/main/update/update-types';
import {
  DEFAULT_UPDATE_PREFERENCES,
  type UpdatePreferences,
} from '@workbench/shared/update/update';

export class FakeUpdater extends EventEmitter implements UpdaterLike {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  channel: string | null = null;
  checkCalls = 0;
  downloadCalls = 0;
  installCalls: Array<{ isSilent?: boolean; isForceRunAfter?: boolean }> = [];
  checkImpl: () => void = () => {};
  downloadImpl: () => void = () => {};
  checkError: Error | null = null;
  downloadError: Error | null = null;
  installError: Error | null = null;
  emitErrorBeforeThrow = false;
  checkGate: Promise<void> | null = null;
  downloadGate: Promise<void> | null = null;

  async checkForUpdates(): Promise<unknown> {
    this.checkCalls += 1;
    if (this.checkGate) await this.checkGate;
    if (this.checkError) {
      if (this.emitErrorBeforeThrow) this.emit('error', this.checkError);
      throw this.checkError;
    }
    this.checkImpl();
    return null;
  }

  async downloadUpdate(): Promise<unknown> {
    this.downloadCalls += 1;
    if (this.downloadGate) await this.downloadGate;
    if (this.downloadError) throw this.downloadError;
    this.downloadImpl();
    return null;
  }

  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void {
    if (this.installError) {
      const error = this.installError;
      this.installError = null;
      this.emit('error', error);
      return;
    }
    this.installCalls.push({ isSilent, isForceRunAfter });
  }
}

export function createService(
  updater: FakeUpdater,
  options: {
    isPackaged?: boolean;
    currentVersion?: string;
    preferences?: Partial<UpdatePreferences>;
    savePreferences?: (preferences: UpdatePreferences) => void;
    downloadStallMs?: number;
    now?: () => number;
    fetchReleaseNotes?: (
      version: string,
    ) => Promise<{
      notes?: string[];
      publishedAt?: string;
      size?: number;
    } | null>;
  } = {},
): UpdateService {
  return new UpdateService({
    updater,
    currentVersion: options.currentVersion ?? '2026.12.6-1',
    isPackaged: options.isPackaged ?? true,
    preferences: {
      ...DEFAULT_UPDATE_PREFERENCES,
      ...options.preferences,
    },
    savePreferences: options.savePreferences,
    downloadStallMs: options.downloadStallMs,
    now: options.now,
    fetchReleaseNotes: options.fetchReleaseNotes,
    releaseBaseUrl: 'https://github.com/example/releases/tag',
  });
}
