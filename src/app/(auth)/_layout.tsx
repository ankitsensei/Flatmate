import { Redirect, Stack } from 'expo-router';

import { useAuth } from '@/lib/auth/AuthProvider';
import { palette, useIsDark } from '@/config/theme';

/**
 * Auth area. Once a session exists the user is moved out of here immediately,
 * so a signed-in person can never land back on the sign-in form.
 */
export default function AuthLayout() {
  const { session, isLoading, isPasswordRecovery } = useAuth();
  const isDark = useIsDark();

  // A recovery link attaches a real session before the user has chosen a new
  // password. Keep the auth stack mounted for that one case; every other
  // session goes straight to the app.
  if (!isLoading && session && !isPasswordRecovery) return <Redirect href="/(app)/(tabs)" />;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: 'fade',
        contentStyle: {
          backgroundColor: isDark ? palette.dark.background : palette.light.background,
        },
      }}
    >
      <Stack.Screen name="sign-in" />
      <Stack.Screen name="sign-up" />
      <Stack.Screen name="forgot-password" />
      <Stack.Screen name="reset-password" />
    </Stack>
  );
}
