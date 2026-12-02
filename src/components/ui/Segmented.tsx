import { Pressable, ScrollView, Text, View } from 'react-native';

import { cn } from '@/components/ui/cn';

/**
 * Chip segmented control (filter tabs).
 *
 * The selected chip fills with periwinkle and flips its label to near-black;
 * the rest stay flat on the surface with a hairline border. Purely
 * presentational — the parent owns the selected value.
 *
 * `scrollable` lets a long option set (five schedule types) scroll sideways
 * instead of squeezing or truncating its labels.
 *
 * No shadow utilities are used here at all. NativeWind's variable-upgrade path
 * (triggered when a shadow class appears after the first render) used to crash
 * inside expo-router; keeping every branch shadow-free is part of the fix.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
  scrollable = false,
  className,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
  scrollable?: boolean;
  className?: string;
}) {
  const chips = options.map((option) => {
    const active = option.value === value;
    return (
      <Pressable
        key={option.value}
        onPress={() => onChange(option.value)}
        accessibilityRole="tab"
        accessibilityLabel={option.label}
        accessibilityState={{ selected: active }}
        className={cn(
          'items-center justify-center rounded-full border',
          scrollable ? 'px-4' : 'flex-1',
          size === 'sm' ? 'py-1.5' : 'py-2',
          active
            ? 'border-secondary bg-secondary'
            : 'border-border bg-surface active:opacity-75',
        )}
      >
        <Text
          className={cn(
            'font-label uppercase',
            size === 'sm' ? 'text-[9px] tracking-[0.6px]' : 'text-2xs tracking-[1px]',
            active ? 'text-[#0F0F11]' : 'text-on-surface-variant',
          )}
          numberOfLines={1}
        >
          {option.label}
        </Text>
      </Pressable>
    );
  });

  if (scrollable) {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 6 }}
        accessibilityRole="tablist"
        className={className}
      >
        {chips}
      </ScrollView>
    );
  }

  return (
    <View className={cn('flex-row gap-2', className)} accessibilityRole="tablist">
      {chips}
    </View>
  );
}
