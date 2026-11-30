import { Link } from 'expo-router';
import { Home } from 'lucide-react-native';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText, Muted } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';

/**
 * Shared frame for the four auth screens.
 *
 * Layout, top to bottom:
 *   1. A fixed decorative glow (soft emerald circles) that sits behind the
 *      content and does not scroll away — it gives the screen depth without
 *      an image asset or a gradient dependency.
 *   2. Brand block: logo tile, wordmark, headline, subtitle.
 *   3. A raised card holding the form, so inputs read as one grouped unit.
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
  className,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}) {
  return (
    <SafeAreaView className="flex-1 bg-surface dark:bg-dsurface">
      <View className="flex-1 overflow-hidden">
        {/* Decorative glow — pure decoration, never interactive. */}
        <View
          pointerEvents="none"
          className="absolute -right-24 -top-28 h-72 w-72 rounded-full bg-primary-500/15 dark:bg-primary-500/10"
        />
        <View
          pointerEvents="none"
          className="absolute -left-28 top-52 h-56 w-56 rounded-full bg-primary-400/20 dark:bg-primary-400/10"
        />
        <View
          pointerEvents="none"
          className="absolute -bottom-32 -right-20 h-64 w-64 rounded-full bg-primary-600/10 dark:bg-primary-600/15"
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
                <View className="h-16 w-16 items-center justify-center rounded-[22px] bg-primary-600 shadow-card">
                  <Home size={30} color="#ffffff" strokeWidth={2.2} />
                </View>
                <AppText
                  variant="label"
                  className="mt-2 text-primary-600 dark:text-primary-400"
                >
                  FlatMate
                </AppText>
                <AppText variant="display" className="mt-1 text-center">
                  {title}
                </AppText>
                <Muted className="mt-1 max-w-xs text-center leading-5">{subtitle}</Muted>
              </View>

              {/* Form card */}
              <View className="gap-4 rounded-card border border-surface-border/70 bg-surface-raised p-5 shadow-card dark:border-dsurface-border dark:bg-dsurface-raised dark:shadow-card-dark">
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
    <AppText variant="body" className="text-center text-surface-muted dark:text-dsurface-muted">
      {label}{' '}
      <Link href={to as never} className="font-semibold text-primary-600 dark:text-primary-400">
        {action}
      </Link>
    </AppText>
  );
}
