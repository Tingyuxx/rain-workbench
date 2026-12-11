import { useEffect, useState } from 'react';
import type { UpdateState } from '@workbench/shared/update/update';

interface UpdateBannerProps {
  update: UpdateState | null;
  showPrompt: boolean;
  onAction: (
    action: 'download' | 'snooze' | 'open-release' | 'open-current-release',
  ) => void;
  onOpenSettings: () => void;
}

export function UpdateBanner({
  update,
  showPrompt,
  onAction,
  onOpenSettings,
}: UpdateBannerProps) {
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [updatedHidden, setUpdatedHidden] = useState(false);

  useEffect(() => {
    if (update?.phase !== 'available' && update?.phase !== 'downloaded') {
      setDismissedVersion(null);
    }
  }, [update?.phase]);

  const showUpdate =
    showPrompt &&
    update !== null &&
    (update.phase === 'available' || update.phase === 'downloaded') &&
    update.availableVersion !== dismissedVersion;

  return (
    <>
      {update?.updatedFromVersion && !updatedHidden && (
        <div className="update-banner success" data-testid="updated-banner">
          <span>
            已更新到 {update.currentVersion}（原 {update.updatedFromVersion}）
          </span>
          {update.currentReleaseUrl && (
            <button
              className="btn secondary"
              data-testid="updated-banner-release"
              onClick={() => onAction('open-current-release')}
            >
              查看本次更新内容
            </button>
          )}
          <button
            className="btn secondary"
            data-testid="updated-banner-close"
            onClick={() => setUpdatedHidden(true)}
          >
            知道了
          </button>
        </div>
      )}

      {showUpdate && update && (
        <div className="update-banner" data-testid="update-banner">
          <span>
            {update.phase === 'available'
              ? `发现新版本 ${update.availableVersion ?? ''}`.trim()
              : `更新 ${update.availableVersion ?? ''} 已下载`.trim()}
          </span>
          {update.phase === 'available' ? (
            <>
              <button
                className="btn secondary"
                data-testid="update-banner-download"
                onClick={() => onAction('download')}
              >
                下载更新
              </button>
              <button
                className="btn secondary"
                data-testid="update-banner-open"
                onClick={onOpenSettings}
              >
                查看更新
              </button>
              <button
                className="btn secondary"
                data-testid="update-banner-dismiss"
                onClick={() => {
                  setDismissedVersion(update.availableVersion ?? null);
                  onAction('snooze');
                }}
              >
                稍后提醒
              </button>
            </>
          ) : (
            <button
              className="btn secondary"
              data-testid="update-banner-settings"
              onClick={onOpenSettings}
            >
              去安装
            </button>
          )}
        </div>
      )}
    </>
  );
}
