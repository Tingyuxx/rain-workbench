import { useState } from 'react';
import type { BackupSummary } from '@workbench/shared/backup/backup';
import { formatBytes, formatUpdateTime } from '../lib/update';
import { backupKindLabel } from '../lib/backup';
import { EmptyState, StatusPill } from './ui';

type VerifyState = {
  state: 'checking' | 'ok' | 'fail';
  message?: string;
};

interface BackupHistoryListProps {
  backups: BackupSummary[];
  currentAppVersion: string;
  onError: (message: string) => void;
  onRestoreNotice: (message: string) => void;
}

export function BackupHistoryList({
  backups,
  currentAppVersion,
  onError,
  onRestoreNotice,
}: BackupHistoryListProps) {
  const api = window.workbench?.backup;
  const [confirmPath, setConfirmPath] = useState<string | null>(null);
  const [verifyMap, setVerifyMap] = useState<Record<string, VerifyState>>({});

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
    onError('');
    onRestoreNotice('');
    try {
      const result = await api.restore(backupPath);
      setConfirmPath(null);
      onRestoreNotice(
        result.relaunched
          ? '正在重启以恢复备份…'
          : '已安排恢复，重启应用后生效（媒体会在启动时自动对账）。',
      );
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : String(cause));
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
    <div className="setting-list" data-testid="backup-list">
      {backups.slice(0, 6).map((item, index) => (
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
              verifyMap[item.path]?.state === 'checking'
            }
            title={verifyMap[item.path]?.message}
          >
            {verifyMap[item.path]?.state === 'checking' ? '校验中…' : '校验'}
          </button>
          {confirmPath === item.path ? (
            <div className="setting-text">
              <small className="muted" data-testid="backup-restore-version">
                恢复会覆盖当前数据；此备份创建于{' '}
                {item.appVersion ? `v${item.appVersion}` : '未知版本'}（当前{' '}
                {`v${currentAppVersion}`}）。
              </small>
              <div className="button-row">
                <button
                  className="btn danger"
                  data-testid="backup-restore-confirm"
                  onClick={() => void doRestore(item.path)}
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
            </div>
          ) : (
            <button
              className="btn secondary"
              data-testid={`backup-restore-${index}`}
              onClick={() => {
                onError('');
                onRestoreNotice('');
                setConfirmPath(item.path);
              }}
              disabled={!api || item.compatible === false}
            >
              恢复
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
