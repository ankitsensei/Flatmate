import type { LucideIcon } from 'lucide-react-native';
import {
  Armchair,
  Bath,
  BedDouble,
  Brush,
  Check,
  ChefHat,
  ClipboardList,
  Droplets,
  Fan,
  ShoppingBasket,
  Sprout,
  Trash2,
  Wrench,
} from 'lucide-react-native';
import { View } from 'react-native';

import { cn } from '@/components/ui/cn';
import type { TaskCategory } from '@/types/domain';

/**
 * Maps a task category (and free-form icon names stored in the DB) to a
 * Lucide icon. Unknown names fall back to the clipboard so a corrupted row
 * can never crash the UI.
 */
const CATEGORY_ICONS: Record<TaskCategory, LucideIcon> = {
  food: ChefHat,
  cleaning: Brush,
  garbage: Trash2,
  shopping: ShoppingBasket,
  maintenance: Wrench,
  other: ClipboardList,
};

/** Icons offered in the task editor, grouped by category. */
const TASK_ICONS: { name: string; icon: LucideIcon }[] = [
  { name: 'clipboard-list', icon: ClipboardList },
  { name: 'chef-hat', icon: ChefHat },
  { name: 'brush', icon: Brush },
  { name: 'trash-2', icon: Trash2 },
  { name: 'shopping-basket', icon: ShoppingBasket },
  { name: 'wrench', icon: Wrench },
  { name: 'droplets', icon: Droplets },
  { name: 'bath', icon: Bath },
  { name: 'sprout', icon: Sprout },
  { name: 'bed-double', icon: BedDouble },
  { name: 'armchair', icon: Armchair },
  { name: 'fan', icon: Fan },
  { name: 'check', icon: Check },
];

/** Static lookup so render never has to *build* a component reference. */
const ICON_BY_NAME: Record<string, LucideIcon> = Object.fromEntries(
  TASK_ICONS.map((i) => [i.name, i.icon]),
);

/** Icon badge used on every task card. */
export function CategoryIcon({
  category,
  icon,
  color,
  size = 20,
  className,
}: {
  category: TaskCategory;
  icon?: string | null;
  color?: string | null;
  size?: number;
  className?: string;
}) {
  // A plain lookup (never a factory call): the component reference must be
  // stable across renders, or React would rebuild its state on every render.
  const Icon = icon
    ? (ICON_BY_NAME[icon] ?? ClipboardList)
    : (CATEGORY_ICONS[category] ?? ClipboardList);
  const tint = color ?? '#10b981';

  return (
    <View
      style={{ backgroundColor: `${tint}1a` }}
      className={cn('h-11 w-11 items-center justify-center rounded-2xl', className)}
    >
      <Icon size={size} color={tint} strokeWidth={2} />
    </View>
  );
}
