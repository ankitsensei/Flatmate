import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { qk } from '@/lib/queries/keys';
import { supabase } from '@/lib/supabase/client';
import { toUserMessage } from '@/lib/supabase/errors';
import type { NotificationPrefs } from '@/types/domain';

/**
 * Per-user, per-household notification preferences.
 *
 * The row is created by the database when a household is created or joined,
 * so a missing row simply means "defaults" — the query synthesises it rather
 * than failing, and the first toggle press upserts it for real.
 */

export const DEFAULT_PREFS = {
  daily_reminder: true,
  daily_reminder_time: '09:00',
  upcoming_reminders: true,
  overdue_reminders: true,
  completion_notifications: true,
  rotation_turn_notifications: true,
  invitation_notifications: true,
  quiet_hours_start: null,
  quiet_hours_end: null,
} satisfies Omit<NotificationPrefs, 'user_id' | 'household_id'>;

export function useNotificationPrefs(
  userId: string | null | undefined,
  householdId: string | null | undefined,
) {
  return useQuery({
    queryKey: qk.notifications(householdId ?? ''),
    enabled: !!userId && !!householdId,
    queryFn: async (): Promise<NotificationPrefs> => {
      const { data, error } = await supabase
        .from('notification_preferences')
        .select('*')
        .eq('user_id', userId!)
        .eq('household_id', householdId!)
        .maybeSingle();

      if (error) throw new Error(toUserMessage(error));
      if (!data) {
        return { user_id: userId!, household_id: householdId!, ...DEFAULT_PREFS };
      }
      return data as NotificationPrefs;
    },
  });
}

export type PrefPatch = Partial<Omit<NotificationPrefs, 'user_id' | 'household_id'>>;

export function useUpdateNotificationPrefs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      userId,
      householdId,
      patch,
    }: {
      userId: string;
      householdId: string;
      patch: PrefPatch;
    }) => {
      const { error } = await supabase
        .from('notification_preferences')
        .upsert({ user_id: userId, household_id: householdId, ...patch }, {
          onConflict: 'user_id,household_id',
        });
      if (error) throw new Error(toUserMessage(error));
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: qk.notifications(vars.householdId) });
    },
  });
}
