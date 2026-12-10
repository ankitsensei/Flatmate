import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import {
  AndroidImportance,
  cancelScheduledNotificationAsync,
  getExpoPushTokenAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  SchedulableTriggerInputTypes,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications';
import { Platform } from 'react-native';

import { captureException } from '@/lib/monitoring';
import { supabase } from '@/lib/supabase/client';

/**
 * Notification infrastructure.
 *
 * Two layers:
 *  1. **Local notifications** — scheduled on the phone for daily reminders and
 *     overdue nudges. Works without any server.
 *  2. **Push tokens** — the device token is stored in Supabase. The database
 *     trigger in `00012_completion_push.sql` reads it, together with
 *     `notification_preferences`, and posts "Ankit completed Lunch" to the
 *     other flatmates through Expo's push service.
 *
 * Nothing is scheduled that the user has not opted into: every schedule call
 * checks `notification_preferences` first.
 */

setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

type NotificationPermission = 'granted' | 'denied' | 'undetermined';

export type PushStatus =
  | 'registered'
  | 'denied'
  | 'undetermined'
  | 'unsupported'
  | 'error';

export type PushRegistration = {
  status: PushStatus;
  token?: string;
  /** Friendly text for the Profile row, never a raw server error. */
  message?: string;
};

const PUSH_TOKEN_KEY = 'flatmate.pushToken';
let channelReady = false;

/** Android needs the channel to exist before a remote message can use it. */
export async function configurePushChannel(): Promise<void> {
  if (Platform.OS !== 'android' || channelReady) return;
  try {
    await setNotificationChannelAsync('default', {
      name: 'FlatMate',
      importance: AndroidImportance.DEFAULT,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#F7A5A5',
    });
    channelReady = true;
  } catch (error) {
    captureException(error, { where: 'configurePushChannel' });
  }
}

export async function getPushPermission(): Promise<NotificationPermission> {
  try {
    const { status } = await getPermissionsAsync();
    if (status === 'granted') return 'granted';
    if (status === 'denied') return 'denied';
    return 'undetermined';
  } catch {
    return 'undetermined';
  }
}

async function requestPermission(): Promise<NotificationPermission> {
  try {
    const { status } = await requestPermissionsAsync();
    return status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'undetermined';
  } catch {
    return 'denied';
  }
}

function easProjectId(): string | undefined {
  return Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;
}

function friendlyPushError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error ?? '');
  if (/firebase|fcm|google.?services|Default FirebaseApp|FIS_AUTH/i.test(text)) {
    return 'Push is not configured in this Android build yet.';
  }
  if (/network|timeout|fetch/i.test(text)) {
    return 'Could not reach the push service. Check your connection.';
  }
  return 'Could not register this phone for push.';
}

/**
 * Registers this device for push and stores the token against the user.
 *
 * Safe to call on every launch: the token is unique so it upserts. Pass
 * `prompt: false` to refresh the token without asking for permission again
 * (used when the app returns to the foreground).
 */
export async function registerForPush(
  userId: string | null,
  options: { prompt?: boolean } = {},
): Promise<PushRegistration> {
  if (!userId) {
    return { status: 'error', message: 'Sign in again to receive alerts.' };
  }
  if (!Device.isDevice) return { status: 'unsupported' };

  await configurePushChannel();

  const permission = await getPushPermission();
  if (permission !== 'granted') {
    if (options.prompt === false) {
      return { status: permission === 'denied' ? 'denied' : 'undetermined' };
    }
    const asked = await requestPermission();
    if (asked !== 'granted') {
      return { status: asked === 'denied' ? 'denied' : 'undetermined' };
    }
  }

  const projectId = easProjectId();
  if (!projectId) {
    return { status: 'error', message: 'Push is missing its Expo project ID.' };
  }

  try {
    const { data: token } = await getExpoPushTokenAsync({ projectId });
    if (!token) {
      return { status: 'error', message: 'The push service did not return a token.' };
    }

    const { error } = await supabase.from('device_push_tokens').upsert(
      {
        user_id: userId,
        token,
        platform: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web',
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: 'token' },
    );
    if (error) throw error;

    // Only drop the old address after the new one is safely stored, so a
    // failed write never leaves this phone with no active token at all.
    const previousToken = await AsyncStorage.getItem(PUSH_TOKEN_KEY);
    if (previousToken && previousToken !== token) {
      await supabase
        .from('device_push_tokens')
        .delete()
        .eq('user_id', userId)
        .eq('token', previousToken);
    }

    await AsyncStorage.setItem(PUSH_TOKEN_KEY, token);
    return { status: 'registered', token };
  } catch (error) {
    captureException(error, { where: 'registerForPush' });
    return { status: 'error', message: friendlyPushError(error) };
  }
}

/**
 * Removes this device's token when the user signs out.
 *
 * Without it, a signed-out phone would keep receiving the previous member's
 * completion alerts.
 */
export async function unregisterForPush(userId: string | null): Promise<void> {
  if (!userId) return;
  try {
    const token = await AsyncStorage.getItem(PUSH_TOKEN_KEY);
    if (token) {
      await supabase
        .from('device_push_tokens')
        .delete()
        .eq('user_id', userId)
        .eq('token', token);
    }
    await AsyncStorage.removeItem(PUSH_TOKEN_KEY);
  } catch (error) {
    captureException(error, { where: 'unregisterForPush' });
  }
}

const DAILY_REMINDER_ID = 'flatmate.daily-reminder';

/**
 * Re-schedules (or cancels) the daily reminder according to the user's
 * stored preferences. Idempotent: it replaces the existing schedule.
 */
export async function syncDailyReminder(options: {
  enabled: boolean;
  time: string; // "HH:MM" 24h, household local time
  householdName?: string;
}): Promise<void> {
  try {
    await cancelScheduledNotificationAsync(DAILY_REMINDER_ID).catch(() => undefined);

    if (!options.enabled) return;

    const permission = await getPushPermission();
    if (permission !== 'granted') return;

    const [hour, minute] = options.time.split(':').map((v) => Number(v));
    if (Number.isNaN(hour) || Number.isNaN(minute)) return;

    await scheduleNotificationAsync({
      identifier: DAILY_REMINDER_ID,
      content: {
        title: 'Your chores for today',
        body: options.householdName
          ? `${options.householdName} is waiting — check what's due.`
          : "See what's due in your flat today.",
        sound: false,
      },
      trigger: {
        type: SchedulableTriggerInputTypes.DAILY,
        hour,
        minute,
      },
    });
  } catch (error) {
    captureException(error, { where: 'syncDailyReminder' });
  }
}
