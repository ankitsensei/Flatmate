import { Link, router } from 'expo-router';
import { ChevronLeft } from '@/components/ui/icons';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText, Muted } from '@/components/ui/Card';
import { LogoMark } from '@/components/ui/LogoMark';
import { cn } from '@/components/ui/cn';

/**
 * Shared frame for the four auth screens.
 *
 * Layout, top to bottom:
 *   1. A fixed decorative glow (coral, periwinkle and butter circles) that
 *      sits behind the content and does not scroll away — it gives the
 *      near-black canvas depth without an image asset or a gradient.
 *   2. Brand block: coral logo tile, wordmark, uppercase headline, subtitle.
 *   3. A flat surface holding the form, so inputs read as one grouped unit.
 *   4. The "switch screen" link below the card.
 *
 * The column is capped at `max-w-md` and centred, so on web the form stays a
 * readable width instead of stretching across a desktop window.
 */
export function AuthShell({
  title,
  subtitle,
  children,
  footer,
  showBack = false,
  onBack,
  className,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** Show a back control when this screen was opened from inside the app. */
  showBack?: boolean;
  onBack?: () => void;
  className?: string;
}) {
  return (
    <SafeAreaView className="flex-1 bg-background">
      <View className="flex-1 overflow-hidden">
        {showBack ? (
          <Pressable
            onPress={onBack ?? (() => router.back())}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={12}
            className="absolute left-5 top-3 z-10 h-10 w-10 items-center justify-center rounded-full border border-border bg-surface active:opacity-70"
          >
            <ChevronLeft size={20} color="#FAFAFA" />
          </Pressable>
        ) : null}
        {/* Decorative glow — pure decoration, never interactive. */}
        <View
          pointerEvents="none"
          className="absolute -right-24 -top-28 h-72 w-72 rounded-full bg-primary/10"
        />
        <View
          pointerEvents="none"
          className="absolute -left-28 top-52 h-56 w-56 rounded-full bg-secondary/10"
        />
        <View
          pointerEvents="none"
          className="absolute -bottom-32 -right-20 h-64 w-64 rounded-full bg-accent/5"
        />

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          className="flex-1"
        >
          <ScrollView
            contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', width: '100%' }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View className={cn('w-full max-w-md gap-6 self-center px-6 py-8', className)}>
              {/* Brand block */}
              <View className="items-center gap-1.5">
                <View className="h-16 w-16 items-center justify-center rounded-xl border border-primary/30 bg-primary">
                  <LogoMark size={48} color="#1A1A1C" />
                </View>
                <AppText variant="label" className="mt-2 text-primary">
                  FlatMate
                </AppText>
                <AppText variant="display" className="mt-1 text-center">
                  {title}
                </AppText>
                <Muted className="mt-1 max-w-xs text-center leading-5">{subtitle}</Muted>
              </View>

              {/* Form card */}
              <View className="gap-4 rounded-xl border border-border bg-surface p-5">
                {children}
              </View>

              {footer ? <View className="items-center gap-1">{footer}</View> : null}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </SafeAreaView>
  );
}

/** "Don't have an account? Sign up" style link. */
export function AuthLink({ to, label, action }: { to: string; label: string; action: string }) {
  return (
    <AppText variant="body" className="text-center text-on-surface-variant">
      {label}{' '}
      <Link href={to as never} className="font-label text-primary uppercase tracking-[0.6px]">
        {action}
      </Link>
    </AppText>
  );
}
