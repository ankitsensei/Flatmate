import { Link } from 'expo-router';
import { Home } from 'lucide-react-native';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText, Muted } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';

/**
 * Shared frame for the four auth screens: logo, headline, form slot and the
 * "switch screen" link at the bottom.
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
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1"
      >
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View className={cn('gap-7 px-7', className)}>
            <View className="items-center gap-3">
              <View className="h-16 w-16 items-center justify-center rounded-3xl bg-primary-600 shadow-card">
                <Home size={30} color="#ffffff" strokeWidth={2.2} />
              </View>
              <AppText variant="title" className="text-center">
                {title}
              </AppText>
              <Muted className="text-center leading-5">{subtitle}</Muted>
            </View>

            <View className="gap-4">{children}</View>

            {footer ? <View className="items-center gap-1">{footer}</View> : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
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
