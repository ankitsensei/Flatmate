import { router } from 'expo-router';
import type { LucideIcon } from 'lucide-react-native';
import { View } from 'react-native';

import { AppText, Muted } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';

/**
 * Empty state — shown instead of a blank list.
 *
 * Always says *why* it is empty and offers the next action, so a brand-new
 * household is never a dead end.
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
        'items-center justify-center rounded-card border border-dashed border-surface-border dark:border-dsurface-border',
        'bg-surface-raised/60 dark:bg-dsurface-raised/60',
        compact ? 'gap-2 px-5 py-7' : 'gap-3 px-6 py-10',
        className,
      )}
    >
      <View className="h-12 w-12 items-center justify-center rounded-2xl bg-primary-100 dark:bg-primary-950">
        <Icon size={22} className="text-primary-600 dark:text-primary-400" strokeWidth={2} />
      </View>

      <AppText variant="subheading" className="text-center">
        {title}
      </AppText>
      <Muted className="text-center leading-5">{message}</Muted>

      {actionLabel && onAction ? (
        <Button size="sm" variant="secondary" onPress={onAction} className="mt-1">
          {actionLabel}
        </Button>
      ) : null}
    </View>
  );
}

/** Convenience: an empty state whose action navigates somewhere. */
export function EmptyStateLink({
  icon,
  title,
  message,
  actionLabel,
  href,
}: {
  icon: LucideIcon;
  title: string;
  message: string;
  actionLabel?: string;
  href: string;
}) {
  return (
    <EmptyState
      icon={icon}
      title={title}
      message={message}
      actionLabel={actionLabel}
      onAction={() => router.push(href as never)}
    />
  );
}
