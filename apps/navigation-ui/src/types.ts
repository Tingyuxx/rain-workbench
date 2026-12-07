export interface NavGroup {
  id: string;
  name: string;
  sort: number;
}

export interface NavLink {
  id: string;
  groupId: string | null;
  title: string;
  url: string;
  description: string;
  icon: string | null;
  sort: number;
}

export interface NavData {
  groups: NavGroup[];
  links: NavLink[];
}
