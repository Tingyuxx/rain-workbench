import {
  formatDisplayVersion,
  type UpdateState,
} from '@workbench/shared/update/update';

export interface UpdateInfoLike {
  version: string;
}

export interface UpdateProgressLike {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

export interface UpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  channel?: string | null;
  on(event: string, listener: (...args: any[]) => void): unknown;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

export interface UpdateServiceOptions {
  updater: UpdaterLike;
  currentVersion: string;
  isPackaged: boolean;
}

type Listener = (state: UpdateState) => void;

function describeUpdateError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);

  if (/No published versions/i.test(raw)) {
    return '还没有可用的发布版本（请确认最新 Release 含 latest.yml）';
  }
  if (/latest\.yml/i.test(raw)) {
    return '最新 Release 缺少 latest.yml，无法检查更新';
  }
  if (/net::|ENOTFOUND|ETIMEDOUT|ECONNREFUSED|ERR_INTERNET/i.test(raw)) {
    return '网络连接失败，请稍后重试';
  }

  return raw;
}

export class UpdateService {
  private readonly updater: UpdaterLike;
  private readonly packaged: boolean;
  private readonly listeners = new Set<Listener>();
  private state: UpdateState;

  constructor(options: UpdateServiceOptions) {
    this.updater = options.updater;
    this.packaged = options.isPackaged;
    this.state = {
      phase: this.packaged ? 'idle' : 'disabled',
      currentVersion: formatDisplayVersion(options.currentVersion),
      ...(this.packaged ? {} : { message: '开发环境不检查更新' }),
    };

    this.updater.autoDownload = false;
    this.updater.autoInstallOnAppQuit = false;
    this.updater.channel = 'latest';

    this.updater.on('checking-for-update', () => {
      this.patch({ phase: 'checking', message: undefined });
    });
    this.updater.on('update-available', (info: UpdateInfoLike) => {
      this.patch({
        phase: 'available',
        availableVersion: formatDisplayVersion(info.version),
        message: undefined,
      });
    });
    this.updater.on('update-not-available', () => {
      this.patch({
        phase: 'not-available',
        availableVersion: undefined,
        message: undefined,
      });
    });
    this.updater.on('download-progress', (progress: UpdateProgressLike) => {
      this.patch({
        phase: 'downloading',
        progress: {
          percent: Math.round(progress.percent),
          transferred: progress.transferred,
          total: progress.total,
          bytesPerSecond: progress.bytesPerSecond,
        },
      });
    });
    this.updater.on('update-downloaded', (info: UpdateInfoLike) => {
      this.patch({
        phase: 'downloaded',
        availableVersion: formatDisplayVersion(info.version),
        message: undefined,
      });
    });
    this.updater.on('error', (error: unknown) => {
      this.fail(error);
    });
  }

  getState(): UpdateState {
    return {
      ...this.state,
      progress: this.state.progress ? { ...this.state.progress } : undefined,
    };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async check(): Promise<UpdateState> {
    if (!this.packaged) return this.getState();
    if (
      this.state.phase === 'checking' ||
      this.state.phase === 'downloading' ||
      this.state.phase === 'downloaded'
    ) {
      return this.getState();
    }

    this.patch({
      phase: 'checking',
      availableVersion: undefined,
      progress: undefined,
      message: undefined,
    });

    try {
      await this.updater.checkForUpdates();
    } catch (error) {
      this.fail(error);
    }

    return this.getState();
  }

  async download(): Promise<UpdateState> {
    if (!this.packaged || this.state.phase !== 'available') {
      return this.getState();
    }

    this.patch({
      phase: 'downloading',
      progress: {
        percent: 0,
        transferred: 0,
        total: 0,
        bytesPerSecond: 0,
      },
      message: undefined,
    });

    try {
      await this.updater.downloadUpdate();
    } catch (error) {
      this.fail(error);
    }

    return this.getState();
  }

  install(): UpdateState {
    if (!this.packaged || this.state.phase !== 'downloaded') {
      return this.getState();
    }

    this.updater.quitAndInstall(false, true);
    return this.getState();
  }

  private fail(error: unknown): void {
    if (this.state.phase === 'error') return;

    this.patch({
      phase: 'error',
      message: `更新失败：${describeUpdateError(error)}`,
    });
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
