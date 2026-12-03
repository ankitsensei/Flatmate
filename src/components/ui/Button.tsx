import { Children, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, type PressableProps, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';

import { AURA } from '@/components/ui/aura';
import { cn } from '@/components/ui/cn';

/**
 * The app's one button.
 *
 * - Primary is a coral pill with dark type — the single strongest action on a
 *   screen. Secondary is a flat outlined surface; ghost is text-only; danger
 *   is reserved for destructive confirmations.
 * - A subtle haptic tap makes it feel responsive without animation libraries.
 * - `loading` keeps the width stable and blocks double taps — important for
 *   actions like "complete" that must not fire twice.
 * - `aura` opts into the coloured glow. It is only used by focal actions such
 *   as the centre tab-bar FAB; ordinary buttons stay flat.
 */

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
type Size = 'sm' | 'md' | 'lg';

const VARIANTS: Record<Variant, { base: string; text: string; spinner: string }> = {
  primary: {
    base: 'bg-primary active:opacity-80',
    text: 'text-[#1A1A1C]',
    spinner: '#1A1A1C',
  },
  success: {
    base: 'bg-success active:opacity-80',
    text: 'text-[#0F0F11]',
    spinner: '#0F0F11',
  },
  secondary: {
    base: 'border border-border bg-surface-alt active:opacity-75',
    text: 'text-on-surface',
    spinner: '#FAFAFA',
  },
  ghost: {
    base: 'bg-transparent active:opacity-60',
    text: 'text-primary',
    spinner: '#F7A5A5',
  },
  danger: {
    base: 'bg-error active:opacity-80',
    text: 'text-white',
    spinner: '#FFFFFF',
  },
};

const SIZES: Record<Size, { button: string; text: string }> = {
  sm: { button: 'h-9 px-4', text: 'text-2xs' },
  md: { button: 'h-11 px-5', text: 'text-2xs' },
  lg: { button: 'h-14 px-6', text: 'text-xs' },
};

type ButtonProps = Omit<PressableProps, 'className'> & {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  /** Icon rendered before the label. */
  icon?: React.ReactNode;
  /** Stretch to the full width of the parent. */
  fullWidth?: boolean;
  /** Opt into the coral aura — focal actions only. */
  aura?: boolean;
  className?: string;
  children?: ReactNode;
};

/**
 * True when every child is plain text.
 *
 * `Leave {flat.name}` compiles to `['Leave ', 'We4']`, not a single string.
 * Wrapping only `typeof children === 'string'` left that array as a bare
 * child of a View, which React Native rejects at runtime with
 * "Text strings must be rendered within a <Text> component."
 */
function isPlainText(children: ReactNode): boolean {
  const nodes = Children.toArray(children);
  return (
    nodes.length > 0 &&
    nodes.every((node) => typeof node === 'string' || typeof node === 'number')
  );
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  fullWidth,
  aura = false,
  disabled,
  className,
  children,
  onPress,
  ...rest
}: ButtonProps) {
  const v = VARIANTS[variant];
  const s = SIZES[size];
  const isDisabled = disabled || loading;
  const textOnlyLabel = isPlainText(children);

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
      style={aura ? AURA : undefined}
      className={cn(
        'flex-row items-center justify-center gap-2 rounded-full',
        s.button,
        v.base,
        isDisabled && 'opacity-40',
        fullWidth && 'w-full',
        className,
      )}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator color={v.spinner} size="small" />
      ) : (
        <View className="flex-row items-center justify-center gap-2">
          {icon}
          {textOnlyLabel ? (
            <Text
              className={cn(
                'font-label uppercase tracking-[1.2px] text-center',
                s.text,
                v.text,
              )}
              numberOfLines={1}
            >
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
