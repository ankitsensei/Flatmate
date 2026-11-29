import { Redirect } from 'expo-router';
import { View } from 'react-native';

import { AppText, Muted } from '@/components/ui/Card';
import { Screen } from '@/components/ui/Screen';
import { Skeleton } from '@/components/ui/Skeleton';
import { useAuth } from '@/lib/auth/AuthProvider';

/**
 * Entry gate.
 *
 * Decides where the app opens:
 *   not signed in  → sign in
 *   signed in      → the household area (which then checks for onboarding)
 */
export default function Index() {
  const { session, isLoading } = useAuth();

  if (isLoading) return <BootScreen />;

  if (!session) return <Redirect href="/(auth)/sign-in" />;
  return <Redirect href="/(app)/(tabs)" />;
}

function BootScreen() {
  return (
    <Screen scroll={false} padded>
      <View className="mt-6 gap-2">
        <AppText variant="title">FlatMate</AppText>
        <Muted>Your flat. Your chores. No confusion.</Muted>
      </View>
      <View className="mt-8 gap-3">
        <Skeleton height={120} radius={20} />
        <Skeleton height={68} radius={20} />
        <Skeleton height={68} radius={20} />
      </View>
    </Screen>
  );
}
