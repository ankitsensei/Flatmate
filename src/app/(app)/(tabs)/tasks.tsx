import { router } from 'expo-router';
import { Archive, ClipboardList, Clock, Plus, Search, TriangleAlert } from '@/components/ui/icons';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { TaskCard } from '@/components/task/TaskCard';
import { Button } from '@/components/ui/Button';
import { CATEGORY_TINTS } from '@/components/ui/CategoryIcon';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Screen, SectionTitle } from '@/components/ui/Screen';
import { Segmented } from '@/components/ui/Segmented';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useActiveHousehold } from '@/lib/household/active-household';
import { useMembers } from '@/lib/queries/household';
import {
  useAssignments,
  useCompletionsForDate,
  useMaterializeAssignments,
  useRotations,
  useTasks,
  useUndoCompletion,
  type AssignmentWithTask,
  type CompletionWithRelations,
  type TaskWithSchedule,
} from '@/lib/queries/tasks';
import { todayIn } from '@/lib/scheduling';
import { CATEGORIES, type RotationState, type ScheduleType } from '@/types/domain';

/**
 * The task directory.
 *
 * The dashboard answers "what is due today"; this screen answers "what does
 * our flat actually do?" — every chore, filterable by schedule type, state
 * and title, grouped by category so it scans like a list of responsibilities
 * rather than an infinite feed.
 */

type ScheduleFilter = 'all' | ScheduleType;
type StateFilter = 'active' | 'archived';

const SCHEDULE_OPTIONS: { value: ScheduleFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'fixed_weekly', label: 'Fixed' },
  { value: 'daily_shared', label: 'Shared' },
  { value: 'rotation', label: 'Rotation' },
  { value: 'on_demand', label: 'On demand' },
];

const STATE_OPTIONS: { value: StateFilter; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'archived', label: 'Archived' },
];

export default function TasksScreen() {
  const { user } = useAuth();
  const { active, activeId, households } = useActiveHousehold();
  const isAdmin = households.find((h) => h.id === activeId)?.role === 'admin';

  const [scheduleFilter, setScheduleFilter] = useState<ScheduleFilter>('all');
  const [stateFilter, setStateFilter] = useState<StateFilter>('active');
  const [search, setSearch] = useState('');

  const today = todayIn(active?.timezone ?? 'UTC');
  const householdId = activeId ?? undefined;

  const tasksQuery = useTasks(householdId, stateFilter === 'archived');
  const membersQuery = useMembers(householdId);
  const assignmentsQuery = useAssignments(householdId, today, today);
  // Dated rows only exist once they have been materialised (see the hook) —
  // without them every row below would render with no responsible members.
  useMaterializeAssignments(householdId, today);
  const completionsQuery = useCompletionsForDate(householdId, today);
  const rotationsQuery = useRotations(householdId);
  const undoMutation = useUndoCompletion();

  const members = useMemo(() => membersQuery.data ?? [], [membersQuery.data]);
  const tasks = useMemo(() => tasksQuery.data ?? [], [tasksQuery.data]);

  // Today's single occurrence per task, so each row knows its assignees,
  // its due date and whether it is already done.
  const assignmentsByTask = useMemo(() => {
    const map = new Map<string, AssignmentWithTask>();
    for (const assignment of assignmentsQuery.data ?? []) {
      if (!map.has(assignment.task_id)) map.set(assignment.task_id, assignment);
    }
    return map;
  }, [assignmentsQuery.data]);

  const completionsByTask = useMemo(() => {
    const map = new Map<string, CompletionWithRelations>();
    for (const completion of completionsQuery.data ?? []) {
      if (completion.status === 'completed') map.set(completion.task_id, completion);
    }
    return map;
  }, [completionsQuery.data]);

  const rotationsByTask = useMemo(() => {
    const map = new Map<string, RotationState>();
    for (const rotation of rotationsQuery.data ?? []) {
      if (!map.has(rotation.task_id)) map.set(rotation.task_id, rotation);
    }
    return map;
  }, [rotationsQuery.data]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return tasks.filter((task) => {
      const stateOk = stateFilter === 'archived' ? task.state === 'archived' : task.state === 'active';
      if (!stateOk) return false;
      if (scheduleFilter !== 'all' && task.schedule_type !== scheduleFilter) return false;
      if (needle && !task.title.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [tasks, scheduleFilter, stateFilter, search]);

  const anytimeTasks = useMemo(
    () => filtered.filter((task) => task.schedule_type === 'on_demand'),
    [filtered],
  );

  const groups = useMemo(
    () =>
      CATEGORIES.map((category) => ({
        category,
        rows: filtered.filter(
          (task) => task.category === category.id && task.schedule_type !== 'on_demand',
        ),
      })).filter((group) => group.rows.length > 0),
    [filtered],
  );

  const hasFilters = scheduleFilter !== 'all' || stateFilter === 'archived' || search.trim() !== '';

  const clearFilters = () => {
    setScheduleFilter('all');
    setStateFilter('active');
    setSearch('');
  };

  const handleCompleted = () => {
    void tasksQuery.refetch();
    void assignmentsQuery.refetch();
    void completionsQuery.refetch();
    void rotationsQuery.refetch();
  };

  const handleUndo = async (completionId: string) => {
    if (!householdId) return;
    try {
      await undoMutation.mutateAsync({ completionId, householdId });
    } catch {
      /* surfaced by the mutation's error state on the next render */
    }
  };

  const renderTask = (task: TaskWithSchedule) => {
    const assignment = assignmentsByTask.get(task.id);
    const completion = completionsByTask.get(task.id);
    const rotation = rotationsByTask.get(task.id) ?? null;
    const status = completion ? 'completed' : (assignment?.status ?? 'pending');

    return (
      <TaskCard
        key={task.id}
        task={task}
        status={status}
        assignees={
          assignment?.assignees ?? (rotation ? [rotation.current_member_id] : [])
        }
        date={assignment?.assigned_date}
        assignmentId={assignment?.id ?? null}
        rotation={rotation}
        members={members}
        currentUserId={user?.id ?? ''}
        timezone={active?.timezone ?? 'UTC'}
        today={today}
        showDate={!!assignment}
        onCompleted={handleCompleted}
        onUndo={completion ? () => void handleUndo(completion.id) : undefined}
      />
    );
  };

  let content: React.ReactNode;
  if (tasksQuery.isError) {
    content = (
      <EmptyState
        icon={TriangleAlert}
        title="Couldn't load your tasks"
        message={
          tasksQuery.error instanceof Error
            ? tasksQuery.error.message
            : 'Something went wrong while fetching the list. Check your connection and try again.'
        }
        actionLabel="Try again"
        onAction={() => void tasksQuery.refetch()}
      />
    );
  } else if (tasksQuery.isPending) {
    content = <ListSkeleton count={4} />;
  } else if (filtered.length === 0) {
    if (tasks.length === 0) {
      content = (
        <EmptyState
          icon={ClipboardList}
          title={stateFilter === 'archived' ? 'Nothing archived yet' : 'No tasks yet'}
          message={
            stateFilter === 'archived'
              ? 'Tasks you archive leave the active list and wait here. Archive one from its detail screen to see it appear.'
              : isAdmin
                ? 'Every chore your flat shares lives here. Add the first one and choose who does it and when.'
                : 'Every chore your flat shares lives here. A flat admin can add the first one and choose who does it and when.'
          }
          actionLabel={
            stateFilter === 'archived'
              ? 'Back to active tasks'
              : isAdmin
                ? 'Create a task'
                : undefined
          }
          onAction={
            stateFilter === 'archived'
              ? () => setStateFilter('active')
              : isAdmin
                ? () => router.push('/(app)/task/new')
                : undefined
          }
        />
      );
    } else if (
      stateFilter === 'archived' &&
      scheduleFilter === 'all' &&
      search.trim() === ''
    ) {
      content = (
        <EmptyState
          icon={Archive}
          title="No archived tasks"
          message="Archiving hides a task without deleting its history. Everything you have archived so far will wait here."
          actionLabel="Show active tasks"
          onAction={() => setStateFilter('active')}
        />
      );
    } else {
      content = (
        <EmptyState
          icon={Search}
          title="No tasks match these filters"
          message="Try another schedule type, a different keyword, or clear the filters to see everything your flat does."
          actionLabel="Clear filters"
          onAction={clearFilters}
        />
      );
    }
  } else {
    content = (
      <View className="gap-4">
        {groups.map(({ category, rows }) => (
          <View key={category.id} className="gap-2.5">
            <SectionTitle
              action={
                <View
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: CATEGORY_TINTS[category.id] }}
                />
              }
            >
              {`${category.label} · ${rows.length}`}
            </SectionTitle>
            <View className="gap-2.5">{rows.map(renderTask)}</View>
          </View>
        ))}

        {anytimeTasks.length > 0 ? (
          <View className="gap-2.5">
            <SectionTitle action={<Clock size={14} color="#FCE570" />}>
              {`Anytime · ${anytimeTasks.length}`}
            </SectionTitle>
            <View className="gap-2.5">{anytimeTasks.map(renderTask)}</View>
          </View>
        ) : null}
      </View>
    );
  }

  const subtitle = active
    ? `${active.name} · ${filtered.length} of ${tasks.length} task${tasks.length === 1 ? '' : 's'}`
    : undefined;

  return (
    <Screen
      eyebrow="Chore directory"
      title="Tasks"
      subtitle={subtitle}
      right={
        isAdmin ? (
          <Pressable
            onPress={() => router.push('/(app)/task/new')}
            accessibilityRole="button"
            accessibilityLabel="Create a new task"
            hitSlop={8}
            className="h-10 w-10 items-center justify-center rounded-full bg-primary active:opacity-80"
          >
            <Plus size={18} color="#1A1A1C" />
          </Pressable>
        ) : null
      }
    >
      <View className="gap-3">
        <Segmented
          options={SCHEDULE_OPTIONS}
          value={scheduleFilter}
          onChange={setScheduleFilter}
          size="sm"
          scrollable
        />

        <View className="flex-row items-center gap-2.5">
          <Input
            containerClassName="flex-1"
            placeholder="Search by title"
            value={search}
            onChangeText={setSearch}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            icon={<Search size={16} color="#A1A1AA" />}
            accessibilityLabel="Search tasks by title"
          />
          <Segmented
            options={STATE_OPTIONS}
            value={stateFilter}
            onChange={setStateFilter}
            size="sm"
            className="w-36"
          />
        </View>

        {hasFilters ? (
          <Button
            size="sm"
            variant="ghost"
            accessibilityLabel="Clear all filters"
            onPress={clearFilters}
            className="self-start"
          >
            Reset filters
          </Button>
        ) : null}
      </View>

      {content}
    </Screen>
  );
}
