import { Pressable, View } from 'react-native';

import { AppText } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';

/**
 * Pill segmented control (filter tabs).
 * Purely presentational — the parent owns the selected value.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
  className,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
  className?: string;
}) {
  return (
    <View
      className={cn(
        'flex-row rounded-pill bg-surface-sunken dark:bg-dsurface-sunken p-1',
        className,
      )}
      accessibilityRole="tablist"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            accessibilityState={{ selected: active }}
            className={cn(
              'flex-1 items-center justify-center rounded-pill',
              size === 'sm' ? 'py-1.5' : 'py-2',
              // Every branch must set --tw-shadow-color on the *first* render.
              // Adding a shadow class later makes NativeWind take its
              // "variables upgrade" path, whose dev-only warning serializes
              // the component's props and crashes inside expo-router.
              // shadow-transparent contributes only the variable (no visible
              // shadow), so inactive pills still look flat.
              active
                ? 'bg-surface-raised dark:bg-dsurface-raised shadow-soft'
                : 'bg-transparent shadow-transparent',
            )}
          >
            <AppText
              variant="caption"
              className={cn(
                active
                  ? 'font-bold text-neutral-900 dark:text-neutral-50'
                  : 'font-medium text-surface-muted dark:text-dsurface-muted',
              )}
            >
              {option.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}
