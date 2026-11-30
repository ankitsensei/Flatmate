import { Eye, EyeOff } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, Text, TextInput, View, type TextInputProps } from 'react-native';

import { cn } from '@/components/ui/cn';

/**
 * Labeled text field with inline validation.
 *
 * - Errors are announced to screen readers and rendered directly under the
 *   field so the user never has to guess what went wrong.
 * - The border turns emerald while the field has focus, which makes the
 *   active field obvious on both touch and web.
 * - Password fields get an eye toggle, so a typo is visible before submit
 *   instead of costing a failed sign-in.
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
  secureTextEntry,
  onFocus,
  onBlur,
  ...rest
}: InputProps) {
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const showReveal = Boolean(secureTextEntry);

  return (
    <View className={cn('gap-1.5', containerClassName)}>
      {label ? (
        <Text className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
          {label}
        </Text>
      ) : null}

      <View
        className={cn(
          'flex-row items-center gap-2 rounded-xl border bg-surface-raised px-3.5',
          'h-12 dark:bg-dsurface-raised',
          error
            ? 'border-danger'
            : focused
              ? 'border-primary-500 bg-primary-500/5 dark:bg-primary-500/10'
              : 'border-surface-border dark:border-dsurface-border',
        )}
      >
        {icon}
        <TextInput
          placeholderTextColor="#9a948c"
          className={cn('flex-1 text-[15px] text-neutral-900 dark:text-neutral-50 py-0', className)}
          accessibilityLabel={label ?? rest.placeholder}
          secureTextEntry={showReveal ? !revealed : undefined}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          {...rest}
        />

        {showReveal ? (
          <Pressable
            onPress={() => setRevealed((r) => !r)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={revealed ? 'Hide password' : 'Show password'}
            className="items-center justify-center rounded-full p-1 active:opacity-60"
          >
            {revealed ? (
              <EyeOff size={18} className="text-surface-muted dark:text-dsurface-muted" />
            ) : (
              <Eye size={18} className="text-surface-muted dark:text-dsurface-muted" />
            )}
          </Pressable>
        ) : null}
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
