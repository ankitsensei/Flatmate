import type { ViewStyle } from 'react-native';

/**
 * Coral aura for the two focal elements in the system: the centre tab-bar FAB
 * and the one hero card on a screen (Home progress, task-detail "who did it
 * last").
 *
 * This is a plain React Native shadow style rather than a NativeWind
 * `shadow-*` utility. NativeWind's shadow variables are upgraded on the fly,
 * and that upgrade path remounts the component subtree outside the router's
 * context ("Couldn't find a LinkingContext context"). A style prop bypasses
 * that path and behaves the same on iOS and Android 9+.
 */
export const AURA: ViewStyle = {
  shadowColor: '#F7A5A5',
  shadowOpacity: 0.3,
  shadowRadius: 24,
  shadowOffset: { width: 0, height: 8 },
  elevation: 8,
};
