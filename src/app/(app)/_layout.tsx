import { Redirect, router, Stack } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useEffect, useRef } from 'react';
import { AppState, View } from 'react-native';

import { AppText, Muted } from '@/components/ui/Card';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { useAuth } from '@/lib/auth/AuthProvider';
import { ActiveHouseholdProvider, useActiveHousehold } from '@/lib/household/active-household';
import { configurePushChannel, registerForPush } from '@/lib/notifications';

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
      <NotificationRouter />
      <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right' }} />
    </ActiveHouseholdProvider>
  );
}

/** Redirects brand-new users to onboarding; registers push once ready. */
function HouseholdGate() {
  const { needsHousehold, activeId, households } = useActiveHousehold();
  const { user } = useAuth();
  const userId = user?.id ?? null;

  // Register the push token in the background — after the first screen has
  // painted, so the permission prompt and token request never compete with
  // the dashboard's own queries. A token refresh on every foreground keeps
  // the stored address current without asking for permission again.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    let lastRun = 0;

    void configurePushChannel();

    const run = (prompt: boolean) => {
      if (cancelled) return;
      const now = Date.now();
      if (now - lastRun < 10_000) return;
      lastRun = now;
      void registerForPush(userId, { prompt });
    };

    const handle = requestIdleCallback(() => run(true), { timeout: 5_000 });
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') run(false);
    });

    return () => {
      cancelled = true;
      cancelIdleCallback(handle);
      subscription.remove();
    };
  }, [userId]);

  if (needsHousehold) return <Redirect href="/(app)/onboarding/create" />;

  // Still loading the list: show a light placeholder rather than flashing
  // the dashboard with no household selected.
  if (!activeId && households.length === 0) return <LoadingScreen />;

  return null;
}

/**
 * Opens the task a push notification is about.
 *
 * The listener covers taps while the app is running; the hook also returns the
 * response that launched a cold start. The identifier guard stops a re-render
 * from navigating to the same task twice, and the response is cleared after
 * handling so a later remount (sign-out/in) does not replay it.
 */
function NotificationRouter() {
  const response = Notifications.useLastNotificationResponse();
  const { activeId, households, select } = useActiveHousehold();
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!response) return;
    const identifier = response.notification.request.identifier;
    if (handled.current === identifier) return;
    handled.current = identifier;

    const data = response.notification.request.content.data as
      | Record<string, unknown>
      | undefined;
    const taskId = typeof data?.taskId === 'string' ? data.taskId : null;
    const householdId = typeof data?.householdId === 'string' ? data.householdId : null;

    // The task may belong to a flat the user is not currently viewing. Switch
    // first so members, timezone and history all come from the right flat.
    if (householdId && householdId !== activeId && households.some((h) => h.id === householdId)) {
      void select(householdId);
    }

    if (taskId) router.push(`/(app)/task/${taskId}`);
    Notifications.clearLastNotificationResponse();
  }, [response, activeId, households, select]);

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
