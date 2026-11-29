import { Redirect, Stack } from 'expo-router';
import { useColorScheme } from 'react-native';

import { useAuth } from '@/lib/auth/AuthProvider';

/**
 * Auth area. Once a session exists the user is moved out of here immediately,
 * so a signed-in person can never land back on the sign-in form.
 */
export default function AuthLayout() {
  const { session, isLoading } = useAuth();
  const scheme = useColorScheme();

  if (!isLoading && session) return <Redirect href="/(app)/(tabs)" />;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: 'fade',
        contentStyle: {
          backgroundColor: scheme === 'dark' ? '#131414' : '#faf9f7',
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
