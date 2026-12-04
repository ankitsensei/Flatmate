import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { AppText, Muted } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { Screen } from '@/components/ui/Screen';
import { Confirm } from '@/components/ui/Sheet';
import { TaskForm } from '@/components/task/TaskForm';
import { useActiveHousehold } from '@/lib/household/active-household';
import { useMembers } from '@/lib/queries/household';
import { useDeleteTask, useSaveTask, useTask, type TaskWithSchedule } from '@/lib/queries/tasks';
import { buildScheduleConfig, parseScheduleConfig } from '@/lib/scheduling/config';
import type { TaskFormValues } from '@/lib/validation/task';
import { ClipboardList } from '@/components/ui/icons';

/**
 * Edit an existing task.
 *
 * Editing never touches history: `save_task` only rewrites the *future*
 * schedule window (see `materialize_assignments`), so past assignments and
 * completions keep their original shape. That is asserted by the SQL test
 * "editing a schedule rewrites the future but never the past".
 */
export default function EditTaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const taskId = Array.isArray(id) ? id[0] : id;

  const { active, activeId, households } = useActiveHousehold();
  const isAdmin = households.find((h) => h.id === activeId)?.role === 'admin';
  const membersQuery = useMembers(activeId);
  const taskQuery = useTask(taskId);
  const saveTask = useSaveTask();
  const deleteTask = useDeleteTask();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const task = taskQuery.data as TaskWithSchedule | undefined;
  const members = membersQuery.data ?? [];

  const initialValues = useMemo(() => {
    if (!task) return undefined;
    const parsed = parseScheduleConfig(task.schedule_type, task.schedule?.config);
    return {
      title: task.title,
      description: task.description ?? '',
      category: task.category,
      schedule_type: task.schedule_type,
      start_date: task.start_date,
      end_date: task.end_date ?? '',
      memberIds: parsed.memberIds,
      weeklyDays: parsed.weeklyDays,
      reminder_enabled: task.schedule?.reminder_enabled ?? false,
      // The DB column is `time`, so PostgREST sends "09:00:00" — the form
      // validates HH:MM only.
      reminder_time: (task.schedule?.reminder_time ?? '09:00').slice(0, 5),
    } satisfies Partial<TaskFormValues>;
  }, [task]);

  // Wait for members too — otherwise a rotation would prefill with nobody.
  const ready = !taskQuery.isLoading && !membersQuery.isLoading && !!task && !!initialValues;

  // Derived, not stored: a query failure is read straight from the query
  // instead of being copied into state by an effect.
  const queryError = taskQuery.error
    ? taskQuery.error instanceof Error
      ? taskQuery.error.message
      : 'Task not found.'
    : null;
  const deleteError = deleteTask.error
    ? deleteTask.error instanceof Error
      ? deleteTask.error.message
      : 'Could not delete the task.'
    : null;
  const error = submitError ?? queryError ?? deleteError;

  const submit = async (values: TaskFormValues) => {
    if (!task || !activeId) return;
    setSubmitError(null);
    try {
      await saveTask.mutateAsync({
        taskId: task.id,
        householdId: activeId,
        title: values.title,
        description: values.description?.trim() ? values.description : null,
        category: values.category,
        icon: task.icon,
        color: task.color,
        scheduleType: values.schedule_type,
        startDate: values.start_date,
        endDate: values.end_date ? values.end_date : null,
        config: buildScheduleConfig(values),
        reminderEnabled: values.reminder_enabled,
        reminderTime: values.reminder_time,
      });
      router.back();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not save the task.');
    }
  };

  const remove = async () => {
    if (!task || !activeId) return;
    try {
      await deleteTask.mutateAsync({ taskId: task.id, householdId: activeId });
      setConfirmDelete(false);
      router.replace('/(app)/(tabs)/tasks');
    } catch {
      // The banner above shows the database's message; keep the user here.
      setConfirmDelete(false);
    }
  };

  if (taskQuery.isLoading || membersQuery.isLoading) {
    return (
      <Screen eyebrow="Chore" title="Edit task" showBack>
        <ListSkeleton count={3} />
      </Screen>
    );
  }

  if (!task || !initialValues) {
    return (
      <Screen eyebrow="Chore" title="Edit task" showBack>
        <EmptyState
          icon={ClipboardList}
          title="Task not found"
          message="It may have been deleted, or you may no longer have access to it."
          actionLabel="Go back"
          onAction={() => router.back()}
        />
      </Screen>
    );
  }

  return (
    <Screen eyebrow="Chore" title="Edit task" showBack subtitle={task.title}>
      <Stack.Screen options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />

      <Muted className="text-2xs">
        Changes apply from today onwards — past completions are never rewritten.
      </Muted>

      {error ? (
        <View className="rounded-md border border-error/25 bg-error/10 px-3.5 py-3">
          <AppText variant="caption" className="text-error" accessibilityRole="alert">
            {error}
          </AppText>
        </View>
      ) : null}

      {ready ? (
        <TaskForm
          members={members}
          householdTimezone={active?.timezone ?? 'Asia/Kolkata'}
          initialValues={initialValues}
          submitLabel="Save changes"
          submitting={saveTask.isPending}
          onSubmit={submit}
          onDelete={isAdmin ? () => setConfirmDelete(true) : undefined}
        />
      ) : (
        <AppText variant="body" className="text-on-surface-variant">
          Preparing the form…
        </AppText>
      )}

      {confirmDelete && task ? (
        <Confirm
          visible
          title="Delete this task permanently?"
          message={`"${task.title}" and all of its completions, assignments and rotation history are removed for everyone. This cannot be undone. To keep the history instead, archive it.`}
          confirmLabel="Delete forever"
          destructive
          loading={deleteTask.isPending}
          onConfirm={() => void remove()}
          onCancel={() => setConfirmDelete(false)}
        />
      ) : null}
    </Screen>
  );
}
