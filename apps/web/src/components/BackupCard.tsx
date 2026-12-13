import { useEffect, useState } from 'react';
import type {
  BackupPreviewStats,
  BackupProgress,
  BackupView,
} from '@workbench/shared/backup/backup';
import { formatBytes, formatUpdateTime } from '../lib/update';
import {
  backupModuleLabel,
  backupModulePercent,
  backupPercent,
  backupPhaseLabel,
  backupStatusText,
  backupTone,
  formatBackupEta,
  formatBackupSpeed,
} from '../lib/backup';
import { BackupCleanupPreview } from './BackupCleanupPreview';
import { BackupHealthPanel } from './BackupHealthPanel';
import { BackupHistoryList } from './BackupHistoryList';
import { BackupPolicyFields } from './BackupPolicyFields';
import { BackupRunLog } from './BackupRunLog';
import { BackupPackageTools } from './BackupPackageTools';
import { OperationSnapshots } from './OperationSnapshots';
import { useBackupSpeed } from '../lib/use-backup-speed';
import { Card, StatusPill, Switch } from './ui';

interface StrategyPatch {
  retainDaily?: number;
  retainWeekly?: number;
  retainMonthly?: number;
  autoDelayMs?: number;
  mediaMode?: 'all' | 'no-videos' | 'data-only';
  staleAlertDays?: number;
  drillEnabled?: boolean;
  drillIntervalDays?: number;
}

export function BackupCard() {
  const [view, setView] = useState<BackupView | null>(null);
  const [busy, setBusy] = useState<'create' | 'target' | null>(null);
  const [drilling, setDrilling] = useState(false);
  const [error, setError] = useState('');
  const [restoreNotice, setRestoreNotice] = useState('');
  const [progress, setProgress] = useState<BackupProgress | null>(null);
  const [preview, setPreview] = useState<BackupPreviewStats | null>(null);
  const [previewing, setPreviewing] = useState(false);

  useEffect(() => {
    let active = true;
    const api = window.workbench?.backup;
    api
      ?.getState()
      .then((next) => {
        if (active) setView(next);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      });
    const unsubscribe = api?.onState((next) => {
      if (active) setView(next);
    });
    const unsubscribeProgress = api?.onProgress((next) => {
      if (active) setProgress(next);
    });
    return () => {
      active = false;
      unsubscribe?.();
      unsubscribeProgress?.();
    };
  }, []);

  const api = window.workbench?.backup;

  const run = async (
    kind: 'create' | 'target',
    action: () => Promise<BackupView>,
  ): Promise<void> => {
    setError('');
    setBusy(kind);
    try {
      setView(await action());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const toggleEnabled = async (enabled: boolean): Promise<void> => {
    if (!api) return;
    setError('');
    try {
      setView(await api.setEnabled(enabled));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const openFolder = async (): Promise<void> => {
    if (!api) return;
    setError('');
    try {
      await api.openFolder();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const saveStrategy = async (patch: StrategyPatch): Promise<void> => {
    if (!api) return;
    setError('');
    try {
      setView(await api.updateSettings(patch));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const loadPreview = async (): Promise<void> => {
    if (!api) return;
    setError('');
    setPreviewing(true);
    try {
      setPreview(await api.preview());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPreviewing(false);
    }
  };

  const runDrill = async (): Promise<void> => {
    if (!api) return;
    setError('');
    setDrilling(true);
    try {
      const result = await api.drill();
      if (!result.ok) {
        setError(`恢复演练失败：${result.error ?? '未知错误'}`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setDrilling(false);
    }
  };

  const status = view?.status ?? null;
  const settings = view?.settings;
  const backups = view?.backups ?? [];
  const speed = useBackupSpeed(progress);
  const eta =
    progress && speed > 0 && progress.bytesTotal > progress.bytesDone
      ? (progress.bytesTotal - progress.bytesDone) / speed
      : null;

  return (
    <Card
      title="数据备份"
      extra={
        <StatusPill tone={backupTone(status)}>
          <span data-testid="backup-status">{backupStatusText(status)}</span>
        </StatusPill>
      }
      className="backup-card"
      testId="backup-card"
    >
      <div className="update-summary">
        <span className="muted" data-testid="backup-last">
          {status?.lastSuccessAt
            ? `上次成功 ${formatUpdateTime(status.lastSuccessAt)}`
            : '尚未进行备份'}
        </span>
        {status?.lastSize ? (
          <span className="muted">备份大小 {formatBytes(status.lastSize)}</span>
        ) : null}
      </div>

      <div className="update-meta" data-testid="backup-target">
        <span>备份目录</span>
        <span className="muted" data-testid="backup-target-path">
          {settings?.targetDir ?? '读取中…'}
        </span>
      </div>

      {status?.lastError && (
        <p className="notice error" data-testid="backup-error">
          {status.lastError}
        </p>
      )}

      <BackupHealthPanel
        view={view}
        busy={busy !== null}
        drilling={drilling}
        onDrill={() => void runDrill()}
      />

      <div className="button-row">
        <button
          className="btn primary"
          data-testid="backup-create"
          onClick={() => api && run('create', () => api.create())}
          disabled={!api || busy !== null}
        >
          {busy === 'create' ? '备份中…' : '立即备份'}
        </button>
        <button
          className="btn secondary"
          data-testid="backup-preview"
          onClick={() => void loadPreview()}
          disabled={!api || busy !== null || previewing}
        >
          {previewing ? '扫描中…' : '预览变更'}
        </button>
        <button
          className="btn secondary"
          data-testid="backup-choose-target"
          onClick={() => api && run('target', () => api.chooseTarget())}
          disabled={!api || busy !== null}
        >
          选择目录
        </button>
        <button
          className="btn secondary"
          data-testid="backup-open-folder"
          onClick={openFolder}
          disabled={!api}
        >
          打开目录
        </button>
      </div>

      {preview && (
        <div className="notice" data-testid="backup-preview-panel">
          <p>
            {preview.filesTotal === 0 && preview.dbCount === 0
              ? '没有需要备份的文件。'
              : `新增 ${preview.newFiles} 个、修改 ${preview.changedFiles} 个、复用 ${preview.reusedFiles} 个文件；需复制约 ${formatBytes(preview.copyBytes) || '0 B'}，复用节省约 ${formatBytes(preview.reusedBytes) || '0 B'}；数据库 ${preview.dbCount} 个（约 ${formatBytes(preview.dbBytes) || '0 B'}）。`}
          </p>
          <div className="button-row">
            <button
              className="btn primary"
              data-testid="backup-preview-start"
              onClick={() => {
                setPreview(null);
                if (api) void run('create', () => api.create());
              }}
              disabled={!api || busy !== null}
            >
              开始备份
            </button>
            <button
              className="btn secondary"
              data-testid="backup-preview-cancel"
              onClick={() => setPreview(null)}
            >
              取消
            </button>
          </div>
        </div>
      )}

      {busy === 'create' && progress && (
        <>
          <div
            className="progress"
            role="progressbar"
            aria-label="备份总进度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={backupPercent(progress)}
          >
            <div
              className="progress-bar"
              style={{ width: `${backupPercent(progress)}%` }}
            />
          </div>
          <p className="muted" data-testid="backup-progress">
            {backupPhaseLabel(progress.phase)} · {backupPercent(progress)}%（
            {progress.filesDone}/{progress.filesTotal} 个文件）
            {(progress.phase === 'copy' || progress.phase === 'db') &&
            speed > 0
              ? ` · ${formatBackupSpeed(speed)}`
              : ''}
            {(progress.phase === 'copy' || progress.phase === 'db') && eta
              ? ` · 剩余约 ${formatBackupEta(eta)}`
              : ''}
          </p>
          {progress.modules && progress.modules.length > 0 && (
            <div
              className="backup-modules"
              data-testid="backup-modules"
              role="group"
              aria-label="各模块备份进度"
            >
              {progress.modules.map((module) => {
                const percent = backupModulePercent(module);
                return (
                  <div
                    className="backup-module"
                    key={module.id}
                    data-testid={`backup-module-${module.id}`}
                  >
                    <div className="backup-module-head">
                      <span>{backupModuleLabel(module.id)}</span>
                      <span className="muted">
                        {percent}% · {module.filesDone}/{module.filesTotal}{' '}
                        个文件
                      </span>
                    </div>
                    <div
                      className="progress"
                      role="progressbar"
                      aria-label={`${backupModuleLabel(module.id)} 进度`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={percent}
                    >
                      <div
                        className="progress-bar"
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <div className="button-row">
            <button
              className="btn secondary"
              data-testid="backup-cancel"
              onClick={() => api && void api.cancel()}
            >
              取消备份
            </button>
          </div>
        </>
      )}

      <div className="setting-row">
        <div className="setting-text">
          <strong>每日自动备份</strong>
          <small>每天首次启动时自动备份；手动备份永久保留</small>
        </div>
        <Switch
          checked={settings?.enabled ?? true}
          onChange={toggleEnabled}
          label="每日自动备份"
        />
      </div>

      <BackupPolicyFields
        settings={settings}
        onSave={(patch) => void saveStrategy(patch)}
      />

      <BackupCleanupPreview />

      {error && (
        <p className="notice error" data-testid="backup-action-error">
          {error}
        </p>
      )}

      {restoreNotice && (
        <p className="notice" data-testid="backup-restore-notice">
          {restoreNotice}
        </p>
      )}

      <BackupPackageTools onView={setView} />

      <BackupHistoryList
        backups={backups}
        currentAppVersion={view?.currentAppVersion ?? '—'}
        latestPath={status?.lastPath ?? null}
        onView={setView}
        onError={setError}
        onRestoreNotice={setRestoreNotice}
      />

      <OperationSnapshots />

      {view && <BackupRunLog runs={view.runs} storage={view.storage} />}
    </Card>
  );
}
