import { useEffect, useState } from 'react';
import type {
  BackupPackageProgress,
  BackupSummary,
  BackupView,
} from '@workbench/shared/backup/backup';
import { formatBytes, formatUpdateTime } from '../lib/update';
import { backupKindLabel } from '../lib/backup';
import { BackupRestorePanel } from './BackupRestorePanel';
import { EmptyState, StatusPill } from './ui';

type VerifyState = {
  state: 'checking' | 'ok' | 'fail';
  message?: string;
};

interface BackupHistoryListProps {
  backups: BackupSummary[];
  currentAppVersion: string;
  latestPath: string | null;
  onView: (view: BackupView) => void;
  onError: (message: string) => void;
  onRestoreNotice: (message: string) => void;
}

export function BackupHistoryList({
  backups,
  currentAppVersion,
  latestPath,
  onView,
  onError,
  onRestoreNotice,
}: BackupHistoryListProps) {
  const api = window.workbench?.backup;
  const [confirmPath, setConfirmPath] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [verifyMap, setVerifyMap] = useState<Record<string, VerifyState>>({});
  const [exporting, setExporting] = useState<string | null>(null);
  const [exportProgress, setExportProgress] =
    useState<BackupPackageProgress | null>(null);

  useEffect(() => {
    if (!api) return undefined;
    return api.onPackageProgress((next) => {
      if (next.kind === 'export') setExportProgress(next);
    });
  }, [api]);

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

  const runExport = async (backupPath: string): Promise<void> => {
    if (!api) return;
    onError('');
    onRestoreNotice('');
    setExporting(backupPath);
    try {
      const result = await api.exportPackage(backupPath);
      if (result.ok && result.path) {
        onRestoreNotice(`已导出整包：${result.path}`);
      }
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setExporting(null);
      setExportProgress(null);
    }
  };

  const openBackupFolder = async (backupPath: string): Promise<void> => {
    if (!api) return;
    onError('');
    try {
      await api.openBackupFolder(backupPath);
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const doDelete = async (backupPath: string): Promise<void> => {
    if (!api) return;
    onError('');
    setDeleting(backupPath);
    try {
      onView(await api.deleteBackup(backupPath));
      setConfirmDelete(null);
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setDeleting(null);
    }
  };

  if (backups.length === 0) {
    return (
      <EmptyState
        title="还没有备份"
        description="点击「立即备份」生成第一份，或等待每日自动备份。"
      />
    );
  }

  return (
    <div className="setting-list backup-history" data-testid="backup-list">
      {backups.map((item, index) => (
        <div className="setting-row" key={item.path} data-testid="backup-item">
          <div className="setting-text">
            <strong>
              {formatUpdateTime(item.createdAt) || item.createdAt}
            </strong>
            <small>
              {backupKindLabel(item.kind)} ·{' '}
              {formatBytes(item.totalBytes) || '—'} · {item.fileCount} 个文件 /{' '}
              {item.dbCount} 个库
              {item.durationMs
                ? ` · 耗时 ${Math.max(1, Math.round(item.durationMs / 1000))} 秒`
                : ''}
              {item.appVersion
                ? ` · 来自 v${item.appVersion}`
                : ' · 来自 未知版本'}
            </small>
            {item.compatible === false ? (
              <small className="muted" data-testid={`backup-incompatible-${index}`}>
                备份格式 v{item.format ?? '?'} 与当前应用不兼容，请升级应用或使用对应版本恢复
              </small>
            ) : null}
            {(item.copiedFiles ?? 0) > 0 || (item.linkedFiles ?? 0) > 0 ? (
              <small className="muted">
                变化 {item.copiedFiles ?? 0} 个文件（
                {formatBytes(item.copiedBytes ?? 0) || '0 B'}）
                {(item.linkedBytes ?? 0) > 0
                  ? ` · 复用节省 ${formatBytes(item.linkedBytes ?? 0)}`
                  : ''}
              </small>
            ) : null}
          </div>
          {item.compatible === false && (
            <StatusPill tone="warning">格式不兼容</StatusPill>
          )}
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
              !api ||
              item.compatible === false ||
              deleting !== null ||
              verifyMap[item.path]?.state === 'checking'
            }
            title={verifyMap[item.path]?.message}
          >
            {verifyMap[item.path]?.state === 'checking' ? '校验中…' : '校验'}
          </button>
          <button
            className="btn secondary"
            data-testid={`backup-export-${index}`}
            onClick={() => void runExport(item.path)}
            disabled={
              !api ||
              item.compatible === false ||
              deleting !== null ||
              exporting !== null
            }
          >
            {exporting === item.path ? '导出中…' : '导出整包'}
          </button>
          {exporting === item.path && (
            <button
              className="btn secondary"
              data-testid={`backup-export-cancel-${index}`}
              onClick={() => void api?.cancelPackage()}
            >
              取消导出
            </button>
          )}
          {exporting === item.path && exportProgress && (
            <small className="muted" data-testid="backup-export-progress">
              {exportProgress.filesDone}/{exportProgress.filesTotal}
            </small>
          )}
          <button
            className="btn secondary"
            data-testid={`backup-open-${index}`}
            onClick={() => void openBackupFolder(item.path)}
            disabled={!api || deleting !== null}
          >
            打开文件夹
          </button>
          {confirmDelete === item.path ? (
            <div className="setting-text">
              <small className="muted" data-testid="backup-delete-warning">
                {backups.length === 1
                  ? '这是最后一份备份，删除后将没有可用恢复点。'
                  : item.path === latestPath
                    ? '这是最近一次成功备份，删除后健康状态会回退到更早的备份。'
                    : '删除后会移入隔离区，7 天后物理删除。'}
              </small>
              <div className="button-row">
                <button
                  className="btn danger"
                  data-testid="backup-delete-confirm"
                  onClick={() => void doDelete(item.path)}
                  disabled={!api || deleting === item.path}
                >
                  {deleting === item.path ? '删除中…' : '确认删除'}
                </button>
                <button
                  className="btn secondary"
                  onClick={() => setConfirmDelete(null)}
                >
                  取消
                </button>
              </div>
            </div>
          ) : (
            <button
              className="btn secondary"
              data-testid={`backup-delete-${index}`}
              onClick={() => {
                onError('');
                setConfirmPath(null);
                setConfirmDelete(item.path);
              }}
              disabled={!api || deleting !== null}
            >
              删除
            </button>
          )}
          {confirmPath === item.path ? (
            <BackupRestorePanel
              item={item}
              currentAppVersion={currentAppVersion}
              onError={onError}
              onRestoreNotice={onRestoreNotice}
              onCancel={() => setConfirmPath(null)}
            />
          ) : (
            <button
              className="btn secondary"
              data-testid={`backup-restore-${index}`}
              onClick={() => {
                onError('');
                onRestoreNotice('');
                setConfirmDelete(null);
                setConfirmPath(item.path);
              }}
              disabled={
                !api || item.compatible === false || deleting !== null
              }
            >
              恢复
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
