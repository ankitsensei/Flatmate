import type { LucideIcon } from '@/components/ui/icons';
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
} from '@/components/ui/icons';
import { View } from 'react-native';

import { cn } from '@/components/ui/cn';
import type { TaskCategory } from '@/types/domain';

/**
 * Categorical hues. Each category keeps one colour everywhere it appears —
 * the task tile, the filter chip and the stats bar — so the dashboard can be
 * read by colour before the labels are read.
 */
export const CATEGORY_TINTS: Record<TaskCategory, string> = {
  food: '#F7A5A5',
  cleaning: '#8E99F3',
  garbage: '#C084FC',
  shopping: '#FCE570',
  maintenance: '#4ADE80',
  other: '#FF8577',
};

/**
 * Maps a task category (and free-form icon names stored in the DB) to a
 * Solar icon. Unknown names fall back to the clipboard so a corrupted row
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

/**
 * Categorical task tile: a 48px square with a 10% colour wash, a 20% border
 * and the glyph at full strength.
 *
 * Rows created before the Midnight redesign carry the old defaults
 * (`#10b981` green + `clipboard-list`). Those are treated as "no custom
 * choice" so every category shows its own colour and glyph; a colour the user
 * explicitly picked still wins.
 */
const LEGACY_DEFAULT_COLOR = '#10b981';

/** Old Lucide icon names that may still exist in the database. */
const LEGACY_ICONS: Record<string, LucideIcon> = {
  utensils: ChefHat,
  'chef-hat': ChefHat,
  'paint-brush': Brush,
  'trash-bin': Trash2,
  'shopping-cart': ShoppingBasket,
  'spray-can': Droplets,
  droplet: Droplets,
  bed: BedDouble,
  sofa: Armchair,
};

export function CategoryIcon({
  category,
  icon,
  color,
  size = 22,
  className,
}: {
  category: TaskCategory;
  icon?: string | null;
  color?: string | null;
  size?: number;
  className?: string;
}) {
  const customIcon = icon && icon !== 'clipboard-list' ? icon : null;
  // A plain lookup (never a factory call): the component reference must be
  // stable across renders, or React would rebuild its state on every render.
  const Icon = customIcon
    ? (ICON_BY_NAME[customIcon] ?? LEGACY_ICONS[customIcon] ?? CATEGORY_ICONS[category] ?? ClipboardList)
    : (CATEGORY_ICONS[category] ?? ClipboardList);
  const tint =
    color && color.toLowerCase() !== LEGACY_DEFAULT_COLOR
      ? color
      : (CATEGORY_TINTS[category] ?? '#F7A5A5');

  return (
    <View
      style={{ backgroundColor: `${tint}1A`, borderColor: `${tint}33` }}
      className={cn(
        'h-10 w-10 items-center justify-center rounded-md border',
        className,
      )}
    >
      <Icon size={size} color={tint} />
    </View>
  );
}
