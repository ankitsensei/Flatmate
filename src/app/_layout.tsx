import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, ThemeProvider, Slot } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider } from '@/lib/auth/AuthProvider';
import { initMonitoring } from '@/lib/monitoring';

/**
 * Root layout: sets up every provider the app needs, once.
 *
 * Order matters —
 *   GestureHandler → SafeArea → QueryClient → Auth → (screens)
 * Auth must wrap everything that reads the session; the household provider
 * lives inside the auth-gated screens because it needs a user id.
 */

SplashScreen.preventAutoHideAsync().catch(() => undefined);
initMonitoring();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      retry: (failureCount, error) => {
        // Never retry a permission or validation error — it will not change.
        const message = error instanceof Error ? error.message : '';
        if (/permission|not_authorized|not found|expired/i.test(message)) return false;
        return failureCount < 2;
      },
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
    },
    mutations: { retry: false },
  },
});

const lightTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: '#10b981',
    background: '#faf9f7',
    card: '#ffffff',
    border: '#e7e3de',
    text: '#171717',
    muted: '#8a8378',
  },
};

const darkTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: '#34d399',
    background: '#131414',
    card: '#1c1e1e',
    border: '#2a2d2d',
    text: '#f5f5f5',
    muted: '#9aa09d',
  },
};

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const ready = useRef(false);

  useEffect(() => {
    if (!ready.current) {
      ready.current = true;
      SplashScreen.hideAsync().catch(() => undefined);
    }
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider value={colorScheme === 'dark' ? darkTheme : lightTheme}>
            <AuthProvider>
              <StatusBar style="auto" />
              <Slot />
            </AuthProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
