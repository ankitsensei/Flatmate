import { ActivityIndicator, Pressable, type PressableProps, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';

import { cn } from '@/components/ui/cn';

/**
 * The app's one button.
 *
 * - `variant` covers the four roles used everywhere (primary / secondary /
 *   ghost / danger) so a screen never invents its own colours.
 * - A subtle haptic tap makes it feel responsive without animation libraries.
 * - `loading` keeps the width stable and blocks double taps — important for
 *   actions like "complete" that must not fire twice.
 */

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
type Size = 'sm' | 'md' | 'lg';

const VARIANTS: Record<
  Variant,
  { base: string; pressed: string; text: string; disabled: string }
> = {
  primary: {
    base: 'bg-primary-600',
    pressed: 'active:bg-primary-700',
    text: 'text-white',
    disabled: 'bg-primary-600/40',
  },
  success: {
    base: 'bg-success',
    pressed: 'active:bg-success/85',
    text: 'text-white',
    disabled: 'bg-success/40',
  },
  secondary: {
    base: 'bg-surface-sunken dark:bg-dsurface-sunken border border-surface-border dark:border-dsurface-border',
    pressed: 'active:bg-surface-border/60 dark:active:bg-dsurface-border/60',
    text: 'text-neutral-800 dark:text-neutral-100',
    disabled: 'opacity-50',
  },
  ghost: {
    base: 'bg-transparent',
    pressed: 'active:bg-surface-sunken dark:active:bg-dsurface-sunken',
    text: 'text-primary-700 dark:text-primary-300',
    disabled: 'opacity-50',
  },
  danger: {
    base: 'bg-danger',
    pressed: 'active:bg-danger/85',
    text: 'text-white',
    disabled: 'bg-danger/40',
  },
};

const SIZES: Record<Size, { button: string; text: string }> = {
  sm: { button: 'h-9 px-3.5 rounded-xl', text: 'text-sm font-semibold' },
  md: { button: 'h-11 px-4 rounded-xl', text: 'text-[15px] font-semibold' },
  lg: { button: 'h-14 px-5 rounded-2xl', text: 'text-base font-semibold' },
};

export type ButtonProps = Omit<PressableProps, 'className'> & {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  /** Icon rendered before the label. */
  icon?: React.ReactNode;
  /** Stretch to the full width of the parent. */
  fullWidth?: boolean;
  className?: string;
  children?: React.ReactNode;
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  fullWidth,
  disabled,
  className,
  children,
  onPress,
  ...rest
}: ButtonProps) {
  const v = VARIANTS[variant];
  const s = SIZES[size];
  const isDisabled = disabled || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={(event) => {
        if (isDisabled) return;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
        onPress?.(event);
      }}
      className={cn(
        'flex-row items-center justify-center gap-2',
        s.button,
        isDisabled ? v.disabled : cn(v.base, v.pressed),
        fullWidth && 'w-full',
        className,
      )}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator color="#fff" size="small" />
      ) : (
        <View className="flex-row items-center justify-center gap-2">
          {icon}
          {typeof children === 'string' ? (
            <Text className={cn(s.text, v.text, 'text-center')} numberOfLines={1}>
              {children}
            </Text>
          ) : (
            children
          )}
        </View>
      )}
    </Pressable>
  );
}
