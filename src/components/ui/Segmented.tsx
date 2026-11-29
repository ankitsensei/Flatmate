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
              active
                ? 'bg-surface-raised dark:bg-dsurface-raised shadow-soft'
                : 'bg-transparent',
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
