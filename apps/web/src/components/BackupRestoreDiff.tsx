import { useEffect, useState } from 'react';
import type {
  BackupModuleId,
  BackupSummary,
  RestoreDiffEntry,
  RestoreDiffSummary,
} from '@workbench/shared/backup/backup';
import { backupModuleLabel, restoreDiffStatusLabel } from '../lib/backup';
import { formatBytes } from '../lib/update';

interface BackupRestoreDiffProps {
  item: BackupSummary;
  mode: 'full' | 'partial';
  /** 部分恢复时选中的模块；完整恢复传 undefined */
  modules?: BackupModuleId[];
}

interface DiffState {
  loading: boolean;
  data?: RestoreDiffSummary;
  error?: string;
}

function diffSizeText(entry: RestoreDiffEntry): string {
  if (entry.status === 'added') {
    return entry.backupSize !== undefined ? `+${formatBytes(entry.backupSize)}` : '';
  }
  if (entry.status === 'deleted') {
    return entry.currentSize !== undefined
      ? `−${formatBytes(entry.currentSize)}`
      : '';
  }
  const from =
    entry.currentSize !== undefined ? formatBytes(entry.currentSize) : '?';
  const to =
    entry.backupSize !== undefined ? formatBytes(entry.backupSize) : '?';
  return `${from} → ${to}`;
}

/** 恢复前差异预览：拉取「该备份 vs 当前数据」的文件级变化。 */
export function BackupRestoreDiff({
  item,
  mode,
  modules,
}: BackupRestoreDiffProps) {
  const api = window.workbench?.backup;
  const [state, setState] = useState<DiffState>({ loading: true });

  useEffect(() => {
    if (!api) {
      setState({ loading: false, error: '当前环境不支持差异预览' });
      return;
    }
    let cancelled = false;
    setState({ loading: true });
    const timer = setTimeout(() => {
      const request =
        mode === 'full'
          ? api.previewRestore(item.path)
          : api.previewRestore(item.path, modules ?? []);
      request
        .then((data) => {
          if (!cancelled) setState({ loading: false, data });
        })
        .catch((error: unknown) => {
          if (!cancelled) {
            setState({
              loading: false,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [api, item.path, mode, modules]);

  if (!api) return null;

  if (state.loading) {
    return (
      <small className="muted" data-testid="backup-restore-diff-loading">
        正在比对差异…
      </small>
    );
  }

  if (state.error) {
    return (
      <small className="muted" data-testid="backup-restore-diff-error">
        无法生成差异预览：{state.error}
      </small>
    );
  }

  const diff = state.data;
  if (!diff) return null;

  const total = diff.added + diff.modified + diff.deleted;
  const totalBytes = diff.addedBytes + diff.modifiedBytes + diff.deletedBytes;
  const bytesNote =
    total > 0 && totalBytes > 0 ? `，合计约 ${formatBytes(totalBytes)}` : '';
  const summary =
    total === 0
      ? '当前数据与该备份一致，恢复不会改变文件。'
      : `将新增 ${diff.added}、修改 ${diff.modified}、删除 ${diff.deleted} 个文件`;
  const unchangedNote =
    total > 0 && diff.unchanged > 0 ? `（另有 ${diff.unchanged} 个无变化）` : '';
  const hasDatabase = diff.entries.some((entry) => entry.database);

  return (
    <div className="backup-diff" data-testid="backup-restore-diff">
      <div
        className="backup-diff-summary"
        data-testid="backup-restore-diff-summary"
      >
        {summary}
        {bytesNote}
        {unchangedNote}
      </div>
      {diff.unverified > 0 && (
        <small className="muted">
          有 {diff.unverified} 处无法完整读取，结果可能不完整。
        </small>
      )}
      {hasDatabase && (
        <small className="muted">
          数据库按整库快照替换；即使数据未变，也可能显示为修改。
        </small>
      )}
      {diff.entries.length > 0 && (
        <div className="backup-diff-list" role="list">
          {diff.entries.map((entry) => (
            <div
              className="backup-diff-row"
              role="listitem"
              key={`${entry.status}:${entry.relative}`}
            >
              <span className={`backup-diff-status ${entry.status}`}>
                {restoreDiffStatusLabel(entry.status)}
              </span>
              <span className="backup-diff-module muted">
                {backupModuleLabel(entry.module)}
              </span>
              {entry.database && (
                <span className="backup-diff-tag">数据库</span>
              )}
              <span className="backup-diff-path" title={entry.relative}>
                {entry.relative}
              </span>
              <span className="backup-diff-size">{diffSizeText(entry)}</span>
            </div>
          ))}
        </div>
      )}
      {diff.truncated && (
        <small className="muted">
          仅显示前 {diff.entries.length} 项变化。
        </small>
      )}
    </div>
  );
}
