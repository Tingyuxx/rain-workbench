import {
  formatDisplayVersion,
  normalizeUpdatePreferences,
  type UpdatePreferences,
  type UpdateState,
} from '@workbench/shared/update/update';
import {
  describeUpdateError,
  downloadDescriptorOf,
  markAttempt,
  markFailure,
  markSuccess,
  normalizeReleaseNotes,
  updateSizeOf,
  type DownloadDescriptor,
  type UpdateInfoLike,
  type UpdateProgressLike,
  type UpdateServiceOptions,
  type UpdaterLike,
} from './update-types';
import { DownloadController } from './update-download';
import { createInitialUpdateState } from './update-initial-state';
import {
  installDownloaded,
  type InstallContext,
} from './update-install';
import {
  hydrateReleaseNotes,
  releaseUrlFor,
} from './update-release-notes';

type Listener = (state: UpdateState) => void;

const EMPTY_UPDATE_META: Partial<UpdateState> = {
  availableVersion: undefined,
  progress: undefined,
  releaseNotes: undefined,
  releaseDate: undefined,
  updateSize: undefined,
  releaseUrl: undefined,
  message: undefined,
  errorStage: undefined,
};

export class UpdateService {
  private readonly updater: UpdaterLike;
  private readonly packaged: boolean;
  private readonly releaseBaseUrl: string;
  private readonly savePreferences?: UpdateServiceOptions['savePreferences'];
  private readonly fetchReleaseNotes?: UpdateServiceOptions['fetchReleaseNotes'];
  private readonly now: () => number;
  private readonly snoozeMs: number;
  private readonly downloadBaseUrl: string;
  private readonly installer?: UpdateServiceOptions['install'];
  private readonly installOnQuitFn?: UpdateServiceOptions['installOnQuit'];
  private readonly downloadController: DownloadController;
  private readonly listeners = new Set<Listener>();
  private preferences: UpdatePreferences;
  private state: UpdateState;
  private descriptor: DownloadDescriptor | null = null;
  private downloadedFilePath: string | null = null;
  private quitInstallCancel: (() => void) | null = null;
  private quitInstallScheduled = false;
  private currentCheckIsBackground = false;
  private installing = false;

  constructor(options: UpdateServiceOptions) {
    this.updater = options.updater;
    this.packaged = options.isPackaged;
    this.releaseBaseUrl = (options.releaseBaseUrl ?? '').replace(/\/$/, '');
    this.savePreferences = options.savePreferences;
    this.fetchReleaseNotes = options.fetchReleaseNotes;
    this.now = options.now ?? Date.now;
    this.snoozeMs = options.snoozeMs ?? 24 * 60 * 60 * 1000;
    this.downloadBaseUrl = this.releaseBaseUrl.replace(/\/tag\/?$/, '/download');
    this.installer = options.install;
    this.installOnQuitFn = options.installOnQuit;

    const initial = createInitialUpdateState({
      packaged: this.packaged,
      currentVersion: options.currentVersion,
      releaseBaseUrl: this.releaseBaseUrl,
      preferences: options.preferences,
    });
    this.preferences = initial.preferences;
    this.state = initial.state;
    this.persist();

    this.downloadController = new DownloadController({
      updater: this.updater,
      now: this.now,
      stallMs: options.downloadStallMs ?? 90_000,
      retryDelayMs: options.downloadRetryDelayMs ?? 3_000,
      maxAttempts: Math.max(1, options.maxDownloadAttempts ?? 2),
      createCancellationToken: options.createCancellationToken,
      downloader: options.downloader,
      getDescriptor: () => this.descriptor,
      onStart: () => {
        this.currentCheckIsBackground = false;
      },
      onDone: (filePath) => {
        this.downloadedFilePath = filePath;
      },
      getState: () => this.getState(),
      patch: (partial) => this.patch(partial),
      fail: (error) => this.fail(error),
    });

    this.updater.autoDownload = false;
    this.updater.autoInstallOnAppQuit = false;
    this.updater.channel = 'latest';

    this.updater.on('checking-for-update', () => {
      this.patch({ phase: 'checking', message: undefined, errorStage: undefined });
    });
    this.updater.on('update-available', (info: UpdateInfoLike) => {
      this.applyAvailable(info);
    });
    this.updater.on('update-not-available', () => {
      this.applyPreferences(markSuccess(this.preferences, this.nowIso()));
      this.descriptor = null;
      this.downloadedFilePath = null;
      this.patch({ phase: 'not-available', ...EMPTY_UPDATE_META });
    });
    this.updater.on('download-progress', (progress: UpdateProgressLike) => {
      // 超时或已完成后迟到的进度不能把状态拉回 downloading
      this.downloadController.handleProgress(progress);
    });
    this.updater.on('update-downloaded', (info: UpdateInfoLike) => {
      this.downloadController.stop();
      this.patch({ phase: 'downloaded', availableVersion: formatDisplayVersion(info.version), message: undefined, errorStage: undefined });
    });
    this.updater.on('error', (error: unknown) => {
      // 下载阶段交给 DownloadController 决定自动重试或最终失败
      if ((this.state.phase as string) !== 'downloading') this.fail(error);
    });
  }

  getState(): UpdateState {
    const progress = this.state.progress ? { ...this.state.progress } : undefined;
    const releaseNotes = this.state.releaseNotes ? [...this.state.releaseNotes] : undefined;
    return { ...this.state, progress, releaseNotes, preferences: { ...this.preferences } };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async setPreferences(
    patch: Partial<UpdatePreferences>,
  ): Promise<UpdateState> {
    this.preferences = normalizeUpdatePreferences({
      ...this.preferences,
      ...patch,
    });
    this.patch({ preferences: { ...this.preferences } });
    this.persist();
    if (this.preferences.autoDownload && this.state.phase === 'available') void this.download();
    return this.getState();
  }

  async check(options: { background?: boolean } = {}): Promise<UpdateState> {
    if (!this.packaged) return this.getState();
    const busy: UpdateState['phase'][] = ['checking', 'downloading', 'paused', 'downloaded', 'installing'];
    if (busy.includes(this.state.phase)) return this.getState();
    // 让上一次下载尝试的迟到结果失效，避免重新检查后被旧错误覆盖
    this.downloadController.stop();

    this.currentCheckIsBackground = options.background === true;
    this.applyPreferences(markAttempt(this.preferences, this.nowIso()));
    this.patch({ phase: 'checking', ...EMPTY_UPDATE_META });

    try {
      const result = await this.updater.checkForUpdates();
      if ((this.state.phase as string) === 'checking') {
        const info = (result as { updateInfo?: UpdateInfoLike } | null)?.updateInfo;
        if (info) this.applyAvailable(info);
        else {
          this.applyPreferences(markSuccess(this.preferences, this.nowIso()));
          this.patch({ phase: 'not-available', ...EMPTY_UPDATE_META });
        }
      }
    } catch (error) {
      // electron-updater 通常先 emit(error) 再 reject；事件已处理时不要重复报错
      if ((this.state.phase as string) === 'checking') this.fail(error);
    }

    return this.getState();
  }

  async download(): Promise<UpdateState> {
    if (this.packaged && this.state.phase === 'available') await this.downloadController.download();
    return this.getState();
  }

  pause(): UpdateState {
    if (this.packaged) this.downloadController.pause();
    return this.getState();
  }

  async resume(): Promise<UpdateState> {
    if (!this.packaged) return this.getState();
    await this.downloadController.resume();
    return this.getState();
  }

  cancelDownload(): UpdateState {
    if (this.packaged) this.downloadController.cancel();
    return this.getState();
  }

  async retryDownload(): Promise<UpdateState> {
    const { phase, errorStage, availableVersion } = this.state;
    if (this.packaged && phase === 'error' && errorStage === 'download' && availableVersion) {
      await this.downloadController.retry();
    }
    return this.getState();
  }

  install(): UpdateState {
    return installDownloaded(this.installContext());
  }

  installOnQuit(): UpdateState {
    if (!this.packaged || this.state.phase !== 'downloaded') return this.getState();
    if (!this.quitInstallScheduled) {
      if (this.downloadedFilePath && this.installOnQuitFn) {
        this.quitInstallCancel = this.installOnQuitFn(this.downloadedFilePath) ?? null;
        this.quitInstallScheduled = true;
      } else this.updater.autoInstallOnAppQuit = true;
    }
    this.patch({ message: '将在退出应用时安装更新' });
    return this.getState();
  }

  async snooze(): Promise<UpdateState> {
    if (!this.state.availableVersion || this.state.phase !== 'available') return this.getState();
    return this.applyDeferral(
      {
        snoozeVersion: this.state.availableVersion,
        snoozeUntil: new Date(this.now() + this.snoozeMs).toISOString(),
      },
      'snoozed',
      `已稍后提醒 ${this.state.availableVersion}`,
    );
  }

  async skipVersion(): Promise<UpdateState> {
    if (!this.state.availableVersion || this.state.phase !== 'available') return this.getState();
    return this.applyDeferral(
      {
        skippedVersion: this.state.availableVersion,
        snoozeVersion: null,
        snoozeUntil: null,
      },
      'skipped',
      `已跳过 ${this.state.availableVersion}`,
    );
  }

  async unskip(): Promise<UpdateState> {
    this.applyDeferral(
      { skippedVersion: null, snoozeVersion: null, snoozeUntil: null },
      'idle',
      '已取消跳过，可重新检查更新',
    );
    return this.check();
  }

  private applyAvailable(info: UpdateInfoLike): void {
    this.applyPreferences(markSuccess(this.preferences, this.nowIso()));
    const version = formatDisplayVersion(info.version);
    // generic 更新源不返回 tag，用发布 tag 规则（vYYYY.MM.DD.N）兜底
    this.descriptor = downloadDescriptorOf({ ...info, tag: info.tag ?? version }, this.downloadBaseUrl);
    this.downloadedFilePath = null;
    const notes = normalizeReleaseNotes(info.releaseNotes);
    this.patch({
      availableVersion: version,
      releaseNotes: notes,
      releaseDate: info.releaseDate,
      updateSize: updateSizeOf(info),
      releaseUrl: releaseUrlFor(this.releaseBaseUrl, version),
      canPause: this.descriptor !== null,
      progress: undefined,
      message: undefined,
      errorStage: undefined,
    });
    if (!notes && this.fetchReleaseNotes) {
      void hydrateReleaseNotes({
        version,
        fetchNotes: this.fetchReleaseNotes,
        getState: () => this.getState(),
        patch: (partial) => this.patch(partial),
      });
    }

    if (this.preferences.skippedVersion === version) {
      this.patch({ phase: 'skipped', message: `已跳过 ${version}` });
      return;
    }
    const snoozedUntil = this.preferences.snoozeUntil ? Date.parse(this.preferences.snoozeUntil) : 0;
    if (this.currentCheckIsBackground && this.preferences.snoozeVersion === version && snoozedUntil > this.now()) {
      this.patch({ phase: 'snoozed', message: `已稍后提醒 ${version}` });
      return;
    }

    this.patch({ phase: 'available' });
    if (this.preferences.autoDownload) {
      void this.download();
    }
  }

  private fail(error: unknown): void {
    this.installing = false;
    const phase = this.state.phase as string;
    const checking = phase === 'checking';
    const errorStage = checking ? 'check' : phase === 'downloading' ? 'download' : phase === 'installing' ? 'install' : undefined;
    if (checking) this.applyPreferences(markFailure(this.preferences));
    const backgroundCheck = this.currentCheckIsBackground && checking;
    if (backgroundCheck) {
      this.patch({ phase: 'idle', message: '自动检查失败，可手动重试' });
      return;
    }
    if (this.state.phase === 'error') return;

    this.patch({
      phase: 'error',
      message: `更新失败：${describeUpdateError(error)}`,
      errorStage,
    });
  }

  private installContext(): InstallContext {
    return {
      packaged: this.packaged,
      state: this.state,
      installing: this.installing,
      downloadedFilePath: this.downloadedFilePath,
      installer: this.installer,
      installOnQuit: this.installOnQuitFn,
      beforeInstall: () => {
        this.quitInstallCancel?.();
        this.quitInstallCancel = null;
        this.quitInstallScheduled = false;
      },
      fallbackInstall: () => this.updater.quitAndInstall(false, true),
      fallbackInstallOnQuit: () => { this.updater.autoInstallOnAppQuit = true; },
      getState: () => this.getState(),
      patch: (partial) => this.patch(partial),
      fail: (error) => this.fail(error),
      setInstalling: (value) => { this.installing = value; },
    };
  }

  private applyDeferral(
    patch: Partial<UpdatePreferences>,
    phase: UpdateState['phase'],
    message: string,
  ): UpdateState {
    this.preferences = { ...this.preferences, ...patch };
    this.patch({ phase, message, preferences: { ...this.preferences } });
    this.persist();
    return this.getState();
  }

  private nowIso(): string {
    return new Date(this.now()).toISOString();
  }

  private applyPreferences(preferences: UpdatePreferences): void {
    this.preferences = preferences;
    this.patch({ preferences: { ...this.preferences } });
    this.persist();
  }

  private persist(): void {
    if (!this.savePreferences) return;
    void Promise.resolve(this.savePreferences(this.preferences)).catch(
      (error) => {
        console.warn('[update] 保存更新偏好失败：', error);
      },
    );
  }

  private patch(partial: Partial<UpdateState>): void {
    const next = { ...this.state, ...partial };
    if (JSON.stringify(next) === JSON.stringify(this.state)) return;

    this.state = next;
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch (error) {
        console.error('[update] 状态订阅者异常：', error);
      }
    }
  }
}
