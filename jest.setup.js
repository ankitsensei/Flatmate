/* eslint-env jest */

// `react-native-svg` is replaced by the manual mock in `__mocks__/` — it
// draws through native views that do not exist under Node.
jest.mock('react-native-svg');

// Expo modules that touch native storage are stubbed so unit tests can run in
// plain Node.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
