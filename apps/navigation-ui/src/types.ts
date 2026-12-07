export interface NavGroup {
  id: string;
  name: string;
  sort: number;
  /** 0 = 自适应列数 */
  columns: number;
  display: 'card' | 'compact';
  collapsed: boolean;
}

export type NavLinkKind = 'web' | 'app' | 'folder' | 'file';

export interface NavLink {
  id: string;
  groupId: string | null;
  kind: NavLinkKind;
  title: string;
  /** web 为 http(s) 网址，其余类型为本地绝对路径 */
  url: string;
  description: string;
  icon: string | null;
  sort: number;
}

export interface NavData {
  groups: NavGroup[];
  links: NavLink[];
}
