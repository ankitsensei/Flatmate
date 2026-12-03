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

async function getPermission(): Promise<NotificationPermission> {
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

/**
 * Registers this device for push and stores the token against the user.
 * Safe to call on every launch — the token is unique so it upserts.
 */
export async function registerForPush(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  if (!Device.isDevice) return null; // Simulators cannot receive push.

  try {
    const permission = await getPermission();
    if (permission !== 'granted') {
      const asked = await requestPermission();
      if (asked !== 'granted') return null;
    }

    if (Platform.OS === 'android') {
      await setNotificationChannelAsync('default', {
        name: 'FlatMate',
        importance: AndroidImportance.DEFAULT,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#F7A5A5',
      });
    }

    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;
    const { data: token } = await getExpoPushTokenAsync(projectId ? { projectId } : undefined);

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
    return token;
  } catch (error) {
    captureException(error, { where: 'registerForPush' });
    return null;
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

    const permission = await getPermission();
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
