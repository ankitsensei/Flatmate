import { Text, type TextProps, View, type ViewProps } from 'react-native';

import { cn } from '@/components/ui/cn';

/** Rounded card with the app's subtle elevation, light and dark aware. */
export function Card({ className, ...rest }: ViewProps & { className?: string }) {
  return (
    <View
      className={cn(
        'rounded-card bg-surface-raised dark:bg-dsurface-raised',
        'border border-surface-border/70 dark:border-dsurface-border',
        'shadow-card dark:shadow-card-dark',
        className,
      )}
      {...rest}
    />
  );
}

/** A card that is tappable — used for task rows and list items. */
export function PressableCard({
  className,
  children,
  ...rest
}: ViewProps & { className?: string }) {
  return (
    <View
      className={cn(
        'rounded-card bg-surface-raised dark:bg-dsurface-raised',
        'border border-surface-border/70 dark:border-dsurface-border',
        'shadow-card dark:shadow-card-dark',
        'active:opacity-90',
        className,
      )}
      {...rest}
    >
      {children}
    </View>
  );
}

type TypographyVariant =
  | 'display'
  | 'title'
  | 'heading'
  | 'subheading'
  | 'body'
  | 'caption'
  | 'label'
  | 'mono';

const TYPE: Record<TypographyVariant, string> = {
  display: 'text-3xl font-extrabold tracking-tight',
  title: 'text-2xl font-bold tracking-tight',
  heading: 'text-lg font-bold',
  subheading: 'text-base font-semibold',
  body: 'text-[15px] font-normal',
  caption: 'text-xs font-medium',
  label: 'text-2xs font-semibold uppercase tracking-wide',
  mono: 'text-sm font-medium',
};

/**
 * Text with the app's typography scale. Always use this instead of raw
 * <Text> so headings and body copy stay consistent across screens.
 */
export function AppText({
  variant = 'body',
  className,
  numberOfLines,
  children,
  ...rest
}: TextProps & { variant?: TypographyVariant; className?: string }) {
  return (
    <Text
      numberOfLines={numberOfLines}
      className={cn(
        TYPE[variant],
        'text-neutral-900 dark:text-neutral-50',
        // Colours can be overridden by passing className.
        className,
      )}
      {...rest}
    >
      {children}
    </Text>
  );
}

/** Secondary/muted copy. */
export function Muted({ className, ...rest }: TextProps & { className?: string }) {
  return (
    <Text
      className={cn('text-sm text-surface-muted dark:text-dsurface-muted', className)}
      {...rest}
    />
  );
}
