import type { UpdateState } from '@workbench/shared/update/update';

export type UpdateTone = 'neutral' | 'accent' | 'success' | 'danger';

export function updateTone(state: UpdateState | null): UpdateTone {
  if (!state) return 'neutral';

  switch (state.phase) {
    case 'available':
    case 'downloading':
    case 'downloaded':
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
    case 'downloading':
      return `下载中 ${state.progress?.percent ?? 0}%`;
    case 'downloaded':
      return '等待安装';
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
      return '尚未检查更新';
    case 'disabled':
      return state.message ?? '当前环境不检查更新';
    case 'checking':
      return '正在检查更新…';
    case 'available':
      return `发现新版本 ${state.availableVersion ?? ''}`.trim();
    case 'not-available':
      return '已是最新版本';
    case 'downloading':
      return `正在下载更新 ${state.progress?.percent ?? 0}%`;
    case 'downloaded':
      return '下载完成，点击「重启并安装」';
    case 'error':
      return state.message ?? '更新失败';
    default:
      return '';
  }
}
