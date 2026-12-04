import { Stack, router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { AppText } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Screen } from '@/components/ui/Screen';
import { TaskForm } from '@/components/task/TaskForm';
import { Lock } from '@/components/ui/icons';
import { useActiveHousehold } from '@/lib/household/active-household';
import { useMembers } from '@/lib/queries/household';
import { useSaveTask } from '@/lib/queries/tasks';
import { buildScheduleConfig } from '@/lib/scheduling/config';
import type { TaskFormValues } from '@/lib/validation/task';

/**
 * Create a task.
 *
 * The whole form lives in `TaskForm` so creating and editing are guaranteed
 * to behave identically; this screen only supplies the household context and
 * the save call.
 */
export default function NewTaskScreen() {
  const { active, activeId, households, isLoading } = useActiveHousehold();
  const isAdmin = households.find((h) => h.id === activeId)?.role === 'admin';
  const membersQuery = useMembers(activeId);
  const saveTask = useSaveTask();
  const [error, setError] = useState<string | null>(null);

  const members = membersQuery.data ?? [];

  const submit = async (values: TaskFormValues) => {
    if (!activeId) return;
    setError(null);
    try {
      await saveTask.mutateAsync({
        householdId: activeId,
        title: values.title,
        description: values.description?.trim() ? values.description : null,
        category: values.category,
        scheduleType: values.schedule_type,
        startDate: values.start_date,
        endDate: values.end_date ? values.end_date : null,
        config: buildScheduleConfig(values),
        reminderEnabled: values.reminder_enabled,
        reminderTime: values.reminder_time,
      });
      router.back();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the task.');
    }
  };

  return (
    <Screen eyebrow="New chore" title="New task" showBack subtitle={`In ${active?.name ?? 'your flat'}`}>
      <Stack.Screen options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />

      {isLoading ? (
        <AppText variant="body" className="text-on-surface-variant">
          Checking permissions…
        </AppText>
      ) : !isAdmin ? (
        <EmptyState
          icon={Lock}
          title="Admins only"
          message="Only a flat admin can create tasks. Ask an admin to add this chore, or to make you an admin in Flat settings."
          actionLabel="Go back"
          onAction={() => router.back()}
        />
      ) : (
        <>
          {membersQuery.isLoading ? (
            <AppText variant="body" className="text-on-surface-variant">
              Loading members…
            </AppText>
          ) : members.length === 0 ? (
            <AppText variant="body" className="text-on-surface-variant">
              Your flat has no members yet.
            </AppText>
          ) : null}

          {error ? (
            <View className="rounded-md border border-error/25 bg-error/10 px-3.5 py-3">
              <AppText variant="caption" className="text-error" accessibilityRole="alert">
                {error}
              </AppText>
            </View>
          ) : null}

          <TaskForm
            members={members}
            householdTimezone={active?.timezone ?? 'Asia/Kolkata'}
            submitLabel="Create task"
            submitting={saveTask.isPending}
            onSubmit={submit}
          />
        </>
      )}
    </Screen>
  );
}
