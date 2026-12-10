import type { LucideIcon } from '@/components/ui/icons';
import { View } from 'react-native';

import { AppText, Muted } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';

/**
 * Empty state — shown instead of a blank list.
 *
 * A dashed hairline keeps the block visually quiet, while the coral icon tile
 * gives it one point of colour. Always says *why* it is empty and offers the
 * next action, so a brand-new household is never a dead end.
 */
export function EmptyState({
  icon: Icon,
  title,
  message,
  actionLabel,
  onAction,
  variant = 'default',
  className,
}: {
  icon: LucideIcon;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  variant?: 'default' | 'compact';
  className?: string;
}) {
  const compact = variant === 'compact';

  return (
    <View
      className={cn(
        'items-center justify-center rounded-md border border-dashed border-border bg-surface/50',
        compact ? 'gap-1.5 px-4 py-5' : 'gap-2.5 px-4 py-7',
        className,
      )}
    >
      <View
        className={cn(
          'items-center justify-center rounded-md border border-primary/20 bg-primary/10',
          compact ? 'h-9 w-9' : 'h-10 w-10',
        )}
      >
        <Icon size={compact ? 18 : 20} color="#F7A5A5" />
      </View>

      <AppText
        variant={compact ? 'subheading' : 'heading'}
        className="text-center"
      >
        {title}
      </AppText>
      <Muted className="text-center leading-5">{message}</Muted>

      {actionLabel && onAction ? (
        <Button size="sm" variant="secondary" onPress={onAction} className="mt-0.5">
          {actionLabel}
        </Button>
      ) : null}
    </View>
  );
}
