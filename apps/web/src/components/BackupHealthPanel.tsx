import type { BackupView } from '@workbench/shared/backup/backup';
import { computeBackupHealth } from '@workbench/shared/backup/health';
import { formatUpdateTime } from '../lib/update';
import {
  backupHealthLabel,
  backupHealthTone,
  formatBackupAge,
} from '../lib/backup';
import { StatusPill } from './ui';

interface BackupHealthPanelProps {
  view: BackupView | null;
  busy: boolean;
  drilling: boolean;
  onDrill: () => void;
}

export function BackupHealthPanel({
  view,
  busy,
  drilling,
  onDrill,
}: BackupHealthPanelProps) {
  const now = new Date();
  const status = view?.status;
  const health = view
    ? computeBackupHealth(view.settings, view.status, now)
    : null;
  const verifyText = status?.lastVerifyAt
    ? `${formatUpdateTime(status.lastVerifyAt)}（${status.lastVerifyOk ? '通过' : '失败'}）`
    : '尚未校验';
  const drillText = status?.lastDrillAt
    ? `${formatUpdateTime(status.lastDrillAt)}（${status.lastDrillOk ? '通过' : '失败'}）`
    : '尚未演练';

  return (
    <div className="backup-health" data-testid="backup-health">
      <div className="setting-row">
        <div className="setting-text">
          <strong>备份健康</strong>
          <small>
            {status?.lastSuccessAt
              ? `上次成功 ${formatBackupAge(status.lastSuccessAt, now)}`
              : '还没有成功备份过'}
          </small>
        </div>
        <StatusPill tone={health ? backupHealthTone(health.level) : 'neutral'}>
          <span data-testid="backup-health-state">
            {health ? backupHealthLabel(health.level) : '读取中…'}
          </span>
        </StatusPill>
        <button
          className="btn secondary"
          data-testid="backup-drill"
          onClick={onDrill}
          disabled={busy || drilling || !view?.backups.length}
          title={
            view?.backups.length
              ? '从最新备份抽样恢复到临时目录并校验'
              : '还没有可演练的备份'
          }
        >
          {drilling ? '演练中…' : '立即演练'}
        </button>
      </div>

      <div className="update-meta" data-testid="backup-health-last">
        <span>上次成功</span>
        <span className="muted">
          {status?.lastSuccessAt
            ? `${formatUpdateTime(status.lastSuccessAt)} · ${formatBackupAge(status.lastSuccessAt, now)}`
            : '尚未备份'}
        </span>
      </div>
      <div className="update-meta" data-testid="backup-health-next">
        <span>下次自动备份</span>
        <span className="muted">{health?.nextAutoHint ?? '读取中…'}</span>
      </div>
      <div className="update-meta" data-testid="backup-health-verify">
        <span>最近校验</span>
        <span className="muted">{verifyText}</span>
      </div>
      <div className="update-meta" data-testid="backup-health-drill">
        <span>最近恢复演练</span>
        <span className="muted">
          {drillText}
          {status?.lastDrillOk && status.lastDrillFiles !== null
            ? ` · 抽样 ${status.lastDrillFiles} 个文件`
            : ''}
        </span>
      </div>
      {status?.lastDrillOk === false && status.lastDrillError ? (
        <p className="notice error" data-testid="backup-drill-error">
          {status.lastDrillError}
        </p>
      ) : null}
      {status?.lastNotice ? (
        <p className="notice" data-testid="backup-notice">
          {status.lastNotice}
        </p>
      ) : null}
    </div>
  );
}
