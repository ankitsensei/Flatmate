import { Text, TextInput, View, type TextInputProps } from 'react-native';

import { cn } from '@/components/ui/cn';

/**
 * Labeled text field with inline validation.
 *
 * Errors are announced to screen readers and rendered directly under the
 * field so the user never has to guess what went wrong.
 */
export type InputProps = TextInputProps & {
  label?: string;
  error?: string | null;
  hint?: string;
  /** Renders a leading icon slot (decorative). */
  icon?: React.ReactNode;
  containerClassName?: string;
};

export function Input({
  label,
  error,
  hint,
  icon,
  containerClassName,
  className,
  ...rest
}: InputProps) {
  return (
    <View className={cn('gap-1.5', containerClassName)}>
      {label ? (
        <Text className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
          {label}
        </Text>
      ) : null}

      <View
        className={cn(
          'flex-row items-center gap-2 rounded-xl border bg-surface-raised dark:bg-dsurface-raised px-3.5',
          'h-12',
          error
            ? 'border-danger'
            : 'border-surface-border dark:border-dsurface-border focus-within:border-primary-500',
        )}
      >
        {icon}
        <TextInput
          placeholderTextColor="#9a948c"
          className={cn('flex-1 text-[15px] text-neutral-900 dark:text-neutral-50 py-0', className)}
          accessibilityLabel={label ?? rest.placeholder}
          {...rest}
        />
      </View>

      {error ? (
        <Text
          className="text-xs font-medium text-danger"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {error}
        </Text>
      ) : hint ? (
        <Text className="text-xs text-surface-muted dark:text-dsurface-muted">{hint}</Text>
      ) : null}
    </View>
  );
}
