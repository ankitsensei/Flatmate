import { router } from 'expo-router';
import { ChevronLeft } from '@/components/ui/icons';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';

/**
 * Page shell: safe area, consistent padding and an optional header.
 *
 * The header follows the dashboard's editorial rhythm: an all-caps eyebrow,
 * then the screen title in Space Grotesk caps, then optional supporting copy.
 * Every screen uses this so spacing and the header look identical throughout
 * the app.
 */
export function Screen({
  eyebrow,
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
  refreshing = false,
  onRefresh,
}: {
  /** Small all-caps context line above the title. */
  eyebrow?: string;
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
  /** Pull-to-refresh, for screens whose data changes often. */
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const handleBack = onBack ?? (() => router.back());

  const header =
    title || eyebrow || showBack || right ? (
      <View className="mb-3 flex-row items-start justify-between gap-3 px-4 pt-2">
        <View className="flex-1 flex-row items-start gap-2">
          {showBack ? (
            <Pressable
              onPress={handleBack}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              hitSlop={12}
              className="-ml-1.5 mt-0.5 h-9 w-9 items-center justify-center rounded-full border border-border bg-surface active:opacity-70"
            >
              <ChevronLeft size={18} color="#FAFAFA" />
            </Pressable>
          ) : null}
          <View className="flex-1">
            {eyebrow ? (
              <AppText variant="label" className="mb-1 text-primary">
                {eyebrow}
              </AppText>
            ) : null}
            {title ? (
              <AppText variant="title" numberOfLines={2}>
                {title}
              </AppText>
            ) : null}
            {subtitle ? (
              <AppText variant="caption" className="mt-0.5 text-on-surface-variant">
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
      contentContainerStyle={{ paddingBottom: 24 }}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#F7A5A5"
            colors={['#F7A5A5']}
            progressBackgroundColor="#1A1A1C"
          />
        ) : undefined
      }
    >
      {header}
      <View className={cn(padded && 'px-4', 'gap-3')}>{children}</View>
    </ScrollView>
  ) : (
    <View className="flex-1">
      {header}
      <View className={cn(padded && 'px-4', 'flex-1 gap-3')}>{children}</View>
    </View>
  );

  return (
    <SafeAreaView
      className={cn('flex-1 bg-background', className)}
      edges={['top', 'left', 'right']}
    >
      <View className="flex-1">{body}</View>
      {footer ? (
        <View className="border-t border-border bg-background px-4 pb-3 pt-2.5">{footer}</View>
      ) : null}
    </SafeAreaView>
  );
}

/**
 * Section heading inside a screen: an all-caps micro-label, a hairline that
 * runs to the edge, then an optional action.
 */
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
    <View className={cn('mb-2 mt-0.5 flex-row items-center gap-2.5', className)}>
      <AppText variant="label" className="text-on-surface-variant">
        {children}
      </AppText>
      <View className="h-px flex-1 bg-border" />
      {action}
    </View>
  );
}
