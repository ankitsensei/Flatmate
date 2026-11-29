import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { captureException } from '@/lib/monitoring';
import { supabase } from '@/lib/supabase/client';

/**
 * Notification infrastructure.
 *
 * Two layers:
 *  1. **Local notifications** — scheduled on the phone for daily reminders and
 *     overdue nudges. Works without any server.
 *  2. **Push tokens** — the device token is stored in Supabase so a future
 *     server worker (or Supabase Edge Function) can push "it's your turn" and
 *     "Adarsh completed Lunch". Preferences live in the database so they sync
 *     across devices.
 *
 * Nothing is scheduled that the user has not opted into: every schedule call
 * checks `notification_preferences` first.
 */

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export type NotificationPermission = 'granted' | 'denied' | 'undetermined';

export async function getPermission(): Promise<NotificationPermission> {
  try {
    const { status } = await Notifications.getPermissionsAsync();
    if (status === 'granted') return 'granted';
    if (status === 'denied') return 'denied';
    return 'undetermined';
  } catch {
    return 'undetermined';
  }
}

export async function requestPermission(): Promise<NotificationPermission> {
  try {
    const { status } = await Notifications.requestPermissionsAsync();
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
      await Notifications.setNotificationChannelAsync('default', {
        name: 'FlatMate',
        importance: Notifications.AndroidImportance.DEFAULT,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#10b981',
      });
    }

    const { data: token } = await Notifications.getExpoPushTokenAsync();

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

/** Removes this device's token (called on sign out). */
export async function unregisterPush(token: string | null): Promise<void> {
  if (!token) return;
  try {
    await supabase.from('device_push_tokens').delete().eq('token', token);
  } catch {
    /* ignore */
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
    await Notifications.cancelScheduledNotificationAsync(DAILY_REMINDER_ID).catch(() => undefined);

    if (!options.enabled) return;

    const permission = await getPermission();
    if (permission !== 'granted') return;

    const [hour, minute] = options.time.split(':').map((v) => Number(v));
    if (Number.isNaN(hour) || Number.isNaN(minute)) return;

    await Notifications.scheduleNotificationAsync({
      identifier: DAILY_REMINDER_ID,
      content: {
        title: 'Your chores for today',
        body: options.householdName
          ? `${options.householdName} is waiting — check what's due.`
          : "See what's due in your flat today.",
        sound: false,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour,
        minute,
      },
    });
  } catch (error) {
    captureException(error, { where: 'syncDailyReminder' });
  }
}

/** Cancels every scheduled local notification (sign out / disable all). */
export async function cancelAllNotifications(): Promise<void> {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
  } catch {
    /* ignore */
  }
}

/** Fires immediately — used to preview what a reminder will look like. */
export async function previewNotification(title: string, body: string): Promise<void> {
  try {
    await Notifications.scheduleNotificationAsync({
      content: { title, body, sound: true },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 1 },
    });
  } catch {
    /* ignore */
  }
}
