// NativeWind: the Tailwind CSS that backs every `className` on web. Metro's
// `withNativeWind` (metro.config.js) compiles this file; without this import
// the web build ships unstyled.
import '../global.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, ThemeProvider, Slot } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider } from '@/lib/auth/AuthProvider';
import { initMonitoring } from '@/lib/monitoring';
import { palette, useIsDark } from '@/config/theme';

/**
 * Root layout: sets up every provider the app needs, once.
 *
 * The theme comes from `useIsDark()` (NativeWind's color scheme) and the
 * shared `palette`, so navigation chrome, status bar and `dark:` Tailwind
 * classes always agree.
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

/**
 * Navigation themes are derived from `palette`, so navigation chrome,
 * status bar and screen styles always use the same hex values.
 */
const navThemes = {
  light: {
    ...DefaultTheme,
    colors: {
      ...DefaultTheme.colors,
      primary: palette.light.primary,
      background: palette.light.background,
      card: palette.light.raised,
      border: palette.light.border,
      text: palette.light.text,
      muted: palette.light.muted,
    },
  },
  dark: {
    ...DarkTheme,
    colors: {
      ...DarkTheme.colors,
      primary: palette.dark.primary,
      background: palette.dark.background,
      card: palette.dark.raised,
      border: palette.dark.border,
      text: palette.dark.text,
      muted: palette.dark.muted,
    },
  },
};

export default function RootLayout() {
  const isDark = useIsDark();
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
          <ThemeProvider value={isDark ? navThemes.dark : navThemes.light}>
            <AuthProvider>
              <StatusBar style={isDark ? 'light' : 'dark'} />
              <Slot />
            </AuthProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
