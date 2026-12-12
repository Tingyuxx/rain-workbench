import { useEffect, useState } from 'react';
import type {
  BackupProgress,
  BackupView,
} from '@workbench/shared/backup/backup';
import { formatBytes, formatUpdateTime } from '../lib/update';
import {
  backupKindLabel,
  backupPercent,
  backupPhaseLabel,
  backupStatusText,
  backupTone,
} from '../lib/backup';
import { BackupPolicyFields } from './BackupPolicyFields';
import { Card, EmptyState, StatusPill, Switch } from './ui';

export function BackupCard() {
  const [view, setView] = useState<BackupView | null>(null);
  const [busy, setBusy] = useState<'create' | 'target' | null>(null);
  const [error, setError] = useState('');
  const [confirmPath, setConfirmPath] = useState<string | null>(null);
  const [restoreNotice, setRestoreNotice] = useState('');
  const [progress, setProgress] = useState<BackupProgress | null>(null);
  const [verifyMap, setVerifyMap] = useState<
    Record<string, { state: 'checking' | 'ok' | 'fail'; message?: string }>
  >({});

  useEffect(() => {
    let active = true;
    const api = window.workbench?.backup;
    api
      ?.getState()
      .then((next) => {
        if (active) setView(next);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : String(cause));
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

  const saveStrategy = async (patch: {
    retainDaily?: number;
    retainWeekly?: number;
    retainMonthly?: number;
    autoDelayMs?: number;
    mediaMode?: 'all' | 'no-videos' | 'data-only';
  }): Promise<void> => {
    if (!api) return;
    setError('');
    try {
      setView(await api.updateSettings(patch));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const runVerify = async (backupPath: string): Promise<void> => {
    if (!api) return;
    setVerifyMap((prev) => ({ ...prev, [backupPath]: { state: 'checking' } }));
    try {
      const result = await api.verify(backupPath);
      setVerifyMap((prev) => ({
        ...prev,
        [backupPath]: result.ok
          ? { state: 'ok' }
          : { state: 'fail', message: result.error },
      }));
    } catch (cause) {
      setVerifyMap((prev) => ({
        ...prev,
        [backupPath]: {
          state: 'fail',
          message: cause instanceof Error ? cause.message : String(cause),
        },
      }));
    }
  };

  const doRestore = async (backupPath: string): Promise<void> => {
    if (!api) return;
    setError('');
    setRestoreNotice('');
    try {
      const result = await api.restore(backupPath);
      setConfirmPath(null);
      setRestoreNotice(
        result.relaunched
          ? '正在重启以恢复备份…'
          : '已安排恢复，重启应用后生效（媒体会在启动时自动对账）。',
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const status = view?.status ?? null;
  const settings = view?.settings;
  const backups = view?.backups ?? [];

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

      {busy === 'create' && progress && (
        <>
          <div
            className="progress"
            role="progressbar"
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
          </p>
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

      {backups.length === 0 ? (
        <EmptyState
          title="还没有备份"
          description="点击「立即备份」生成第一份，或等待每日自动备份。"
        />
      ) : (
        <div className="setting-list" data-testid="backup-list">
          {backups.slice(0, 6).map((item, index) => (
            <div className="setting-row" key={item.path} data-testid="backup-item">
              <div className="setting-text">
                <strong>{formatUpdateTime(item.createdAt) || item.createdAt}</strong>
                <small>
                  {backupKindLabel(item.kind)} · {formatBytes(item.totalBytes) || '—'} ·{' '}
                  {item.fileCount} 个文件 / {item.dbCount} 个库
                  {item.durationMs
                    ? ` · 耗时 ${Math.max(1, Math.round(item.durationMs / 1000))} 秒`
                    : ''}
                </small>
                {(item.copiedFiles ?? 0) > 0 || (item.linkedFiles ?? 0) > 0 ? (
                  <small className="muted">
                    变化 {item.copiedFiles ?? 0} 个文件（{formatBytes(item.copiedBytes ?? 0) || '0 B'}）
                    {(item.linkedBytes ?? 0) > 0
                      ? ` · 复用节省 ${formatBytes(item.linkedBytes ?? 0)}`
                      : ''}
                  </small>
                ) : null}
              </div>
              {verifyMap[item.path]?.state === 'ok' && (
                <StatusPill tone="success">校验通过</StatusPill>
              )}
              {verifyMap[item.path]?.state === 'fail' && (
                <StatusPill tone="danger">校验失败</StatusPill>
              )}
              <button
                className="btn secondary"
                data-testid={`backup-verify-${index}`}
                onClick={() => void runVerify(item.path)}
                disabled={
                  !api || verifyMap[item.path]?.state === 'checking'
                }
                title={verifyMap[item.path]?.message}
              >
                {verifyMap[item.path]?.state === 'checking'
                  ? '校验中…'
                  : '校验'}
              </button>
              {confirmPath === item.path ? (
                <div className="button-row">
                  <button
                    className="btn danger"
                    data-testid="backup-restore-confirm"
                    onClick={() => doRestore(item.path)}
                    disabled={!api}
                  >
                    确认恢复并重启
                  </button>
                  <button
                    className="btn secondary"
                    onClick={() => setConfirmPath(null)}
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  className="btn secondary"
                  data-testid={`backup-restore-${index}`}
                  onClick={() => {
                    setError('');
                    setRestoreNotice('');
                    setConfirmPath(item.path);
                  }}
                  disabled={!api}
                >
                  恢复
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
