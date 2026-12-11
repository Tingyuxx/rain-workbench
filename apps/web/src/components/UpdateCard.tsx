import { useEffect, useState } from 'react';
import type {
  UpdatePreferences,
  UpdateState,
} from '@workbench/shared/update/update';
import {
  formatBytes,
  formatUpdateTime,
  progressDetailText,
  updateStatusText,
  updateTone,
} from '../lib/update';
import { Card, StatusPill, Switch, TextField } from './ui';

type UpdateAction =
  | 'check'
  | 'download'
  | 'retry-download'
  | 'pause'
  | 'resume'
  | 'cancel-download'
  | 'install'
  | 'install-on-quit'
  | 'snooze'
  | 'skip'
  | 'unskip'
  | 'open-release';

interface UpdateCardProps {
  update: UpdateState | null;
  updateError: string;
  onAction: (action: UpdateAction) => void;
  onPreferences: (patch: Partial<UpdatePreferences>) => void;
}

export function UpdateCard({
  update,
  updateError,
  onAction,
  onPreferences,
}: UpdateCardProps) {
  const [confirmInstall, setConfirmInstall] = useState(false);
  const [mirror, setMirror] = useState(
    update?.preferences.downloadMirror ?? '',
  );
  const [mirrorError, setMirrorError] = useState('');

  useEffect(() => {
    setConfirmInstall(false);
  }, [update?.phase]);

  useEffect(() => {
    setMirror(update?.preferences.downloadMirror ?? '');
    setMirrorError('');
  }, [update?.preferences.downloadMirror]);

  return (
    <Card
      title="应用更新"
      extra={
        <span className="muted">
          当前版本{' '}
          <strong data-testid="update-version">
            {update?.currentVersion ?? '读取中'}
          </strong>
        </span>
      }
      className="update-card"
    >
      <div className="update-summary">
        <StatusPill tone={updateTone(update)}>
          <span data-testid="update-status">{updateStatusText(update)}</span>
        </StatusPill>
        {update?.preferences.lastCheckedAt && (
          <span className="muted" data-testid="update-last-check">
            上次成功检查 {formatUpdateTime(update.preferences.lastCheckedAt)}
          </span>
        )}
      </div>

      {update?.availableVersion && (
        <div className="update-meta" data-testid="update-meta">
          <span>新版本 {update.availableVersion}</span>
          {update.releaseDate && (
            <span>发布 {formatUpdateTime(update.releaseDate)}</span>
          )}
          {update.updateSize ? (
            <span>安装包 {formatBytes(update.updateSize)}</span>
          ) : null}
        </div>
      )}

      {update?.releaseNotes && update.releaseNotes.length > 0 && (
        <div className="update-notes" data-testid="update-notes">
          {update.releaseNotes.map((note, index) => (
            <p key={`${index}-${note.slice(0, 12)}`}>{note}</p>
          ))}
        </div>
      )}

      {(update?.phase === 'downloading' || update?.phase === 'paused') &&
        update.progress && (
        <>
          <div
            className="progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={update.progress.percent}
          >
            <div
              className="progress-bar"
              style={{ width: `${update.progress.percent}%` }}
            />
          </div>
          <p className="muted" data-testid="update-progress-text">
            {progressDetailText(update.progress, update.phase === 'paused')}
          </p>
          <p className="muted">暂停或关闭应用会保留已下载进度</p>
        </>
      )}

      <div className="button-row">
        <button
          className="btn primary"
          data-testid="update-check"
          onClick={() => onAction('check')}
          disabled={
            update?.phase === 'checking' ||
            update?.phase === 'downloading' ||
            update?.phase === 'paused' ||
            update?.phase === 'downloaded' ||
            update?.phase === 'installing'
          }
        >
          检查更新
        </button>
        {update?.phase === 'error' &&
          update.errorStage === 'download' &&
          update.availableVersion && (
            <button
              className="btn secondary"
              data-testid="update-retry-download"
              onClick={() => onAction('retry-download')}
            >
              重试下载
            </button>
          )}
        {update?.phase === 'downloading' && update.canPause && (
          <>
            <button
              className="btn secondary"
              data-testid="update-pause"
              onClick={() => onAction('pause')}
            >
              暂停下载
            </button>
            <button
              className="btn secondary"
              data-testid="update-cancel-download"
              onClick={() => onAction('cancel-download')}
            >
              取消下载
            </button>
          </>
        )}
        {update?.phase === 'paused' && update.canPause && (
          <>
            <button
              className="btn secondary"
              data-testid="update-resume"
              onClick={() => onAction('resume')}
            >
              继续下载
            </button>
            <button
              className="btn secondary"
              data-testid="update-cancel-download"
              onClick={() => onAction('cancel-download')}
            >
              取消下载
            </button>
          </>
        )}
        {update?.phase === 'available' && (
          <>
            <button
              className="btn secondary"
              data-testid="update-download"
              onClick={() => onAction('download')}
            >
              下载更新
            </button>
            <button
              className="btn secondary"
              data-testid="update-snooze"
              onClick={() => onAction('snooze')}
            >
              稍后提醒
            </button>
            <button
              className="btn secondary"
              data-testid="update-skip"
              onClick={() => onAction('skip')}
            >
              跳过此版本
            </button>
          </>
        )}
        {update?.phase === 'downloaded' &&
          (confirmInstall ? (
            <button
              className="btn primary"
              data-testid="update-install-confirm"
              onClick={() => onAction('install')}
            >
              确认重启并安装
            </button>
          ) : (
            <>
              <button
                className="btn primary"
                data-testid="update-install"
                onClick={() => setConfirmInstall(true)}
              >
                重启并安装
              </button>
              <button
                className="btn secondary"
                data-testid="update-install-quit"
                onClick={() => onAction('install-on-quit')}
              >
                退出时安装
              </button>
            </>
          ))}
        {(update?.phase === 'skipped' || update?.phase === 'snoozed') && (
          <button
            className="btn secondary"
            data-testid="update-unskip"
            onClick={() => onAction('unskip')}
          >
            恢复更新提示
          </button>
        )}
        {update?.releaseUrl && (
          <button
            className="btn secondary"
            data-testid="update-release"
            onClick={() => onAction('open-release')}
          >
            查看更新说明
          </button>
        )}
      </div>

      <div className="update-preferences">
        {update?.preferences.skippedVersion &&
          update.phase !== 'skipped' &&
          update.phase !== 'snoozed' && (
            <div className="setting-row" data-testid="update-skipped-row">
              <div className="setting-text">
                <strong>已跳过 {update.preferences.skippedVersion}</strong>
                <small>出现更高版本时会重新提示</small>
              </div>
              <button
                className="btn secondary"
                data-testid="update-clear-skip"
                onClick={() => onAction('unskip')}
              >
                取消跳过
              </button>
            </div>
          )}
        <div className="setting-row">
          <div className="setting-text">
            <strong>自动检查更新</strong>
            <small>启动、切回窗口和定时检查；同一天最多一次</small>
          </div>
          <Switch
            checked={update?.preferences.autoCheck ?? true}
            onChange={(checked) => onPreferences({ autoCheck: checked })}
            label="自动检查更新"
          />
        </div>
        <div className="setting-row">
          <div className="setting-text">
            <strong>自动下载更新</strong>
            <small>发现新版本后在后台下载，安装前仍会询问</small>
          </div>
          <Switch
            checked={update?.preferences.autoDownload ?? false}
            onChange={(checked) => onPreferences({ autoDownload: checked })}
            label="自动下载更新"
          />
        </div>
        <div className="setting-row">
          <div className="setting-text">
            <strong>下载并发段数</strong>
            <small>多连接并行下载；1 为单连接，网络不稳定时可调低</small>
          </div>
          <select
            className="update-segments"
            data-testid="update-segments"
            style={{ minWidth: '7rem' }}
            value={update?.preferences.downloadSegments ?? 4}
            onChange={(event) =>
              onPreferences({ downloadSegments: Number(event.target.value) })
            }
          >
            {[1, 2, 3, 4, 5, 6, 7, 8].map((value) => (
              <option key={value} value={value}>
                {value === 1 ? '1（单连接）' : value}
              </option>
            ))}
          </select>
        </div>
        <TextField
          label="备用下载镜像"
          value={mirror}
          onChange={setMirror}
          onBlur={() => {
            const next = mirror.trim();
            if (next && !next.startsWith('https://')) {
              setMirrorError('备用镜像必须以 https:// 开头');
              return;
            }
            setMirrorError('');
            if (next === (update?.preferences.downloadMirror ?? '')) return;
            onPreferences({ downloadMirror: next || null });
          }}
          placeholder="https://example.com/proxy/"
          hint="可选。主源失败时以「前缀 + 官方下载地址」重试，必须以 https:// 开头。"
          testId="update-mirror"
        />
        {mirrorError && <p className="notice error">{mirrorError}</p>}
      </div>

      {updateError && <p className="notice error">{updateError}</p>}
    </Card>
  );
}
