import type {
  UpdateProgress,
  UpdateState,
} from '@workbench/shared/update/update';

export type UpdateTone = 'neutral' | 'accent' | 'success' | 'danger';

export function updateTone(state: UpdateState | null): UpdateTone {
  if (!state) return 'neutral';

  switch (state.phase) {
    case 'available':
    case 'downloading':
    case 'paused':
    case 'downloaded':
    case 'installing':
      return 'accent';
    case 'not-available':
      return 'success';
    case 'error':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function updateCompactText(state: UpdateState | null): string {
  if (!state) return '读取版本…';

  switch (state.phase) {
    case 'available':
      return `有更新 ${state.availableVersion ?? ''}`.trim();
    case 'skipped':
      return `已跳过 ${state.availableVersion ?? ''}`.trim();
    case 'snoozed':
      return `稍后提醒 ${state.availableVersion ?? ''}`.trim();
    case 'downloading':
      return `下载中 ${state.progress?.percent ?? 0}%`;
    case 'paused':
      return `已暂停 ${state.progress?.percent ?? 0}%`;
    case 'downloaded':
      return '等待安装';
    case 'installing':
      return '安装中…';
    case 'error':
      return '更新检查失败';
    case 'disabled':
      return '开发环境';
    case 'checking':
      return '检查中…';
    case 'not-available':
      return '已是最新';
    case 'idle':
      return '尚未检查';
    default:
      return '';
  }
}

export function updateStatusText(state: UpdateState | null): string {
  if (!state) return '正在读取版本信息…';

  switch (state.phase) {
    case 'idle':
      return state.message ?? '尚未检查更新';
    case 'disabled':
      return state.message ?? '当前环境不检查更新';
    case 'checking':
      return '正在检查更新…';
    case 'available':
      return `发现新版本 ${state.availableVersion ?? ''}`.trim();
    case 'skipped':
      return state.message ?? '已跳过此版本';
    case 'snoozed':
      return state.message ?? '已稍后提醒';
    case 'not-available':
      return '已是最新版本';
    case 'downloading':
      return `正在下载更新 ${state.progress?.percent ?? 0}%`;
    case 'paused':
      return state.message ?? '下载已暂停';
    case 'downloaded':
      return state.message ?? '下载完成，点击「重启并安装」';
    case 'installing':
      return '正在重启并安装…';
    case 'error':
      return state.message ?? '更新失败';
    default:
      return '';
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const mb = bytes / 1024 / 1024;
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function formatSpeed(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '';
  return `${formatBytes(bytesPerSecond)}/s`;
}

export function formatEta(progress: UpdateProgress): string {
  if (
    !Number.isFinite(progress.bytesPerSecond) ||
    progress.bytesPerSecond <= 0 ||
    !Number.isFinite(progress.total) ||
    progress.total <= progress.transferred
  ) {
    return '';
  }
  const seconds = Math.ceil(
    (progress.total - progress.transferred) / progress.bytesPerSecond,
  );
  if (seconds < 60) return `剩余约 ${seconds} 秒`;
  const minutes = Math.ceil(seconds / 60);
  return `剩余约 ${minutes} 分`;
}

export function progressDetailText(
  progress: UpdateProgress,
  paused = false,
): string {
  const parts = [`${progress.percent}%`];
  if (progress.total > 0) {
    parts.push(
      `${formatBytes(progress.transferred)} / ${formatBytes(progress.total)}`,
    );
  }
  if (!paused) {
    const speed = formatSpeed(progress.bytesPerSecond);
    if (speed) parts.push(speed);
    const eta = formatEta(progress);
    if (eta) parts.push(eta);
  }
  return parts.join(' · ');
}

export function formatUpdateTime(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
