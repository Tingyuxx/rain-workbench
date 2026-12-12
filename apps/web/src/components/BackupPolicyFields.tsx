import { useEffect, useState } from 'react';
import type {
  BackupMediaMode,
  BackupSettings,
} from '@workbench/shared/backup/backup';

type Patch = Partial<
  Pick<
    BackupSettings,
    | 'retainDaily'
    | 'retainWeekly'
    | 'retainMonthly'
    | 'autoDelayMs'
    | 'mediaMode'
  >
>;

interface BackupPolicyFieldsProps {
  settings?: BackupSettings;
  onSave: (patch: Patch) => void;
}

export function BackupPolicyFields({
  settings,
  onSave,
}: BackupPolicyFieldsProps) {
  const [daily, setDaily] = useState('7');
  const [weekly, setWeekly] = useState('4');
  const [monthly, setMonthly] = useState('6');
  const [delay, setDelay] = useState('0.5');

  useEffect(() => {
    if (!settings) return;
    setDaily(String(settings.retainDaily));
    setWeekly(String(settings.retainWeekly));
    setMonthly(String(settings.retainMonthly));
    // 保留小数（默认 30s 显示 0.5，避免 blur 时被四舍五入改写）
    setDelay(String(settings.autoDelayMs / 60000));
  }, [
    settings?.retainDaily,
    settings?.retainWeekly,
    settings?.retainMonthly,
    settings?.autoDelayMs,
  ]);

  const commitInt = (
    raw: string,
    min: number,
    max: number,
    current: number,
    reset: (value: string) => void,
    save: (value: number) => void,
  ): void => {
    const value = Number(raw);
    if (!Number.isInteger(value) || value < min || value > max) {
      reset(String(current));
      return;
    }
    if (value !== current) save(value);
  };

  return (
    <>
      <div className="setting-row">
        <div className="setting-text">
          <strong>媒体范围</strong>
          <small>不含视频原文件可保留索引与缩略图；仅数据则整体排除媒体</small>
        </div>
        <select
          className="field-input"
          data-testid="backup-media-mode"
          value={settings?.mediaMode ?? 'all'}
          onChange={(event) =>
            onSave({ mediaMode: event.target.value as BackupMediaMode })
          }
        >
          <option value="all">全部（含视频）</option>
          <option value="no-videos">不含视频原文件</option>
          <option value="data-only">仅数据</option>
        </select>
      </div>

      <div className="setting-row">
        <div className="setting-text">
          <strong>自动备份保留（日 / 周 / 月）</strong>
          <small>近 N 日每天一份，外加每周、每月各一份；0 表示关闭该项</small>
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          <input className="field-input" style={{ width: '3.5rem' }} data-testid="backup-retain-daily"
            value={daily} onChange={(event) => setDaily(event.target.value)} title="最近 N 日"
            onBlur={() => commitInt(daily, 1, 30, settings?.retainDaily ?? 7, setDaily, (value) => onSave({ retainDaily: value }))} />
          <input className="field-input" style={{ width: '3.5rem' }} data-testid="backup-retain-weekly"
            value={weekly} onChange={(event) => setWeekly(event.target.value)} title="最近 N 周"
            onBlur={() => commitInt(weekly, 0, 52, settings?.retainWeekly ?? 4, setWeekly, (value) => onSave({ retainWeekly: value }))} />
          <input className="field-input" style={{ width: '3.5rem' }} data-testid="backup-retain-monthly"
            value={monthly} onChange={(event) => setMonthly(event.target.value)} title="最近 N 月"
            onBlur={() => commitInt(monthly, 0, 24, settings?.retainMonthly ?? 6, setMonthly, (value) => onSave({ retainMonthly: value }))} />
        </div>
      </div>

      <div className="setting-row">
        <div className="setting-text">
          <strong>启动后延迟（分钟）</strong>
          <small>应用启动多久后执行每日自动备份</small>
        </div>
        <input className="field-input" style={{ width: '5rem' }} data-testid="backup-delay"
          value={delay} onChange={(event) => setDelay(event.target.value)}
          onBlur={() => {
            const minutes = Number(delay);
            const current = settings?.autoDelayMs ?? 30000;
            if (!Number.isFinite(minutes) || minutes < 0 || minutes > 60) {
              setDelay(String(current / 60000));
              return;
            }
            const ms = Math.round(minutes * 60000);
            if (ms !== current) onSave({ autoDelayMs: ms });
          }} />
      </div>
    </>
  );
}
