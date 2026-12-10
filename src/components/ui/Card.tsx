import { Text, type TextProps, View, type ViewProps } from 'react-native';

import { cn } from '@/components/ui/cn';

/**
 * Flat card on the Midnight canvas.
 *
 * Separation comes from a single hairline border, never a drop shadow — the
 * design system reserves coloured auras for the FAB and the one focal tile on
 * a screen.
 */
export function Card({ className, ...rest }: ViewProps & { className?: string }) {
  return (
    <View
      className={cn('rounded-md border border-border bg-surface', className)}
      {...rest}
    />
  );
}

type TypographyVariant =
  | 'display'
  | 'title'
  | 'entity'
  | 'heading'
  | 'subheading'
  | 'body'
  | 'caption'
  | 'label'
  | 'numeral'
  | 'mono';

/**
 * Space Grotesk carries headlines and numerals; Plus Jakarta Sans carries
 * labels (700, all-caps, wide tracking) and body copy; JetBrains Mono carries
 * ratios and other tabular numbers.
 */
const TYPE: Record<TypographyVariant, string> = {
  display: 'font-heading text-[28px] leading-[28px] tracking-[-0.56px] uppercase',
  title: 'font-heading text-[20px] leading-[22px] tracking-[-0.4px] uppercase',
  // Same scale as `title`, without the all-caps treatment: for titles that
  // are user data (a task's name), where shouting the text would be wrong.
  entity: 'font-heading text-display-md',
  heading: 'font-heading text-headline-md',
  subheading: 'font-label text-[15px]',
  body: 'font-sans text-[14px]',
  caption: 'font-sans text-xs',
  label: 'font-label text-2xs uppercase tracking-[1.2px]',
  numeral: 'font-heading text-[22px] leading-[22px] tracking-[-0.22px]',
  mono: 'font-mono text-sm',
};

/**
 * True when a className already sets a text colour, so the default yields.
 *
 * Only real colour utilities count — `text-center`, `text-xs` and friends are
 * alignment/size, and treating them as colours would leave the text with the
 * platform default (black) on the dark canvas.
 */
const TEXT_COLOR =
  /(^|\s)(dark:)?text-(on-surface(-variant)?|primary(-[0-9]{2,3})?|secondary(-[0-9]{2,3})?|accent(-[0-9]{2,3})?|success|warning|danger|error|violet|coral|white|black|background|surface(-[a-z]+)?|foreground|neutral-[0-9]{2,3}|\[[^\]]+\])/;

function hasTextColor(className?: string): boolean {
  return Boolean(className && TEXT_COLOR.test(className));
}

/**
 * Text with the app's typography scale. Always use this instead of raw
 * <Text> so headings and labels stay consistent across screens.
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
        !hasTextColor(className) && 'text-on-surface',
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
      className={cn(
        'font-sans text-[13px]',
        !hasTextColor(className) && 'text-on-surface-variant',
        className,
      )}
      {...rest}
    />
  );
}
