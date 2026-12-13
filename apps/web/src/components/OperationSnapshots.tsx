import { useCallback, useEffect, useState } from 'react';
import type { OperationSnapshotSummary } from '@workbench/shared/backup/backup';
import { backupModuleLabel, formatBackupAge } from '../lib/backup';
import { formatBytes } from '../lib/update';

interface PendingAction {
  kind: 'restore' | 'delete';
  item: OperationSnapshotSummary;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 操作前自动快照的独立列表：查看、恢复、打开与删除。 */
export function OperationSnapshots() {
  const api = window.workbench?.backup;
  const [items, setItems] = useState<OperationSnapshotSummary[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);

  const load = useCallback(async (): Promise<void> => {
    if (!api) return;
    try {
      setItems(await api.listOperations());
      setError('');
    } catch (cause) {
      setItems([]);
      setError(message(cause));
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!api) return null;

  const run = async (task: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await task();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  };

  const restore = (item: OperationSnapshotSummary): Promise<void> =>
    run(async () => {
      const result = await api.restoreOperation(item.path);
      setPending(null);
      setNotice(
        result.relaunched
          ? '正在重启以恢复操作快照…'
          : '已安排恢复，重启应用后生效。',
      );
    });

  const remove = (item: OperationSnapshotSummary): Promise<void> =>
    run(async () => {
      await api.deleteOperation(item.path);
      setPending(null);
      await load();
      setNotice('已删除该操作快照。');
    });

  const open = (item: OperationSnapshotSummary): Promise<void> =>
    run(async () => {
      await api.openOperationFolder(item.path);
    });

  return (
    <div className="operation-snapshots" data-testid="backup-operations">
      <div className="operation-snapshots-head">
        <span>操作快照</span>
        <small className="muted">
          危险操作前自动生成，保留最近 20 份。
        </small>
      </div>

      {error && (
        <p className="notice error" data-testid="backup-operations-error">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice" data-testid="backup-operations-notice">
          {notice}
        </p>
      )}

      {items === null ? (
        <small className="muted">读取中…</small>
      ) : items.length === 0 ? (
        <small className="muted" data-testid="backup-operations-empty">
          还没有操作快照。删除笔记、覆盖模板或财务导入时会自动生成。
        </small>
      ) : (
        <div className="operation-snapshot-list">
          {items.map((item, index) => (
            <div
              className="operation-snapshot-row"
              key={item.path}
              data-testid={`backup-operation-${index}`}
            >
              <div className="operation-snapshot-main">
                <span className="operation-snapshot-label">{item.label}</span>
                <span className="muted">{formatBackupAge(item.createdAt)}</span>
                <span className="muted">
                  {item.modules.map(backupModuleLabel).join('、')}
                </span>
                <span className="muted">
                  {formatBytes(item.totalBytes) || '0 KB'}
                </span>
              </div>
              {pending && pending.item.path === item.path ? (
                <div className="button-row">
                  <span className="muted">
                    {pending.kind === 'restore'
                      ? '恢复会覆盖当前该模块数据并重启。'
                      : '删除后无法找回。'}
                  </span>
                  <button
                    className="btn danger"
                    disabled={busy}
                    onClick={() =>
                      void (pending.kind === 'restore'
                        ? restore(item)
                        : remove(item))
                    }
                  >
                    {pending.kind === 'restore' ? '确认恢复' : '确认删除'}
                  </button>
                  <button
                    className="btn secondary"
                    onClick={() => setPending(null)}
                  >
                    取消
                  </button>
                </div>
              ) : (
                <div className="button-row">
                  <button
                    className="btn secondary"
                    data-testid={`backup-operation-restore-${index}`}
                    disabled={busy}
                    onClick={() => setPending({ kind: 'restore', item })}
                  >
                    恢复
                  </button>
                  <button
                    className="btn secondary"
                    data-testid={`backup-operation-open-${index}`}
                    disabled={busy}
                    onClick={() => void open(item)}
                  >
                    打开文件夹
                  </button>
                  <button
                    className="btn secondary"
                    data-testid={`backup-operation-delete-${index}`}
                    disabled={busy}
                    onClick={() => setPending({ kind: 'delete', item })}
                  >
                    删除
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
