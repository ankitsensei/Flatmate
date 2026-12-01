import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  Activity as ActivityIcon,
  ArrowRight,
  CheckCircle2,
  CircleDashed,
  CloudOff,
  Plus,
  RefreshCw,
  Settings,
  TriangleAlert,
} from 'lucide-react-native';
import { useMemo } from 'react';
import { Pressable, View } from 'react-native';

import { Avatar } from '@/components/ui/Badge';
import { AppText, Card, Muted } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { CategoryIcon } from '@/components/ui/CategoryIcon';
import { EmptyState } from '@/components/ui/EmptyState';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { Screen, SectionTitle } from '@/components/ui/Screen';
import { TaskCard } from '@/components/task/TaskCard';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useActiveHousehold } from '@/lib/household/active-household';
import { useOfflineQueue } from '@/lib/offline/queue';
import {
  materializeNotice,
  useActivity,
  useCompletionsForDate,
  useDayAssignments,
  useMaterializeAssignments,
  useRecentCompletions,
  useRotations,
  useUndoCompletion,
} from '@/lib/queries/tasks';
import { useMembers } from '@/lib/queries/household';
import { formatActivityTime, todayIn } from '@/lib/scheduling';
import type { Member } from '@/types/domain';

/**
 * Dashboard — the screen people open every day.
 *
 * It answers, in order:
 *   1. what is due today (and what is already done)
 *   2. whose turn it is on rotating chores
 *   3. what the flat has been doing recently
 * Everything else is one tap away.
 */
export default function DashboardScreen() {
  const { user, profile } = useAuth();
  const { active, activeId } = useActiveHousehold();
  const queryClient = useQueryClient();

  const today = todayIn(active?.timezone ?? 'Asia/Kolkata');
  const householdId = activeId ?? undefined;

  const membersQuery = useMembers(householdId);
  const assignmentsQuery = useDayAssignments(householdId, today);
  // Dated rows only exist once they have been materialised; see the hook.
  const materializeQuery = useMaterializeAssignments(householdId, today);
  const completionsQuery = useCompletionsForDate(householdId, today);
  const rotationsQuery = useRotations(householdId);
  const recentQuery = useRecentCompletions(householdId, 5);
  const activityQuery = useActivity(householdId);
  const { pendingCount, isOnline, refresh } = useOfflineQueue();
  const undoMutation = useUndoCompletion();

  const members = useMemo(() => membersQuery.data ?? [], [membersQuery.data]);
  const completions = useMemo(() => completionsQuery.data ?? [], [completionsQuery.data]);
  const todayCompletions = useMemo(
    () => new Map(completions.map((c) => [c.assignment_id ?? c.task_id, c])),
    [completions],
  );

  const assignments = assignmentsQuery.data ?? [];
  const pending = assignments.filter((a) => a.status === 'pending' || a.status === 'skipped');
  const done = assignments.filter((a) => a.status === 'completed');
  const overdueCount = pending.filter((a) => a.assigned_date < today).length;

  const rotations = (rotationsQuery.data ?? []).filter((r) => r.task.state === 'active');
  const recent = recentQuery.data ?? [];
  const activities = activityQuery.data?.pages.flatMap((p) => p.items).slice(0, 5) ?? [];

  const loading =
    assignmentsQuery.isLoading ||
    membersQuery.isLoading ||
    rotationsQuery.isLoading ||
    // Nothing can be listed until the dated rows exist — don't flash the
    // "nothing scheduled today" empty state while that is still running.
    materializeQuery.isLoading;

  const scheduleNotice = materializeNotice(materializeQuery.error, isOnline);

  const refreshAll = async () => {
    // Regenerate dated rows first so the refetch below sees a full day.
    await materializeQuery.refetch();
    await Promise.all([
      assignmentsQuery.refetch(),
      completionsQuery.refetch(),
      rotationsQuery.refetch(),
      recentQuery.refetch(),
      membersQuery.refetch(),
    ]);
    await queryClient.invalidateQueries({ queryKey: ['activity'] });
  };

  const undo = async (completionId: string) => {
    if (!householdId) return;
    try {
      await undoMutation.mutateAsync({ completionId, householdId });
    } catch {
      /* surfaced by the mutation's error state on the next render */
    }
  };

  return (
    <Screen
      title={greeting(profile?.full_name ?? user?.email ?? '')}
      subtitle={`${active?.name ?? 'Your flat'} · ${formatLongDate(today)}`}
      right={
        <View className="flex-row items-center gap-1">
          <Pressable
            onPress={() => router.push('/(app)/household/settings')}
            accessibilityLabel="Flat settings"
            hitSlop={8}
            className="h-10 w-10 items-center justify-center rounded-full active:bg-surface-sunken dark:active:bg-dsurface-sunken"
          >
            <Settings size={19} className="text-neutral-700 dark:text-neutral-200" />
          </Pressable>
          <Pressable
            onPress={() => router.push('/(app)/(tabs)/profile')}
            accessibilityLabel="Open profile"
            hitSlop={8}
          >
            <Avatar
              name={profile?.full_name ?? 'You'}
              uri={profile?.avatar_url}
              size={36}
            />
          </Pressable>
        </View>
      }
      footer={
        <Button
          size="lg"
          fullWidth
          icon={<Plus size={20} color="#fff" />}
          onPress={() => router.push('/(app)/task/new')}
        >
          New task
        </Button>
      }
    >
      {/* Sync status — never claim something synced when it has not. */}
      {!isOnline || pendingCount > 0 ? (
        <View className="flex-row items-center gap-2 rounded-xl bg-warning/10 px-3.5 py-2.5">
          {isOnline ? (
            <RefreshCw size={15} className="text-warning" />
          ) : (
            <CloudOff size={15} className="text-warning" />
          )}
          <AppText variant="caption" className="flex-1 text-warning">
            {isOnline
              ? `${pendingCount} change${pendingCount === 1 ? '' : 's'} waiting to sync`
              : "You're offline — showing saved data"}
          </AppText>
          <Pressable
            onPress={() => void refresh()}
            accessibilityRole="button"
            className="rounded-lg bg-warning/15 px-2.5 py-1 active:opacity-70"
          >
            <AppText variant="caption" className="font-bold text-warning">
              Sync
            </AppText>
          </Pressable>
        </View>
      ) : null}

      {/* Schedule could not be generated — explain, never silently hide it. */}
      {scheduleNotice ? (
        <View className="flex-row items-center gap-2 rounded-xl bg-danger/10 px-3.5 py-2.5">
          <TriangleAlert size={15} className="text-danger" />
          <AppText variant="caption" className="flex-1 text-danger">
            {scheduleNotice}
          </AppText>
          <Pressable
            onPress={() => void materializeQuery.refetch()}
            accessibilityRole="button"
            accessibilityLabel="Try again"
            className="rounded-lg bg-danger/15 px-2.5 py-1 active:opacity-70"
          >
            <AppText variant="caption" className="font-bold text-danger">
              Retry
            </AppText>
          </Pressable>
        </View>
      ) : null}

      {/* Summary */}
      <View className="flex-row gap-2.5">
        <SummaryTile
          icon={<CheckCircle2 size={16} color="#16a34a" />}
          value={done.length}
          label="Done"
          tone="success"
        />
        <SummaryTile
          icon={<CircleDashed size={16} color="#d97706" />}
          value={pending.length}
          label="Pending"
          tone="warning"
        />
        <SummaryTile
          icon={<TriangleAlert size={16} color="#dc2626" />}
          value={overdueCount}
          label="Overdue"
          tone="danger"
        />
      </View>

      {/* Due today */}
      <SectionTitle
        action={
          <Pressable
            onPress={() => router.push('/(app)/(tabs)/tasks')}
            accessibilityRole="link"
            className="flex-row items-center gap-1 active:opacity-70"
          >
            <AppText variant="caption" className="font-semibold text-primary-600 dark:text-primary-400">
              All tasks
            </AppText>
            <ArrowRight size={13} className="text-primary-600" />
          </Pressable>
        }
      >
        Due today
      </SectionTitle>

      {loading ? (
        <ListSkeleton count={2} />
      ) : assignments.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title="Nothing scheduled today"
          message="Your flat has no dated chores for today. Add a task or enjoy the day off."
          actionLabel="Create a task"
          onAction={() => router.push('/(app)/task/new')}
        />
      ) : (
        <View className="gap-2.5">
          {assignments.map((assignment) => {
            const completion = todayCompletions.get(assignment.id);
            return (
              <TaskCard
                key={assignment.id}
                task={assignment.task}
                status={assignment.status}
                assignees={assignment.assignees}
                date={assignment.assigned_date}
                assignmentId={assignment.id}
                members={members}
                currentUserId={user?.id ?? ''}
                today={today}
                onCompleted={() => {
                  void assignmentsQuery.refetch();
                  void completionsQuery.refetch();
                }}
                onUndo={completion ? () => void undo(completion.id) : undefined}
              />
            );
          })}
        </View>
      )}

      {/* Rotations */}
      {rotations.length > 0 ? (
        <>
          <SectionTitle>Whose turn?</SectionTitle>
          <View className="gap-2.5">
            {rotations.map((rotation) => {
              const current = members.find((m) => m.user_id === rotation.current_member_id);
              const completion = completions.find((c) => c.task_id === rotation.task_id);
              return (
                <RotationCard
                  key={rotation.task_id}
                  title={rotation.task.title}
                  category={rotation.task.category}
                  icon={rotation.task.icon}
                  color={rotation.task.color}
                  currentName={current?.profile.full_name ?? 'Unknown'}
                  currentUserId={rotation.current_member_id}
                  members={members}
                  currentUserIdOfViewer={user?.id ?? ''}
                  householdId={rotation.household_id}
                  taskId={rotation.task_id}
                  today={today}
                  onCompleted={() => {
                    void rotationsQuery.refetch();
                    void completionsQuery.refetch();
                  }}
                  onUndo={completion ? () => void undo(completion.id) : undefined}
                />
              );
            })}
          </View>
        </>
      ) : null}

      {/* Recently completed */}
      {recent.length > 0 ? (
        <>
          <SectionTitle
            action={
              <Pressable
                onPress={() => router.push('/(app)/(tabs)/activity')}
                accessibilityRole="link"
                className="flex-row items-center gap-1 active:opacity-70"
              >
                <AppText
                  variant="caption"
                  className="font-semibold text-primary-600 dark:text-primary-400"
                >
                  See all
                </AppText>
                <ArrowRight size={13} className="text-primary-600" />
              </Pressable>
            }
          >
            Recently done
          </SectionTitle>
          <Card className="p-3.5 gap-3">
            {recent.map((completion) => {
              const performer = members.find((m) => m.user_id === completion.performed_by);
              const submitter = members.find((m) => m.user_id === completion.completed_by);
              return (
                <View
                  key={completion.id}
                  className="flex-row items-center gap-3"
                >
                  <CategoryIcon
                    category={completion.task?.category ?? 'other'}
                    icon={completion.task?.icon}
                    color={completion.task?.color}
                    size={16}
                    className="h-9 w-9 rounded-xl"
                  />
                  <View className="flex-1">
                    <AppText variant="body" className="font-semibold" numberOfLines={1}>
                      {completion.task?.title ?? 'Chore'}
                    </AppText>
                    <Muted className="text-2xs">
                      {performer?.profile.full_name ?? 'Someone'}
                      {submitter && submitter.user_id !== completion.performed_by
                        ? ` · recorded by ${submitter.profile.full_name}`
                        : ''}
                    </Muted>
                  </View>
                  <Muted className="text-2xs">
                    {formatActivityTime(completion.created_at, today)}
                  </Muted>
                </View>
              );
            })}
          </Card>
        </>
      ) : null}

      {/* Activity preview */}
      <SectionTitle
        action={
          <Pressable
            onPress={() => router.push('/(app)/(tabs)/activity')}
            accessibilityRole="link"
            className="flex-row items-center gap-1 active:opacity-70"
          >
            <AppText variant="caption" className="font-semibold text-primary-600 dark:text-primary-400">
              Feed
            </AppText>
            <ArrowRight size={13} className="text-primary-600" />
          </Pressable>
        }
      >
        Household activity
      </SectionTitle>

      {activityQuery.isLoading ? (
        <ListSkeleton count={2} />
      ) : activities.length === 0 ? (
        <EmptyState
          icon={ActivityIcon}
          variant="compact"
          title="No activity yet"
          message="Completed chores, new tasks and changes will show up here."
        />
      ) : (
        <Card className="p-3.5 gap-3">
          {activities.map((item) => (
            <View key={item.id} className="flex-row items-start gap-3">
              <View className="mt-1 h-2 w-2 rounded-full bg-primary-500" />
              <View className="flex-1">
                <AppText variant="body" className="leading-5">
                  {item.summary}
                </AppText>
                <Muted className="text-2xs">
                  {formatActivityTime(item.created_at, today)}
                </Muted>
              </View>
            </View>
          ))}
        </Card>
      )}

      {/* Refresh */}
      <Button
        variant="secondary"
        fullWidth
        icon={<RefreshCw size={16} className="text-neutral-700 dark:text-neutral-200" />}
        onPress={() => void refreshAll()}
      >
        Refresh
      </Button>
    </Screen>
  );
}

function SummaryTile({
  icon,
  value,
  label,
  tone,
}: {
  icon: React.ReactNode;
  value: number;
  label: string;
  tone: 'success' | 'warning' | 'danger';
}) {
  const bg =
    tone === 'success'
      ? 'bg-success/10'
      : tone === 'warning'
        ? 'bg-warning/10'
        : 'bg-danger/10';

  return (
    <Card className={["flex-1 items-center gap-1 py-3", bg].join(' ')}>
      <View className="h-8 w-8 items-center justify-center rounded-full bg-surface-raised dark:bg-dsurface-raised">
        {icon}
      </View>
      <AppText variant="title" className="text-xl">
        {value}
      </AppText>
      <Muted className="text-2xs">{label}</Muted>
    </Card>
  );
}

/** A rotation row with an inline complete action. */
function RotationCard({
  title,
  category,
  icon,
  color,
  currentName,
  currentUserId,
  members,
  currentUserIdOfViewer,
  householdId,
  taskId,
  today,
  onCompleted,
  onUndo,
}: {
  title: string;
  category: 'food' | 'cleaning' | 'garbage' | 'shopping' | 'maintenance' | 'other';
  icon: string | null;
  color: string | null;
  currentName: string;
  currentUserId: string;
  members: Member[];
  currentUserIdOfViewer: string;
  householdId: string;
  taskId: string;
  today: string;
  onCompleted: () => void;
  onUndo?: () => void;
}) {
  // Reuse TaskCard's sheet by building a minimal task-shaped object.
  const task = {
    id: taskId,
    household_id: householdId,
    title,
    description: null,
    category,
    icon: icon ?? 'clipboard-list',
    color: color ?? '#10b981',
    schedule_type: 'rotation' as const,
    state: 'active' as const,
    start_date: today,
    end_date: null,
    archived_at: null,
    created_by: '',
    created_at: '',
    updated_at: '',
    schedule: null,
  };

  const rotation = {
    task_id: taskId,
    household_id: householdId,
    member_ids: members.map((m) => m.user_id),
    current_index: 0,
    current_member_id: currentUserId,
    version: 1,
    last_completed_at: null,
    last_completed_by: null,
  };

  return (
    <TaskCard
      task={task as never}
      status="pending"
      date={today}
      rotation={rotation}
      members={members}
      currentUserId={currentUserIdOfViewer}
      today={today}
      onCompleted={onCompleted}
      onUndo={onUndo}
    />
  );
}

function greeting(name: string): string {
  const hour = new Date().getHours();
  const first = name.split(' ')[0] || 'there';
  if (hour < 12) return `Good morning, ${first}`;
  if (hour < 17) return `Good afternoon, ${first}`;
  return `Good evening, ${first}`;
}
function formatLongDate(iso: string): string {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const date = new Date(Date.UTC(y, m - 1, d));
  return `${days[date.getUTCDay()]} ${d} ${months[m - 1]}`;
}
