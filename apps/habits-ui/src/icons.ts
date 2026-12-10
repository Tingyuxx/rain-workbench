import {
  BookOpen,
  CircleCheck,
  Droplets,
  Dumbbell,
  Leaf,
  Moon,
  Palette,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';

const HABIT_ICONS: Record<string, LucideIcon> = {
  circle: CircleCheck,
  droplets: Droplets,
  moon: Moon,
  book: BookOpen,
  sport: Dumbbell,
  leaf: Leaf,
  palette: Palette,
  sparkles: Sparkles,
};

export function habitIcon(name: string): LucideIcon {
  return HABIT_ICONS[name] ?? CircleCheck;
}
