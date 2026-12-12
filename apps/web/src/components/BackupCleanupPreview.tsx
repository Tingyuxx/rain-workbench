import { useState } from 'react';
import type { BackupCleanupPreview as CleanupPreview } from '@workbench/shared/backup/backup';
import { formatBytes, formatUpdateTime } from '../lib/update';

export function BackupCleanupPreview() {
  const api = window.workbench?.backup;
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<CleanupPreview | null>(null);
  const [error, setError] = useState('');

  const load = async (): Promise<void> => {
    if (!api) return;
    setLoading(true);
    setError('');
    try {
      setPreview(await api.previewCleanup());
      setOpen(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="backup-cleanup">
      <div className="button-row">
        <button
          className="btn secondary"
          data-testid="backup-cleanup-preview"
          onClick={() => void load()}
          disabled={!api || loading}
        >
          {loading ? '计算中…' : '查看下次清理'}
        </button>
        {open && (
          <button
            className="btn secondary"
            onClick={() => setOpen(false)}
            data-testid="backup-cleanup-hide"
          >
            收起
          </button>
        )}
      </div>

      {error && (
        <p className="notice error" data-testid="backup-cleanup-error">
          {error}
        </p>
      )}

      {open && preview && (
        <div data-testid="backup-cleanup-panel">
          {preview.remove.length === 0 ? (
            <p className="muted" data-testid="backup-cleanup-empty">
              下次自动备份不会删除任何备份。
            </p>
          ) : (
            <>
              <p className="muted">
                下次自动备份后，以下备份将移入隔离区（7 天后删除），最多释放约{' '}
                {formatBytes(preview.freedBytes)}（硬链接共享时更少）：
              </p>
              <div className="setting-list">
                {preview.remove.map((item) => (
                  <div className="setting-row" key={item.path}>
                    <div className="setting-text">
                      <strong>
                        {formatUpdateTime(item.createdAt) || item.createdAt}
                      </strong>
                      <small>{formatBytes(item.totalBytes) || '—'}</small>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
