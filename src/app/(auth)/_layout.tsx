import { Redirect, Stack } from 'expo-router';

import { useAuth } from '@/lib/auth/AuthProvider';
import { palette, useIsDark } from '@/config/theme';

/**
 * Auth area. Once a session exists the user is moved out of here immediately,
 * so a signed-in person can never land back on the sign-in form.
 */
export default function AuthLayout() {
  const { session, isLoading } = useAuth();
  const isDark = useIsDark();

  if (!isLoading && session) return <Redirect href="/(app)/(tabs)" />;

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
