import type { BackupModuleId } from './backup';

/** 进度展示与恢复选择的固定顺序。 */
export const BACKUP_MODULE_ORDER: BackupModuleId[] = [
  'notes',
  'media',
  'finance',
  'habits',
  'navigation',
  'ai',
  'plugins',
  'other',
];

/** 把 profile 相对路径归入功能模块。 */
export function moduleForPath(relative: string): BackupModuleId {
  const rel = relative.replace(/\\/g, '/');
  if (rel.startsWith('data/notes-store/')) return 'notes';
  if (rel.startsWith('data/media-store/')) return 'media';
  if (rel.startsWith('data/finance-store/')) return 'finance';
  if (rel.startsWith('data/habits-store/')) return 'habits';
  if (rel.startsWith('data/nav-store/')) return 'navigation';
  if (rel.startsWith('data/ai-core/')) return 'ai';
  if (rel.startsWith('data/_shared/')) return 'other';
  if (rel.startsWith('data/update/')) return 'other';
  // 其余 data/<插件 id>/ 视为插件配置与数据
  if (rel.startsWith('data/')) return 'plugins';
  // package.json、workbench.patch.yml 等根文件
  return 'other';
}

/** 可选择性恢复模块对应的数据根目录（profile 相对 POSIX 路径）。 */
export function moduleRoot(relative: string): string | null {
  const rel = relative.replace(/\\/g, '/');
  const match = /^(data\/[^/]+)\//.exec(rel);
  return match ? match[1] : null;
}

const MODULE_ROOTS: Partial<Record<BackupModuleId, string>> = {
  notes: 'data/notes-store',
  media: 'data/media-store',
  finance: 'data/finance-store',
  habits: 'data/habits-store',
  navigation: 'data/nav-store',
  ai: 'data/ai-core',
};

/** 模块对应的数据根；无法用单一根描述的模块（plugins/other）返回空数组。 */
export function moduleRoots(id: BackupModuleId): string[] {
  const root = MODULE_ROOTS[id];
  return root ? [root] : [];
}
