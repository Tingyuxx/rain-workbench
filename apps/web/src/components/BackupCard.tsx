import { useEffect, useState } from 'react';
import type { BackupView } from '@workbench/shared/backup/backup';
import { formatBytes, formatUpdateTime } from '../lib/update';
import { backupKindLabel, backupStatusText, backupTone } from '../lib/backup';
import { Card, EmptyState, StatusPill, Switch } from './ui';

export function BackupCard() {
  const [view, setView] = useState<BackupView | null>(null);
  const [busy, setBusy] = useState<'create' | 'target' | null>(null);
  const [error, setError] = useState('');
  const [confirmPath, setConfirmPath] = useState<string | null>(null);
  const [restoreNotice, setRestoreNotice] = useState('');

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
    return () => {
      active = false;
      unsubscribe?.();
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
          : '已安排恢复，重启应用后生效。',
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

      <div className="setting-row">
        <div className="setting-text">
          <strong>每日自动备份</strong>
          <small>每天首次启动时自动备份，保留最近 7 份；手动备份永久保留</small>
        </div>
        <Switch
          checked={settings?.enabled ?? true}
          onChange={toggleEnabled}
          label="每日自动备份"
        />
      </div>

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
                </small>
              </div>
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
