import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';

import { registerForPush, unregisterForPush } from '@/lib/notifications';

/**
 * Push token lifecycle.
 *
 * The native modules are mocked globally in `jest.setup.js`; these tests drive
 * the decision logic that decides whether a device token is stored, rotated or
 * removed. Real delivery still needs a physical device and FCM credentials.
 */

jest.mock('@/lib/monitoring', () => ({ captureException: jest.fn() }));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    expoConfig: { extra: { eas: { projectId: 'test-project' } } },
  },
}));

const mockDeleteBuilder: { eq: jest.Mock } = {
  eq: jest.fn(() => mockDeleteBuilder),
};
const mockDeleteRow = jest.fn(() => mockDeleteBuilder);
const mockUpsert = jest.fn(async () => ({ error: null as Error | null }));

jest.mock('@/lib/supabase/client', () => ({
  supabase: {
    from: jest.fn(() => ({ upsert: mockUpsert, delete: mockDeleteRow })),
  },
}));

const getPermissions = jest.mocked(Notifications.getPermissionsAsync);
const requestPermissions = jest.mocked(Notifications.requestPermissionsAsync);
const getToken = jest.mocked(Notifications.getExpoPushTokenAsync);

describe('registerForPush', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    (Device as { isDevice: boolean }).isDevice = true;
    getPermissions.mockResolvedValue({ status: 'granted' } as never);
    requestPermissions.mockResolvedValue({ status: 'granted' } as never);
    getToken.mockResolvedValue({ data: 'ExpoPushToken[new]' } as never);
    mockUpsert.mockResolvedValue({ error: null });
  });

  it('does nothing on a simulator', async () => {
    (Device as { isDevice: boolean }).isDevice = false;

    const result = await registerForPush('user-1');

    expect(result).toEqual({ status: 'unsupported' });
    expect(getToken).not.toHaveBeenCalled();
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('stores the token against the signed-in user', async () => {
    const result = await registerForPush('user-1');

    expect(result).toEqual({ status: 'registered', token: 'ExpoPushToken[new]' });
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: 'user-1',
        token: 'ExpoPushToken[new]',
      }),
      { onConflict: 'token' },
    );
    await expect(AsyncStorage.getItem('flatmate.pushToken')).resolves.toBe(
      'ExpoPushToken[new]',
    );
  });

  it('does not prompt again during a silent foreground refresh', async () => {
    getPermissions.mockResolvedValue({ status: 'undetermined' } as never);

    const result = await registerForPush('user-1', { prompt: false });

    expect(result).toEqual({ status: 'undetermined' });
    expect(requestPermissions).not.toHaveBeenCalled();
    expect(getToken).not.toHaveBeenCalled();
  });

  it('deletes the previous address after a token rotates', async () => {
    await AsyncStorage.setItem('flatmate.pushToken', 'ExpoPushToken[old]');

    await registerForPush('user-1');

    expect(mockDeleteRow).toHaveBeenCalledTimes(1);
    expect(mockDeleteBuilder.eq).toHaveBeenCalledWith('user_id', 'user-1');
    expect(mockDeleteBuilder.eq).toHaveBeenCalledWith('token', 'ExpoPushToken[old]');
    await expect(AsyncStorage.getItem('flatmate.pushToken')).resolves.toBe(
      'ExpoPushToken[new]',
    );
  });

  it('keeps the old address when the new token cannot be saved', async () => {
    await AsyncStorage.setItem('flatmate.pushToken', 'ExpoPushToken[old]');
    mockUpsert.mockResolvedValue({ error: new Error('network down') });

    const result = await registerForPush('user-1');

    expect(result.status).toBe('error');
    expect(mockDeleteRow).not.toHaveBeenCalled();
    await expect(AsyncStorage.getItem('flatmate.pushToken')).resolves.toBe(
      'ExpoPushToken[old]',
    );
  });

  it('explains a missing Firebase config instead of leaking native text', async () => {
    getToken.mockRejectedValue(
      new Error('Default FirebaseApp is not initialized in this process'),
    );

    const result = await registerForPush('user-1');

    expect(result).toEqual({
      status: 'error',
      message: 'Push is not configured in this Android build yet.',
    });
  });
});

describe('unregisterForPush', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
  });

  it('removes only this device token on sign-out', async () => {
    await AsyncStorage.setItem('flatmate.pushToken', 'ExpoPushToken[mine]');

    await unregisterForPush('user-1');

    expect(mockDeleteRow).toHaveBeenCalledTimes(1);
    expect(mockDeleteBuilder.eq).toHaveBeenCalledWith('user_id', 'user-1');
    expect(mockDeleteBuilder.eq).toHaveBeenCalledWith('token', 'ExpoPushToken[mine]');
    await expect(AsyncStorage.getItem('flatmate.pushToken')).resolves.toBeNull();
  });

  it('is a no-op when this phone never registered', async () => {
    await unregisterForPush('user-1');

    expect(mockDeleteRow).not.toHaveBeenCalled();
  });
});
