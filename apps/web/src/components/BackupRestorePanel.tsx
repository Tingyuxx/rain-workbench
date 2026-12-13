import { useState } from 'react';
import type {
  BackupModuleId,
  BackupSummary,
} from '@workbench/shared/backup/backup';
import { backupModuleLabel } from '../lib/backup';
import { BackupRestoreDiff } from './BackupRestoreDiff';

interface BackupRestorePanelProps {
  item: BackupSummary;
  currentAppVersion: string;
  onError: (message: string) => void;
  onRestoreNotice: (message: string) => void;
  onCancel: () => void;
}

export function BackupRestorePanel({
  item,
  currentAppVersion,
  onError,
  onRestoreNotice,
  onCancel,
}: BackupRestorePanelProps) {
  const api = window.workbench?.backup;
  const available = item.modules ?? [];
  const [mode, setMode] = useState<'full' | 'partial'>('full');
  const [selected, setSelected] = useState<BackupModuleId[]>(available);
  const [busy, setBusy] = useState(false);

  const toggle = (id: BackupModuleId): void => {
    setSelected((previous) =>
      previous.includes(id)
        ? previous.filter((value) => value !== id)
        : [...previous, id],
    );
  };

  const restore = async (): Promise<void> => {
    if (!api) return;
    if (mode === 'partial' && selected.length === 0) {
      onError('请至少选择一个恢复模块');
      return;
    }
    onError('');
    onRestoreNotice('');
    setBusy(true);
    try {
      const result = await api.restore(
        item.path,
        mode === 'partial' ? selected : undefined,
      );
      onRestoreNotice(
        result.relaunched
          ? '正在重启以恢复备份…'
          : '已安排恢复，重启应用后生效（媒体会在启动时自动对账）。',
      );
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="setting-text" data-testid="backup-restore-panel">
      <small className="muted" data-testid="backup-restore-version">
        此备份创建于{' '}
        {item.appVersion ? `v${item.appVersion}` : '未知版本'}（当前{' '}
        {`v${currentAppVersion}`}）。
      </small>
      {mode === 'full' && (
        <small className="muted" data-testid="backup-restore-full-warning">
          完整恢复会覆盖当前工作台数据（含插件配置与根文件）。
        </small>
      )}
      <div className="button-row">
        <button
          className={`btn ${mode === 'full' ? 'primary' : 'secondary'}`}
          data-testid="backup-restore-mode-full"
          onClick={() => setMode('full')}
        >
          完整恢复
        </button>
        <button
          className={`btn ${mode === 'partial' ? 'primary' : 'secondary'}`}
          data-testid="backup-restore-mode-partial"
          onClick={() => setMode('partial')}
          disabled={available.length === 0}
        >
          仅恢复部分模块
        </button>
      </div>
      {mode === 'partial' && (
        <div data-testid="backup-restore-modules">
          {available.map((id) => (
            <label className="setting-row" key={id}>
              <span>{backupModuleLabel(id)}</span>
              <input
                type="checkbox"
                data-testid={`backup-restore-module-${id}`}
                checked={selected.includes(id)}
                onChange={() => toggle(id)}
              />
            </label>
          ))}
          <small className="muted">
            部分恢复不会改动插件配置与根文件；媒体模块会整体替换媒体库。
          </small>
        </div>
      )}
      <BackupRestoreDiff
        item={item}
        mode={mode}
        modules={mode === 'partial' ? selected : undefined}
      />
      <div className="button-row">
        <button
          className="btn danger"
          data-testid="backup-restore-confirm"
          onClick={() => void restore()}
          disabled={!api || busy}
        >
          {busy
            ? '正在准备…'
            : mode === 'partial'
              ? '恢复所选模块并重启'
              : '确认恢复并重启'}
        </button>
        <button className="btn secondary" onClick={onCancel}>
          取消
        </button>
      </div>
    </div>
  );
}
