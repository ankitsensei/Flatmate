// NativeWind: the Tailwind CSS that backs every `className` on web. Metro's
// `withNativeWind` (metro.config.js) compiles this file; without this import
// the web build ships unstyled.
import '../global.css';

// Import each weight from its own subpath. Importing from the package root
// pulls every weight (and italic) into the bundle, even though the app only
// uses these four.
import { JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono/500Medium';
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk/700Bold';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { DarkTheme, ThemeProvider, Slot } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { colorScheme } from 'nativewind';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider } from '@/lib/auth/AuthProvider';
import { palette } from '@/config/theme';

/**
 * Root layout: sets up every provider the app needs, once.
 *
 * The Midnight Categorical Dashboard is a dark system by definition, so the
 * color scheme is pinned before the first render. That keeps NativeWind's
 * `dark:` classes, the navigation theme, the status bar and the inline
 * palette values in agreement on every device.
 *
 * Order matters —
 *   GestureHandler → SafeArea → QueryClient → Auth → (screens)
 * Auth must wrap everything that reads the session; the household provider
 * lives inside the auth-gated screens because it needs a user id.
 */

SplashScreen.preventAutoHideAsync().catch(() => undefined);

// Pin the scheme before the first frame to avoid a light flash.
colorScheme.set('dark');

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Day data and activity change often; reference data (households,
      // members, tasks) opts into a longer window in its own hook.
      staleTime: 60_000,
      gcTime: 30 * 60_000,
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

/** Navigation chrome uses the same near-black palette as the screens. */
const navTheme = {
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
};

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    SpaceGrotesk_700Bold,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_700Bold,
    JetBrainsMono_500Medium,
  });
  const ready = fontsLoaded || !!fontError;

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  // Keep the native splash up until the type is ready — a flash of the
  // system font would undercut the whole design.
  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: palette.dark.background }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider value={navTheme}>
            <AuthProvider>
              <StatusBar style="light" />
              <Slot />
            </AuthProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
