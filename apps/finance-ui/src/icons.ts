import {
  BookOpen,
  Car,
  Circle,
  Ellipsis,
  Gamepad2,
  Gift,
  HeartPulse,
  House,
  Scale,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Utensils,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  utensil: Utensils,
  utensils: Utensils,
  car: Car,
  bag: ShoppingBag,
  home: House,
  gamepad: Gamepad2,
  heart: HeartPulse,
  book: BookOpen,
  gift: Gift,
  more: Ellipsis,
  wallet: Wallet,
  sparkles: Sparkles,
  trending: TrendingUp,
  scale: Scale,
  circle: Circle,
};

export function categoryIcon(name: string): LucideIcon {
  return ICONS[name] ?? Circle;
}

export const CATEGORY_ICON_KEYS = [
  'utensils',
  'car',
  'bag',
  'home',
  'gamepad',
  'heart',
  'book',
  'gift',
  'wallet',
  'sparkles',
  'trending',
  'more',
];
