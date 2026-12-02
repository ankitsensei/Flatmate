import { useColorScheme } from 'nativewind';

/**
 * Navigation-chrome colours (tab bar, headers, status bar, inline styles).
 *
 * The app is intentionally dark-only: the Midnight Categorical Dashboard is
 * designed on a near-black canvas, and a light variant would not be the same
 * product. The root layout pins NativeWind's color scheme to `dark`, so the
 * `dark:` Tailwind classes and this palette always agree.
 *
 * Hex values mirror `tailwind.config.js`. Keep both files in step.
 */

const dark = {
  background: '#0F0F11',
  raised: '#1A1A1C',
  sunken: '#27272A',
  border: '#3F3F46',
  text: '#FAFAFA',
  muted: '#A1A1AA',
  primary: '#F7A5A5',
  primaryStrong: '#F7A5A5',
  onPrimary: '#1A1A1C',
  secondary: '#8E99F3',
  accent: '#FCE570',
  success: '#4ADE80',
  error: '#EF4444',
  violet: '#C084FC',
  coral: '#FF8577',
  statusBarStyle: 'light' as const,
};

/** Both keys point at the same dark palette so existing call sites keep working. */
export const palette = { light: dark, dark };

/** Categorical hues, reused anywhere a category appears. */
export const categorical = {
  coral: '#F7A5A5',
  periwinkle: '#8E99F3',
  butter: '#FCE570',
  mint: '#4ADE80',
  violet: '#C084FC',
  coralRed: '#FF8577',
} as const;

/** True when the app is in dark mode — always, by design. */
export function useIsDark(): boolean {
  // Keep the NativeWind hook so the value still reacts if the pin changes.
  useColorScheme();
  return true;
}
