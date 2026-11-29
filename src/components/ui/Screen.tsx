import { router } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { Pressable, ScrollView, View, type ViewProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';

/**
 * Page shell: safe area, consistent padding and an optional header.
 *
 * Every screen uses this so spacing and the header look identical
 * throughout the app.
 */
export function Screen({
  title,
  subtitle,
  showBack = false,
  onBack,
  right,
  scroll = true,
  padded = true,
  className,
  children,
  footer,
}: {
  title?: string;
  subtitle?: string;
  showBack?: boolean;
  onBack?: () => void;
  right?: React.ReactNode;
  scroll?: boolean;
  padded?: boolean;
  className?: string;
  children: React.ReactNode;
  /** Pinned action area (e.g. the "New task" button). */
  footer?: React.ReactNode;
}) {
  const handleBack = onBack ?? (() => router.back());

  const header =
    title || showBack || right ? (
      <View className="mb-4 flex-row items-start justify-between gap-3 px-5 pt-2">
        <View className="flex-1 flex-row items-center gap-2">
          {showBack ? (
            <Pressable
              onPress={handleBack}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              hitSlop={12}
              className="-ml-2 h-10 w-10 items-center justify-center rounded-full active:bg-surface-sunken dark:active:bg-dsurface-sunken"
            >
              <ChevronLeft size={24} className="text-neutral-800 dark:text-neutral-200" />
            </Pressable>
          ) : null}
          <View className="flex-1">
            {title ? (
              <AppText variant="title" numberOfLines={1}>
                {title}
              </AppText>
            ) : null}
            {subtitle ? (
              <AppText variant="caption" className="mt-0.5 text-surface-muted dark:text-dsurface-muted">
                {subtitle}
              </AppText>
            ) : null}
          </View>
        </View>
        {right ? <View className="flex-row items-center gap-2">{right}</View> : null}
      </View>
    ) : null;

  const body = scroll ? (
    <ScrollView
      contentContainerStyle={{ paddingBottom: 32 }}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {header}
      <View className={cn(padded && 'px-5', 'gap-4')}>{children}</View>
    </ScrollView>
  ) : (
    <View className="flex-1">
      {header}
      <View className={cn(padded && 'px-5', 'flex-1 gap-4')}>{children}</View>
    </View>
  );

  return (
    <SafeAreaView className="flex-1 bg-surface dark:bg-dsurface" edges={['top', 'left', 'right']}>
      <View className="flex-1">{body}</View>
      {footer ? (
        <View className="border-t border-surface-border/70 dark:border-dsurface-border bg-surface-raised dark:bg-dsurface-raised px-5 pb-4 pt-3">
          {footer}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

/** Section heading inside a screen. */
export function SectionTitle({
  children,
  action,
  className,
}: {
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <View className={cn('mb-2 mt-2 flex-row items-center justify-between', className)}>
      <AppText variant="label" className="text-surface-muted dark:text-dsurface-muted">
        {children}
      </AppText>
      {action}
    </View>
  );
}
