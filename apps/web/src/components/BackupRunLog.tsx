import { useState } from 'react';
import type {
  BackupRun,
  BackupStorageStats,
} from '@workbench/shared/backup/backup';
import { formatBytes, formatUpdateTime } from '../lib/update';
import { backupKindLabel } from '../lib/backup';
import { StatusPill } from './ui';

interface BackupRunLogProps {
  runs: BackupRun[];
  storage: BackupStorageStats;
}

export function BackupRunLog({ runs, storage }: BackupRunLogProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="backup-runlog" data-testid="backup-runlog">
      <div className="update-meta" data-testid="backup-storage">
        <span>备份占用</span>
        <span className="muted">
          共 {storage.backupCount} 份 · 逻辑大小{' '}
          {formatBytes(storage.logicalBytes) || '0 B'} · 复用节省{' '}
          {formatBytes(storage.linkedBytes) || '0 B'} · 隔离区{' '}
          {storage.trashCount} 项
        </span>
      </div>
      <div className="button-row">
        <button
          className="btn secondary"
          data-testid="backup-runlog-toggle"
          onClick={() => setOpen((value) => !value)}
        >
          {open ? '收起运行记录' : `运行记录（${runs.length}）`}
        </button>
      </div>
      {open &&
        (runs.length === 0 ? (
          <p className="muted">还没有运行记录。</p>
        ) : (
          <div className="setting-list" data-testid="backup-runlog-list">
            {runs.slice(0, 5).map((run, index) => (
              <div className="setting-row" key={`${run.startedAt}-${index}`}>
                <div className="setting-text">
                  <strong>
                    {formatUpdateTime(run.finishedAt) || run.finishedAt}
                  </strong>
                  <small>
                    {backupKindLabel(run.kind)} · 耗时{' '}
                    {Math.max(1, Math.round(run.durationMs / 1000))} 秒
                    {run.ok
                      ? ` · 复制 ${run.copiedFiles ?? 0} 个（${
                          formatBytes(run.copiedBytes ?? 0) || '0 B'
                        }）`
                      : ''}
                    {run.ok && (run.linkedBytes ?? 0) > 0
                      ? ` · 复用节省 ${formatBytes(run.linkedBytes ?? 0)}`
                      : ''}
                    {run.evicted ? ` · 腾空间删除 ${run.evicted} 份` : ''}
                  </small>
                  {!run.ok && run.error ? (
                    <small className="muted" data-testid="backup-runlog-error">
                      {run.error}
                    </small>
                  ) : null}
                </div>
                {run.cancelled ? (
                  <StatusPill tone="neutral">已取消</StatusPill>
                ) : run.ok ? (
                  <StatusPill tone="success">成功</StatusPill>
                ) : (
                  <StatusPill tone="danger">失败</StatusPill>
                )}
              </div>
            ))}
          </div>
        ))}
    </div>
  );
}
