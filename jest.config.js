/**
 * Jest configuration.
 *
 * Two things go beyond the stock `jest-expo` preset:
 *
 * 1. `transformIgnorePatterns` — Node_modules is left alone by default, but
 *    any dependency that ships ES modules must be compiled by Babel first.
 *    Getting this wrong is the classic "Must use import to load ES Module"
 *    failure, so the packages we *do* transform are listed explicitly.
 * 2. `transform` — the preset's pattern is `\.[jt]sx?$`, which misses `.mjs`.
 *    Several dependencies (lucide-react-native, expo internals) resolve to
 *    `.mjs` files, so those are added here.
 */
const TRANSFORMED_PACKAGES = [
  // React Native core + ecosystem
  'react-native',
  'jest-react-native',
  '@react-native',
  '@react-native-community',
  '@react-native-async-storage',
  // Expo (covers expo, expo-router, expo-modules-core, expo-notifications, …)
  'expo',
  '@expo',
  '@expomodules',
  'react-native-svg',
  'react-native-safe-area-context',
  'react-native-screens',
  'react-native-gesture-handler',
  'react-native-reanimated',
  'react-native-url-polyfill',
  'nativewind',
  'react-native-css-interop',
  'lucide-react-native',
  // Navigation / UI
  'react-navigation',
  '@react-navigation',
  'standard-navigation',
  'native-base',
  // Data + forms
  '@supabase',
  '@tanstack',
  'react-hook-form',
  '@hookform',
  'zod',
  'uuid',
  // Monitoring
  '@sentry',
];

// Each entry becomes `pkg[^/]*`, so `expo` also covers `expo-router`,
// `expo-modules-core`, etc. The alternation sits inside a negative lookahead
// anchored at `node_modules/`, so only listed packages are compiled.
const transformPattern = `node_modules/(?!(${TRANSFORMED_PACKAGES.map((p) => `${p}[^/]*`).join('|')})/)`;

const preset = require('jest-expo/jest-preset');

module.exports = {
  ...preset,
  moduleNameMapper: {
    ...preset.moduleNameMapper,
    '^@/assets/(.*)$': '<rootDir>/assets/$1',
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  transform: {
    ...preset.transform,
    '\\.m[jt]sx?$': preset.transform['\\.[jt]sx?$'],
  },
  transformIgnorePatterns: [transformPattern],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  testPathIgnorePatterns: ['/node_modules/', '/e2e/', '/android/', '/ios/', '/.expo/'],
  collectCoverageFrom: [
    'src/lib/**/*.{ts,tsx}',
    'src/config/**/*.ts',
    '!src/**/*.d.ts',
    '!src/lib/database.types.ts',
  ],
};
