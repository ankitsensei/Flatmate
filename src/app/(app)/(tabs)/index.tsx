import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  Activity as ActivityIcon,
  ArrowRight,
  CheckCircle2,
  CircleDashed,
  CloudOff,
  RefreshCw,
  Settings,
  TriangleAlert,
} from '@/components/ui/icons';
import { useMemo } from 'react';
import { Pressable, View } from 'react-native';

import { AURA } from '@/components/ui/aura';
import { Avatar } from '@/components/ui/Badge';
import { AppText, Card, Muted } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { CategoryIcon } from '@/components/ui/CategoryIcon';
import { EmptyState } from '@/components/ui/EmptyState';
import { MetricTile } from '@/components/ui/MetricTile';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { Screen, SectionTitle } from '@/components/ui/Screen';
import { TaskCard } from '@/components/task/TaskCard';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useActiveHousehold } from '@/lib/household/active-household';
import { joinNames } from '@/lib/names';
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
import { formatActivityTimeIn, todayIn } from '@/lib/scheduling';
import { activityTimestamp } from '@/lib/activity';
import type { Member } from '@/types/domain';

/**
 * Dashboard — the screen people open every day.
 *
 * It answers, in order:
 *   1. how much of today is done (the coral focal bar)
 *   2. what is due today (and what is already done)
 *   3. whose turn it is on rotating chores
 *   4. what the flat has been doing recently
 * Everything else is one tap away.
 */
export default function DashboardScreen() {
  const { user, profile } = useAuth();
  const { active, activeId, households } = useActiveHousehold();
  const isAdmin = households.find((h) => h.id === activeId)?.role === 'admin';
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
  const progress =
    assignments.length > 0 ? Math.round((done.length / assignments.length) * 100) : 0;

  const rotations = (rotationsQuery.data ?? []).filter((r) => r.task.state === 'active');
  const recent = recentQuery.data ?? [];
  const activities = activityQuery.data?.pages.flatMap((p) => p.items).slice(0, 5) ?? [];

  const loading =
    assignmentsQuery.isLoading ||
    completionsQuery.isLoading ||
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
      eyebrow={formatLongDate(today)}
      title={greeting(profile?.full_name ?? user?.email ?? '')}
      subtitle={active?.name ?? 'Your flat'}
      right={
        <View className="flex-row items-center gap-2">
          <Pressable
            onPress={() => router.push('/(app)/household/settings')}
            accessibilityLabel="Flat settings"
            hitSlop={8}
            className="h-10 w-10 items-center justify-center rounded-full border border-border bg-surface active:opacity-70"
          >
            <Settings size={18} color="#FAFAFA" />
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
    >
      {/* Sync status — never claim something synced when it has not. */}
      {!isOnline || pendingCount > 0 ? (
        <View className="flex-row items-center gap-2 rounded-md border border-accent/25 bg-accent/10 px-3.5 py-2.5">
          {isOnline ? (
            <RefreshCw size={14} color="#FCE570" />
          ) : (
            <CloudOff size={14} color="#FCE570" />
          )}
          <AppText variant="caption" className="flex-1 text-accent">
            {isOnline
              ? `${pendingCount} change${pendingCount === 1 ? '' : 's'} waiting to sync`
              : "You're offline — showing saved data"}
          </AppText>
          <Pressable
            onPress={() => void refresh()}
            accessibilityRole="button"
            className="rounded-full border border-accent/30 px-3 py-1 active:opacity-70"
          >
            <AppText variant="label" className="text-accent">
              Sync
            </AppText>
          </Pressable>
        </View>
      ) : null}

      {/* Schedule could not be generated — explain, never silently hide it. */}
      {scheduleNotice ? (
        <View className="flex-row items-center gap-2 rounded-md border border-error/25 bg-error/10 px-3.5 py-2.5">
          <TriangleAlert size={14} color="#EF4444" />
          <AppText variant="caption" className="flex-1 text-error">
            {scheduleNotice}
          </AppText>
          <Pressable
            onPress={() => void materializeQuery.refetch()}
            accessibilityRole="button"
            accessibilityLabel="Try again"
            className="rounded-full border border-error/30 px-3 py-1 active:opacity-70"
          >
            <AppText variant="label" className="text-error">
              Retry
            </AppText>
          </Pressable>
        </View>
      ) : null}

      {/* Focal bar — the one place on this screen allowed a coloured aura. */}
      <View style={AURA} className="rounded-xl border border-primary/30 bg-primary/10 p-5">
        <View className="flex-row items-start justify-between gap-4">
          <View className="flex-1">
            <AppText variant="label" className="text-primary">
              Today&apos;s progress
            </AppText>
            <View className="mt-2 flex-row items-baseline gap-2">
              <AppText variant="display">{done.length}</AppText>
              <AppText variant="heading" className="text-on-surface-variant">
                / {assignments.length}
              </AppText>
            </View>
            <Muted className="mt-1 text-xs">
              {assignments.length === 0
                ? 'Nothing scheduled — enjoy the day off.'
                : pending.length === 0
                  ? 'Everything is done. Nice.'
                  : `${pending.length} still to do`}
            </Muted>
          </View>
          <View className="items-end">
            <AppText variant="mono" className="text-2xl text-primary">
              {progress}%
            </AppText>
            <AppText variant="label" className="mt-1 text-on-surface-variant">
              Done
            </AppText>
          </View>
        </View>
        <View className="mt-4 h-2 overflow-hidden rounded-full bg-background">
          <View
            className="h-full rounded-full bg-primary"
            style={{ width: `${progress}%` }}
          />
        </View>
      </View>

      {/* Summary */}
      <View className="flex-row gap-2.5">
        <MetricTile
          icon={<CheckCircle2 size={16} color="#4ADE80" />}
          value={done.length}
          label="Done"
          tint="#4ADE80"
        />
        <MetricTile
          icon={<CircleDashed size={16} color="#FCE570" />}
          value={pending.length}
          label="Pending"
          tint="#FCE570"
        />
        <MetricTile
          icon={<TriangleAlert size={16} color="#EF4444" />}
          value={overdueCount}
          label="Overdue"
          tint="#EF4444"
        />
      </View>

      {/* Due today */}
      <SectionTitle
        action={
          <SectionLink
            label="All tasks"
            onPress={() => router.push('/(app)/(tabs)/tasks')}
          />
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
          message={
            isAdmin
              ? 'Your flat has no dated chores for today. Add a task or enjoy the day off.'
              : 'Your flat has no dated chores for today. Enjoy the day off — a flat admin can add one.'
          }
          actionLabel={isAdmin ? 'Create a task' : undefined}
          onAction={isAdmin ? () => router.push('/(app)/task/new') : undefined}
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
                timezone={active?.timezone ?? 'UTC'}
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
                  timezone={active?.timezone ?? 'UTC'}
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
              <SectionLink
                label="See all"
                onPress={() => router.push('/(app)/(tabs)/activity')}
              />
            }
          >
            Recently done
          </SectionTitle>
          <Card className="overflow-hidden p-0">
            {recent.map((completion, index) => {
              const doerIds = [completion.performed_by, ...completion.contributors];
              const doerNames = doerIds
                .map((id) => members.find((m) => m.user_id === id)?.profile.full_name)
                .filter((name): name is string => Boolean(name));
              const submitter = members.find((m) => m.user_id === completion.completed_by);
              const recordedBy =
                submitter && !doerIds.includes(submitter.user_id) ? submitter : undefined;
              return (
                <View
                  key={completion.id}
                  className={
                    index < recent.length - 1
                      ? 'flex-row items-center gap-3 border-b border-border px-4 py-3'
                      : 'flex-row items-center gap-3 px-4 py-3'
                  }
                >
                  <CategoryIcon
                    category={completion.task?.category ?? 'other'}
                    icon={completion.task?.icon}
                    color={completion.task?.color}
                  />
                  <View className="flex-1">
                    <AppText variant="subheading" numberOfLines={1}>
                      {completion.task?.title ?? 'Chore'}
                    </AppText>
                    <Muted className="mt-0.5 text-2xs">
                      {doerNames.length > 0 ? joinNames(doerNames) : 'Someone'}
                      {recordedBy
                        ? ` · recorded by ${recordedBy.profile.full_name}`
                        : ''}
                    </Muted>
                  </View>
                  <Muted className="text-2xs">
                    {formatActivityTimeIn(
                      completion.performed_at ?? completion.created_at,
                      today,
                      active?.timezone ?? 'UTC',
                    )}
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
          <SectionLink
            label="Feed"
            onPress={() => router.push('/(app)/(tabs)/activity')}
          />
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
        <Card className="overflow-hidden p-0">
          {activities.map((item, index) => (
            <View
              key={item.id}
              className={
                index < activities.length - 1
                  ? 'flex-row items-start gap-3 border-b border-border px-4 py-3'
                  : 'flex-row items-start gap-3 px-4 py-3'
              }
            >
              <View className="mt-2 h-1.5 w-1.5 rounded-full bg-primary" />
              <View className="flex-1">
                <AppText variant="body" className="leading-5">
                  {item.summary}
                </AppText>
                <Muted className="mt-0.5 text-2xs">
                  {formatActivityTimeIn(activityTimestamp(item), today, active?.timezone ?? 'UTC')}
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
        icon={<RefreshCw size={14} color="#FAFAFA" />}
        onPress={() => void refreshAll()}
      >
        Refresh
      </Button>
    </Screen>
  );
}

/** Small coral link used in section headers. */
function SectionLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      className="flex-row items-center gap-1 active:opacity-70"
    >
      <AppText variant="label" className="text-primary">
        {label}
      </AppText>
      <ArrowRight size={12} color="#F7A5A5" />
    </Pressable>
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
  timezone,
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
  timezone: string;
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
    color: color ?? '#F7A5A5',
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
      timezone={timezone}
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
