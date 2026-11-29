import { Redirect, Stack } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';

import { AppText, Muted } from '@/components/ui/Card';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { useAuth } from '@/lib/auth/AuthProvider';
import { ActiveHouseholdProvider, useActiveHousehold } from '@/lib/household/active-household';
import { registerForPush } from '@/lib/notifications';

/**
 * Authenticated area.
 *
 * Wraps everything in the active-household context and sends the user to
 * onboarding when they belong to no flat yet.
 *
 * Screen options (e.g. modal presentation) are set from inside each route
 * file, so this Stack only declares the global defaults.
 */
export default function AppLayout() {
  const { session, isLoading } = useAuth();

  if (isLoading) return <LoadingScreen />;
  if (!session) return <Redirect href="/(auth)/sign-in" />;

  return (
    <ActiveHouseholdProvider userId={session.user.id}>
      <HouseholdGate />
      <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right' }} />
    </ActiveHouseholdProvider>
  );
}

/** Redirects brand-new users to onboarding; registers push once ready. */
function HouseholdGate() {
  const { needsHousehold, activeId, households } = useActiveHousehold();
  const { user } = useAuth();
  const userId = user?.id ?? null;

  // Register the push token in the background — never blocks the UI.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void (async () => {
      if (cancelled) return;
      await registerForPush(userId);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (needsHousehold) return <Redirect href="/(app)/onboarding/create" />;

  // Still loading the list: show a light placeholder rather than flashing
  // the dashboard with no household selected.
  if (!activeId && households.length === 0) return <LoadingScreen />;

  return null;
}

function LoadingScreen() {
  return (
    <View className="flex-1 bg-surface px-5 pt-14 dark:bg-dsurface">
      <AppText variant="title">FlatMate</AppText>
      <Muted className="mt-1">Loading your flat…</Muted>
      <View className="mt-6">
        <ListSkeleton count={3} />
      </View>
    </View>
  );
}
