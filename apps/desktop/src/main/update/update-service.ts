import {
  DEFAULT_UPDATE_PREFERENCES,
  formatDisplayVersion,
  normalizeUpdatePreferences,
  type UpdatePreferences,
  type UpdateState,
} from '@workbench/shared/update/update';
import {
  describeUpdateError,
  markAttempt,
  markFailure,
  markSuccess,
  normalizeReleaseNotes,
  updateSizeOf,
  type UpdateInfoLike,
  type UpdateProgressLike,
  type UpdateServiceOptions,
  type UpdaterLike,
} from './update-types';
import { DownloadController } from './update-download';
import {
  hydrateReleaseNotes,
  releaseUrlFor,
} from './update-release-notes';

type Listener = (state: UpdateState) => void;

export class UpdateService {
  private readonly updater: UpdaterLike;
  private readonly packaged: boolean;
  private readonly releaseBaseUrl: string;
  private readonly savePreferences?: UpdateServiceOptions['savePreferences'];
  private readonly fetchReleaseNotes?: UpdateServiceOptions['fetchReleaseNotes'];
  private readonly now: () => number;
  private readonly snoozeMs: number;
  private readonly downloadController: DownloadController;
  private readonly listeners = new Set<Listener>();
  private preferences: UpdatePreferences;
  private state: UpdateState;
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

    const currentVersion = formatDisplayVersion(options.currentVersion);
    const preferences = normalizeUpdatePreferences(
      options.preferences ?? DEFAULT_UPDATE_PREFERENCES,
    );
    const updatedFromVersion =
      preferences.lastRunVersion && preferences.lastRunVersion !== currentVersion
        ? preferences.lastRunVersion
        : undefined;
    this.preferences = { ...preferences, lastRunVersion: currentVersion };
    this.state = {
      phase: this.packaged ? 'idle' : 'disabled',
      currentVersion,
      currentReleaseUrl: releaseUrlFor(this.releaseBaseUrl, currentVersion),
      preferences: { ...this.preferences },
      ...(updatedFromVersion ? { updatedFromVersion } : {}),
      ...(this.packaged ? {} : { message: '开发环境不检查更新' }),
    };
    this.persist();

    this.downloadController = new DownloadController({
      updater: this.updater,
      now: this.now,
      stallMs: options.downloadStallMs ?? 90_000,
      retryDelayMs: options.downloadRetryDelayMs ?? 3_000,
      maxAttempts: Math.max(1, options.maxDownloadAttempts ?? 2),
      createCancellationToken: options.createCancellationToken,
      getState: () => this.getState(),
      patch: (partial) => this.patch(partial),
      fail: (error) => this.fail(error),
      onStart: () => {
        this.currentCheckIsBackground = false;
      },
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
      this.patch({
        phase: 'not-available',
        errorStage: undefined,
        availableVersion: undefined,
        progress: undefined,
        releaseNotes: undefined,
        releaseDate: undefined,
        updateSize: undefined,
        releaseUrl: undefined,
        message: undefined,
      });
    });
    this.updater.on('download-progress', (progress: UpdateProgressLike) => {
      // 超时或已完成后迟到的进度不能把状态拉回 downloading
      this.downloadController.handleProgress(progress);
    });
    this.updater.on('update-downloaded', (info: UpdateInfoLike) => {
      this.downloadController.stop();
      this.patch({
        phase: 'downloaded',
        availableVersion: formatDisplayVersion(info.version),
        message: undefined,
        errorStage: undefined,
      });
    });
    this.updater.on('error', (error: unknown) => {
      // 下载阶段交给 DownloadController 决定自动重试或最终失败
      if ((this.state.phase as string) !== 'downloading') this.fail(error);
    });
  }

  getState(): UpdateState {
    return {
      ...this.state,
      progress: this.state.progress ? { ...this.state.progress } : undefined,
      releaseNotes: this.state.releaseNotes ? [...this.state.releaseNotes] : undefined,
      preferences: { ...this.preferences },
    };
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
    const busy: UpdateState['phase'][] = ['checking', 'downloading', 'downloaded', 'installing'];
    if (busy.includes(this.state.phase)) return this.getState();
    // 让上一次下载尝试的迟到结果失效，避免重新检查后被旧错误覆盖
    this.downloadController.stop();

    this.currentCheckIsBackground = options.background === true;
    this.applyPreferences(markAttempt(this.preferences, this.nowIso()));
    this.patch({
      phase: 'checking',
      availableVersion: undefined,
      progress: undefined,
      releaseNotes: undefined,
      releaseDate: undefined,
      updateSize: undefined,
      releaseUrl: undefined,
      message: undefined,
      errorStage: undefined,
    });

    try {
      const result = await this.updater.checkForUpdates();
      if ((this.state.phase as string) === 'checking') {
        const info = (result as { updateInfo?: UpdateInfoLike } | null)
          ?.updateInfo;
        if (info) this.applyAvailable(info);
        else {
          this.applyPreferences(markSuccess(this.preferences, this.nowIso()));
          this.patch({
            phase: 'not-available',
            message: undefined,
            errorStage: undefined,
          });
        }
      }
    } catch (error) {
      // electron-updater 通常先 emit(error) 再 reject；事件已处理时不要重复报错
      if ((this.state.phase as string) === 'checking') this.fail(error);
    }

    return this.getState();
  }

  async download(): Promise<UpdateState> {
    if (!this.packaged || this.state.phase !== 'available') return this.getState();
    await this.downloadController.download();
    return this.getState();
  }

  async retryDownload(): Promise<UpdateState> {
    const { phase, errorStage, availableVersion } = this.state;
    if (!this.packaged || phase !== 'error' || errorStage !== 'download' || !availableVersion) {
      return this.getState();
    }
    await this.downloadController.retry();
    return this.getState();
  }

  install(): UpdateState {
    if (!this.packaged || this.state.phase !== 'downloaded' || this.installing) {
      return this.getState();
    }

    this.installing = true;
    this.patch({ phase: 'installing', message: '正在重启安装…' });
    try {
      this.updater.quitAndInstall(false, true);
    } catch (error) {
      this.installing = false;
      this.fail(error);
    }
    return this.getState();
  }

  installOnQuit(): UpdateState {
    if (!this.packaged || this.state.phase !== 'downloaded') return this.getState();
    this.updater.autoInstallOnAppQuit = true;
    this.patch({ message: '将在退出应用时安装更新' });
    return this.getState();
  }

  async snooze(): Promise<UpdateState> {
    if (!this.state.availableVersion || this.state.phase !== 'available') return this.getState();
    this.preferences = {
      ...this.preferences,
      snoozeVersion: this.state.availableVersion,
      snoozeUntil: new Date(this.now() + this.snoozeMs).toISOString(),
    };
    this.patch({
      phase: 'snoozed',
      message: `已稍后提醒 ${this.state.availableVersion}`,
      preferences: { ...this.preferences },
    });
    this.persist();
    return this.getState();
  }

  async skipVersion(): Promise<UpdateState> {
    if (!this.state.availableVersion || this.state.phase !== 'available') return this.getState();
    this.preferences = {
      ...this.preferences,
      skippedVersion: this.state.availableVersion,
      snoozeVersion: null,
      snoozeUntil: null,
    };
    this.patch({
      phase: 'skipped',
      message: `已跳过 ${this.state.availableVersion}`,
      preferences: { ...this.preferences },
    });
    this.persist();
    return this.getState();
  }

  async unskip(): Promise<UpdateState> {
    this.preferences = {
      ...this.preferences,
      skippedVersion: null,
      snoozeVersion: null,
      snoozeUntil: null,
    };
    this.patch({
      phase: 'idle',
      message: '已取消跳过，可重新检查更新',
      preferences: { ...this.preferences },
    });
    this.persist();
    return this.state.phase === 'idle' ? this.check() : this.getState();
  }

  private applyAvailable(info: UpdateInfoLike): void {
    this.applyPreferences(markSuccess(this.preferences, this.nowIso()));
    const version = formatDisplayVersion(info.version);
    const notes = normalizeReleaseNotes(info.releaseNotes);
    this.patch({
      availableVersion: version,
      releaseNotes: notes,
      releaseDate: info.releaseDate,
      updateSize: updateSizeOf(info),
      releaseUrl: releaseUrlFor(this.releaseBaseUrl, version),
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
    const snoozedUntil = this.preferences.snoozeUntil
      ? Date.parse(this.preferences.snoozeUntil)
      : 0;
    if (
      this.currentCheckIsBackground &&
      this.preferences.snoozeVersion === version &&
      snoozedUntil > this.now()
    ) {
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
    const errorStage =
      checking
        ? 'check'
        : phase === 'downloading'
          ? 'download'
          : phase === 'installing'
            ? 'install'
            : undefined;
    if (checking) this.applyPreferences(markFailure(this.preferences));
    const backgroundCheck = this.currentCheckIsBackground && checking;
    if (backgroundCheck) {
      this.patch({
        phase: 'idle',
        message: '自动检查失败，可手动重试',
      });
      return;
    }
    if (this.state.phase === 'error') return;

    this.patch({
      phase: 'error',
      message: `更新失败：${describeUpdateError(error)}`,
      errorStage,
    });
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
