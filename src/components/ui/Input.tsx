import { Eye, EyeOff } from '@/components/ui/icons';
import { useState } from 'react';
import { Pressable, Text, TextInput, View, type TextInputProps } from 'react-native';

import { cn } from '@/components/ui/cn';

/**
 * Labeled text field with inline validation.
 *
 * - The label is a Plus Jakarta 700 all-caps micro-label, matching every other
 *   field label in the system.
 * - The field sits on the raised surface at the large radius with a hairline
 *   border; focus switches the hairline to butter yellow.
 * - Errors are announced to screen readers and rendered directly under the
 *   field so the user never has to guess what went wrong.
 * - Password fields get an eye toggle, so a typo is visible before submit
 *   instead of costing a failed sign-in.
 */
type InputProps = TextInputProps & {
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
    <View className={cn('gap-2', containerClassName)}>
      {label ? (
        <Text className="font-label text-2xs uppercase tracking-[1.2px] text-on-surface-variant">
          {label}
        </Text>
      ) : null}

      <View
        className={cn(
          'flex-row items-center gap-2 rounded-lg border bg-surface px-4',
          'min-h-14',
          error ? 'border-error' : focused ? 'border-accent' : 'border-border',
        )}
      >
        {icon}
        <TextInput
          placeholderTextColor="#71717A"
          className={cn('flex-1 py-3 font-sans text-[15px] text-on-surface', className)}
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
              <EyeOff size={18} color="#A1A1AA" />
            ) : (
              <Eye size={18} color="#A1A1AA" />
            )}
          </Pressable>
        ) : null}
      </View>

      {error ? (
        <Text
          className="font-sans text-xs text-error"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {error}
        </Text>
      ) : hint ? (
        <Text className="font-sans text-xs text-on-surface-variant">{hint}</Text>
      ) : null}
    </View>
  );
}
