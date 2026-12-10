import { Text, View } from 'react-native';

import { categorical } from '@/config/theme';

/**
 * Flatmate names as small tinted pills.
 *
 * The feed reads as one sentence per row, so the names need to sit inline with
 * body copy instead of breaking it into columns. A plain `<Text>` background
 * would be a rectangle on Android (background spans are not rounded there),
 * hence the tiny wrapping View.
 */

const TINTS = [
  categorical.coral,
  categorical.periwinkle,
  categorical.butter,
  categorical.mint,
  categorical.violet,
  categorical.coralRed,
] as const;

/** Stable per-name tint, so someone keeps the same colour across rows. */
export function nameTint(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return TINTS[hash % TINTS.length]!;
}

type Size = 'sm' | 'md';

export function NameChip({ name, size = 'md' }: { name: string; size?: Size }) {
  const tint = nameTint(name);
  const small = size === 'sm';

  return (
    <View
      className={small ? 'rounded-pill px-1 py-px' : 'rounded-pill px-1.5 py-px'}
      style={{ backgroundColor: `${tint}2e` }}
    >
      <Text
        className={
          small
            ? 'font-sans text-[11px] leading-[14px]'
            : 'font-sans text-[14px] leading-[18px]'
        }
        style={{ color: tint }}
      >
        {name}
      </Text>
    </View>
  );
}
