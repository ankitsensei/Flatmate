import { useColorScheme } from 'nativewind';

/**
 * One source of truth for the colours that cannot be expressed as a Tailwind
 * class — navigation chrome (tab bar, screen headers), status bar and any
 * inline `style` values.
 *
 * The hex values mirror `tailwind.config.js`:
 *   light → `surface` (warm white)     dark → `dsurface` (deep charcoal)
 * Keep both files in step: a screen styled with `bg-surface` and a header
 * styled with `palette.light.background` must look identical.
 *
 * The scheme itself always comes from NativeWind, which is what decides
 * whether `dark:` classes are applied — so the two can never disagree.
 */

const light = {
  background: '#faf9f7',
  raised: '#ffffff',
  sunken: '#f1efec',
  border: '#e7e3de',
  text: '#171717',
  muted: '#8a8378',
  primary: '#10b981',
  primaryStrong: '#059669',
  onPrimary: '#ffffff',
  statusBarStyle: 'dark' as const,
};

const dark = {
  background: '#131414',
  raised: '#1c1e1e',
  sunken: '#0d0e0e',
  border: '#2a2d2d',
  text: '#f5f5f5',
  muted: '#9aa09d',
  primary: '#34d399',
  primaryStrong: '#10b981',
  onPrimary: '#052e22',
  statusBarStyle: 'light' as const,
};

export const palette = { light, dark };
export type Palette = typeof light | typeof dark;

/** True when the app is in dark mode. */
export function useIsDark(): boolean {
  const { colorScheme } = useColorScheme();
  return colorScheme === 'dark';
}

/** The palette for the current scheme. */
export function usePalette(): Palette {
  return useIsDark() ? dark : light;
}
