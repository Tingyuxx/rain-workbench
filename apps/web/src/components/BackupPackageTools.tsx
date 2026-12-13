import { useEffect, useState } from 'react';
import type {
  BackupPackageProgress,
  BackupView,
} from '@workbench/shared/backup/backup';
import { formatBytes } from '../lib/update';

interface BackupPackageToolsProps {
  onView: (view: BackupView) => void;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 导入备份整包；导出入口在备份历史的每一行。 */
export function BackupPackageTools({ onView }: BackupPackageToolsProps) {
  const api = window.workbench?.backup;
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<BackupPackageProgress | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!api) return undefined;
    return api.onPackageProgress((next) => {
      if (next.kind === 'import' && next.phase !== 'verify') {
        setProgress(next);
      }
    });
  }, [api]);

  if (!api) return null;

  const doImport = async (): Promise<void> => {
    setError('');
    setNotice('');
    setProgress(null);
    setBusy(true);
    try {
      const result = await api.importPackage();
      if (result.ok && result.view) {
        onView(result.view);
        setNotice('已导入备份整包，可在下方备份历史中恢复。');
      }
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const progressText = progress
    ? `导入中 ${progress.filesDone}/${progress.filesTotal}` +
      (progress.bytesDone > 0 ? ` · ${formatBytes(progress.bytesDone)}` : '')
    : '准备中…';

  return (
    <div className="backup-package" data-testid="backup-package">
      <div className="button-row">
        <button
          className="btn secondary"
          data-testid="backup-import"
          onClick={() => void doImport()}
          disabled={busy}
        >
          导入整包
        </button>
        {busy && (
          <button
            className="btn secondary"
            data-testid="backup-package-cancel"
            onClick={() => void api.cancelPackage()}
          >
            取消
          </button>
        )}
      </div>
      {busy && (
        <small className="muted" data-testid="backup-package-progress">
          {progressText}
        </small>
      )}
      {error && (
        <p className="notice error" data-testid="backup-package-error">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice" data-testid="backup-package-notice">
          {notice}
        </p>
      )}
    </div>
  );
}
