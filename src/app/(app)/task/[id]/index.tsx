import { router, Stack, useLocalSearchParams } from 'expo-router';
import {
  Archive,
  ArchiveRestore,
  ArrowLeftRight,
  Check,
  ChevronRight,
  ClipboardList,
  History,
  MoreHorizontal,
  Pencil,
  SkipForward,
  Trash2,
  Undo2,
  UserRound,
} from '@/components/ui/icons';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { CoverSheet } from '@/components/task/CoverSheet';
import { CompleteSheet } from '@/components/task/CompleteSheet';
import { AURA } from '@/components/ui/aura';
import { Avatar, Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { AppText, Card, Muted } from '@/components/ui/Card';
import { CategoryIcon } from '@/components/ui/CategoryIcon';
import { cn } from '@/components/ui/cn';
import { EmptyState } from '@/components/ui/EmptyState';
import { Screen, SectionTitle } from '@/components/ui/Screen';
import { Segmented } from '@/components/ui/Segmented';
import { Confirm, Sheet } from '@/components/ui/Sheet';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { useActiveHousehold } from '@/lib/household/active-household';
import { useAuth } from '@/lib/auth/AuthProvider';
import { joinNames } from '@/lib/names';
import { useMembers } from '@/lib/queries/household';
import {
  useDeleteTask,
  useManageRotation,
  useRotation,
  useSetTaskState,
  useTask,
  useTaskHistory,
  useUndoCompletion,
  type CompletionWithRelations,
} from '@/lib/queries/tasks';
import {
  addDays,
  diffDays,
  formatClockIn,
  formatDateFull,
  formatDateShort,
  isIsoDate,
  todayIn,
} from '@/lib/scheduling';
import { CATEGORIES, type Member, type ScheduleType } from '@/types/domain';

/**
 * Task detail — the answer to "is this actually getting done?".
 *
 * Top to bottom: what the task is, who did it last (the question the whole
 * app exists for), how often it happens, whose turn it is when it rotates,
 * and the full correction-aware history.
 *
 * The "who did it last" card is the one focal element on this screen and the
 * only surface allowed a coloured aura; everything below it is flat hairline
 * cards.
 */

type Period = 'all' | '30' | '7';
type ConfirmKind = 'archive' | 'restore' | 'delete' | 'undo' | 'skip' | 'rotation';
type RotationAction = 'swap' | 'reassign';

const PERIOD_OPTIONS: { value: Period; label: string }[] = [
  { value: 'all', label: 'All time' },
  { value: '30', label: 'Last 30 days' },
  { value: '7', label: 'Last 7 days' },
];

const SCHEDULE_LABELS: Record<ScheduleType, string> = {
  fixed_weekly: 'Fixed weekly',
  daily_shared: 'Shared daily',
  rotation: 'Rotation',
  on_demand: 'On demand',
};

export default function TaskDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const taskId = typeof id === 'string' ? id : undefined;

  const { active, activeId, households } = useActiveHousehold();
  const { user } = useAuth();
  const role = households.find((h) => h.id === activeId)?.role;
  const isAdmin = role === 'admin';

  const today = todayIn(active?.timezone ?? 'UTC');
  const householdId = activeId ?? undefined;

  const taskQuery = useTask(taskId);
  const task = taskQuery.data ?? null;
  const membersQuery = useMembers(task?.household_id ?? householdId);
  const historyQuery = useTaskHistory(taskId, { limit: 100 });
  const rotationQuery = useRotation(taskId);
  const rotation = rotationQuery.data ?? null;

  const undoMutation = useUndoCompletion();
  const stateMutation = useSetTaskState();
  const deleteMutation = useDeleteTask();
  const rotationMutation = useManageRotation();

  const [moreOpen, setMoreOpen] = useState(false);
  const [memberPickerOpen, setMemberPickerOpen] = useState(false);
  const [coverOpen, setCoverOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmKind | null>(null);
  const [rotationAction, setRotationAction] = useState<RotationAction | null>(null);
  const [rotationTarget, setRotationTarget] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>('all');
  const [memberFilter, setMemberFilter] = useState<string | null>(null);

  const members = useMemo(() => membersQuery.data ?? [], [membersQuery.data]);

  // Only these schedules produce dated occurrences the app can move around;
  // rotations manage their turn separately, and on-demand tasks are undated.
  const canReassign = !!task && task.state === 'active' &&
    (task.schedule_type === 'fixed_weekly' || task.schedule_type === 'daily_shared');

  // Permanent deletion is an admin decision. Members can still edit a task,
  // but only an admin can remove it for the whole flat.
  const canDelete = !!task && isAdmin;

  // ── "Who did it last?" + stats ─────────────────────────────────────────────
  const completions = useMemo(
    () => (historyQuery.data ?? []).filter((c) => c.status === 'completed'),
    [historyQuery.data],
  );
  const latest = completions.length > 0 ? completions[0] : null;

  const stats = useMemo(() => {
    const days = Array.from(new Set(completions.map((c) => c.completion_date))).sort();
    const gaps: number[] = [];
    for (let i = 1; i < days.length; i++) gaps.push(diffDays(days[i], days[i - 1]));
    gaps.sort((a, b) => a - b);

    let typical: number | null = null;
    if (gaps.length > 0) {
      const mid = Math.floor(gaps.length / 2);
      typical = gaps.length % 2 === 1 ? gaps[mid] : Math.round((gaps[mid - 1] + gaps[mid]) / 2);
    }
    return {
      total: completions.length,
      last: completions.length > 0 ? completions[0].completion_date : null,
      typical,
    };
  }, [completions]);

  const historyRows = useMemo(() => {
    const cutoff =
      period === '7' ? addDays(today, -7) : period === '30' ? addDays(today, -30) : null;
    return completions.filter(
      (c) =>
        (!cutoff || c.completion_date >= cutoff) &&
        (!memberFilter || c.performed_by === memberFilter),
    );
  }, [completions, period, memberFilter, today]);

  const actionError =
    stateMutation.error ?? deleteMutation.error ?? undoMutation.error ?? rotationMutation.error;
  const mutationBusy =
    stateMutation.isPending ||
    deleteMutation.isPending ||
    undoMutation.isPending ||
    rotationMutation.isPending;

  const currentTurnName = rotation
    ? memberName(members, rotation.current_member_id)
    : 'a flatmate';

  const resetConfirm = () => {
    setConfirm(null);
    setRotationAction(null);
    setRotationTarget(null);
  };

  const handleConfirm = async () => {
    if (!task || !householdId || !confirm) return;
    let deleted = false;
    try {
      if (confirm === 'archive') {
        await stateMutation.mutateAsync({ taskId: task.id, householdId, archived: true });
      } else if (confirm === 'restore') {
        await stateMutation.mutateAsync({ taskId: task.id, householdId, archived: false });
      } else if (confirm === 'delete') {
        await deleteMutation.mutateAsync({ taskId: task.id, householdId });
        deleted = true;
      } else if (confirm === 'undo' && latest) {
        await undoMutation.mutateAsync({ completionId: latest.id, householdId });
      } else if (confirm === 'skip') {
        await rotationMutation.mutateAsync({ taskId: task.id, householdId, action: 'skip' });
      } else if (confirm === 'rotation' && rotationAction && rotationTarget) {
        await rotationMutation.mutateAsync({
          taskId: task.id,
          householdId,
          action: rotationAction,
          target: rotationTarget,
        });
      }
      resetConfirm();
      if (deleted) router.replace('/(app)/(tabs)/tasks');
    } catch {
      // The message is shown in the banner; closing lets the user retry.
      resetConfirm();
    }
  };

  const openEdit = () => {
    setMoreOpen(false);
    if (task) router.push(`/(app)/task/${task.id}/edit`);
  };

  const openMemberPicker = (action: RotationAction) => {
    setMoreOpen(false);
    setRotationAction(action);
    setMemberPickerOpen(true);
  };

  const pickMember = (userId: string) => {
    setRotationTarget(userId);
    setMemberPickerOpen(false);
    setConfirm('rotation');
  };

  // ── Confirmation copy ─────────────────────────────────────────────────────
  let confirmConfig: {
    title: string;
    message: string;
    confirmLabel: string;
    destructive: boolean;
  } | null = null;
  if (confirm === 'archive') {
    confirmConfig = {
      title: 'Archive this task?',
      message:
        'It leaves the active list and stops creating new assignments. History is kept and you can restore it at any time.',
      confirmLabel: 'Archive',
      destructive: true,
    };
  } else if (confirm === 'restore') {
    confirmConfig = {
      title: 'Restore this task?',
      message: 'It becomes active again and starts being scheduled from its start date.',
      confirmLabel: 'Restore',
      destructive: false,
    };
  } else if (confirm === 'delete') {
    confirmConfig = {
      title: 'Delete this task permanently?',
      message: `"${task?.title ?? 'This task'}" and all of its completions, assignments and rotation history are removed for everyone. This cannot be undone. To keep the history instead, archive it.`,
      confirmLabel: 'Delete forever',
      destructive: true,
    };
  } else if (confirm === 'undo' && latest) {
    confirmConfig = {
      title: 'Undo this completion?',
      message: `The completion recorded on ${formatDateShort(latest.completion_date)} will be removed and the task counts as not done again. The rotation, if any, moves back a turn.`,
      confirmLabel: 'Undo',
      destructive: true,
    };
  } else if (confirm === 'skip' && rotation) {
    confirmConfig = {
      title: 'Skip this turn?',
      message: `${currentTurnName} is skipped and the turn moves to the next person in the rotation.`,
      confirmLabel: 'Skip turn',
      destructive: true,
    };
  } else if (confirm === 'rotation' && rotationAction && rotationTarget) {
    const target = memberName(members, rotationTarget);
    confirmConfig =
      rotationAction === 'swap'
        ? {
            title: 'Swap the turn?',
            message: `The current turn (${currentTurnName}) is traded with ${target}. Both of you move to each other's place in the order.`,
            confirmLabel: 'Swap turns',
            destructive: false,
          }
        : {
            title: 'Reassign the turn?',
            message: `${target} takes over this turn from ${currentTurnName}. Everyone else keeps their place in the order.`,
            confirmLabel: 'Reassign',
            destructive: false,
          };
  }

  // ── Screen body ───────────────────────────────────────────────────────────
  let content: React.ReactNode;
  if (!taskId) {
    content = (
      <EmptyState
        icon={ClipboardList}
        title="Task not found"
        message="This link didn't include a task, so there is nothing to show. Pick a task from the list instead."
        actionLabel="Go back"
        onAction={() => router.back()}
      />
    );
  } else if (taskQuery.isError) {
    content = (
      <EmptyState
        icon={ClipboardList}
        title="Task not found"
        message={
          taskQuery.error instanceof Error
            ? taskQuery.error.message
            : 'It may have been deleted, or you may not have access to it.'
        }
        actionLabel="Go back"
        onAction={() => router.back()}
      />
    );
  } else if (taskQuery.isPending || membersQuery.isPending || !task) {
    content = <ListSkeleton count={3} />;
  } else {
    const categoryLabel =
      CATEGORIES.find((c) => c.id === task.category)?.label ?? 'Other';
    const created = shortStamp(task.created_at);
    const updated = shortStamp(task.updated_at);
    const metaLine = [created ? `Created ${created}` : null, updated ? `Updated ${updated}` : null]
      .filter(Boolean)
      .join(' · ');

    const sharedTask = task.schedule_type === 'daily_shared';
    // On a shared task everyone selected at completion time took part, so
    // contributors read as co-doers rather than "helpers".
    const latestDoerNames = latest
      ? memberNames(members, [latest.performed_by, ...latest.contributors])
      : [];

    const hero = latest ? (
      <Card style={AURA} className="gap-3 border-primary/30 bg-primary/10 p-4">
        <AppText variant="label" className="text-primary">
          Who did it last?
        </AppText>

        <View className="flex-row items-center gap-3">
          <Avatar
            name={memberName(members, latest.performed_by)}
            uri={members.find((m) => m.user_id === latest.performed_by)?.profile.avatar_url}
            size={44}
          />
          <View className="flex-1 gap-0.5">
            <AppText variant="heading" numberOfLines={2}>
              {sharedTask
                ? joinNames(latestDoerNames)
                : memberName(members, latest.performed_by)}
            </AppText>
            <Muted className="text-2xs">
              {formatDateFull(latest.completion_date)}
              {latest.performed_at
                ? ` · ${formatClockIn(latest.performed_at, active?.timezone ?? 'UTC')}`
                : ''}
            </Muted>
          </View>
          <Badge tone="success">Done</Badge>
        </View>

        {latest.assigned_to.length > 0 ? (
          <Muted className="text-2xs">
            Assigned to {memberNames(members, latest.assigned_to).join(', ')}
          </Muted>
        ) : null}
        {!sharedTask && helpersOf(members, latest).length > 0 ? (
          <Muted className="text-2xs">With {helpersOf(members, latest).join(', ')}</Muted>
        ) : null}
        {latest.notes ? (
          <AppText
            variant="body"
            className="rounded-md border border-border bg-surface-alt px-3 py-2 leading-5"
          >
            {latest.notes}
          </AppText>
        ) : null}

        <Button
          variant="secondary"
          size="sm"
          icon={<Undo2 size={15} color="#FAFAFA" />}
          accessibilityLabel="Undo the most recent completion"
          onPress={() => setConfirm('undo')}
        >
          Undo last completion
        </Button>
      </Card>
    ) : (
      <EmptyState
        icon={UserRound}
        title="Nobody has done this yet"
        message="The first completion will show up here with the flatmate's name, the date and anyone who helped."
        actionLabel="Edit task"
        onAction={() => router.push(`/(app)/task/${task.id}/edit`)}
      />
    );

    const statsRow = (
      <View className="flex-row gap-2.5">
        <Card className="flex-1 items-center gap-1.5 py-3.5">
          <AppText variant="numeral">{stats.total}</AppText>
          <AppText variant="label" className="text-on-surface-variant">
            Completions
          </AppText>
        </Card>
        <Card className="flex-1 items-center gap-1.5 py-3.5">
          <AppText variant="numeral">{stats.last ? formatDateShort(stats.last) : '—'}</AppText>
          <AppText variant="label" className="text-on-surface-variant">
            Last done
          </AppText>
        </Card>
        <Card className="flex-1 items-center gap-1.5 py-3.5">
          <AppText variant="numeral">
            {stats.typical === null ? '—' : stats.typical > 0 ? `${stats.typical}d` : '<1d'}
          </AppText>
          <AppText variant="label" className="text-on-surface-variant">
            Typical gap
          </AppText>
        </Card>
      </View>
    );

    const rotationBlock = rotation ? (
      <Card className="gap-3 p-4">
        <SectionTitle action={<Badge tone="neutral">{`v${rotation.version}`}</Badge>}>
          Rotation
        </SectionTitle>

        <View className="flex-row items-center gap-3">
          <Avatar
            name={currentTurnName}
            uri={members.find((m) => m.user_id === rotation.current_member_id)?.profile.avatar_url}
            size={40}
          />
          <View className="flex-1">
            <AppText variant="subheading" numberOfLines={1}>
              {currentTurnName}
            </AppText>
            <Muted className="text-2xs">Has the turn now</Muted>
          </View>
          {isAdmin ? (
            <Button
              size="sm"
              variant="secondary"
              accessibilityLabel="Open rotation actions"
              onPress={() => setMoreOpen(true)}
            >
              Manage
            </Button>
          ) : null}
        </View>

        <View className="gap-1.5">
          {rotation.member_ids.map((memberId, index) => {
            const isCurrent = memberId === rotation.current_member_id;
            return (
              <View
                key={`${memberId}-${index}`}
                className={cn(
                  'flex-row items-center gap-2 rounded-md border px-3 py-2',
                  isCurrent
                    ? 'border-primary/30 bg-primary/10'
                    : 'border-border bg-surface-alt',
                )}
              >
                <AppText
                  variant="mono"
                  className={cn('w-4', isCurrent ? 'text-primary' : 'text-on-surface-variant')}
                >
                  {index + 1}
                </AppText>
                <AppText
                  variant="body"
                  className={cn(isCurrent && 'font-label text-primary')}
                >
                  {memberName(members, memberId)}
                </AppText>
                {isCurrent ? (
                  <AppText variant="label" className="ml-auto text-primary">
                    Now
                  </AppText>
                ) : null}
              </View>
            );
          })}
        </View>
      </Card>
    ) : null;

    const historyBlock = (
      <View className="gap-2.5">
        <SectionTitle
          action={
            <AppText variant="mono" className="text-2xs text-on-surface-variant">
              {historyRows.length}
            </AppText>
          }
        >
          History
        </SectionTitle>

        <Segmented
          options={PERIOD_OPTIONS}
          value={period}
          onChange={setPeriod}
          size="sm"
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingRight: 4 }}
        >
          <Chip
            label="Everyone"
            selected={memberFilter === null}
            onPress={() => setMemberFilter(null)}
          />
          {members.map((member) => (
            <Chip
              key={member.user_id}
              label={member.profile.full_name}
              selected={memberFilter === member.user_id}
              onPress={() =>
                setMemberFilter(memberFilter === member.user_id ? null : member.user_id)
              }
            />
          ))}
        </ScrollView>

        {historyRows.length === 0 ? (
          completions.length === 0 ? (
            <EmptyState
              variant="compact"
              icon={History}
              title="No completions yet"
              message="Once someone finishes this task it is listed here with the date, who did it and who it was assigned to."
              actionLabel="Edit task"
              onAction={() => router.push(`/(app)/task/${task.id}/edit`)}
            />
          ) : (
            <EmptyState
              variant="compact"
              icon={History}
              title="Nothing in this period"
              message="No completions for this task in the selected period, for the flatmate you picked."
              actionLabel="Show all time"
              onAction={() => {
                setPeriod('all');
                setMemberFilter(null);
              }}
            />
          )
        ) : (
          <Card className="overflow-hidden p-0">
            {historyRows.map((completion, index) => (
              <HistoryRow
                key={completion.id}
                completion={completion}
                members={members}
                timezone={active?.timezone ?? 'UTC'}
                last={index === historyRows.length - 1}
                shared={task.schedule_type === 'daily_shared'}
              />
            ))}
          </Card>
        )}
      </View>
    );

    content = (
      <>
        {/* Header */}
        <View className="gap-3">
          <View className="flex-row items-start gap-3">
            <CategoryIcon
              category={task.category}
              icon={task.icon}
              color={task.color}
              size={26}
              className="h-14 w-14"
            />
            <View className="flex-1 gap-2">
              <AppText variant="entity">{task.title}</AppText>
              <View className="flex-row flex-wrap items-center gap-1.5">
                <Badge tone="primary">{categoryLabel}</Badge>
                <Badge tone="neutral">{SCHEDULE_LABELS[task.schedule_type]}</Badge>
                {task.state === 'archived' ? <Badge tone="warning">Archived</Badge> : null}
              </View>
            </View>
          </View>

          {task.description ? (
            <AppText variant="body" className="leading-6 text-on-surface-variant">
              {task.description}
            </AppText>
          ) : null}

          {metaLine ? <Muted className="text-2xs">{metaLine}</Muted> : null}
        </View>

        {task.state === 'active' ? (
          <Button
            variant="success"
            fullWidth
            icon={<Check size={16} color="#0F0F11" />}
            accessibilityLabel="Mark this task done"
            onPress={() => setCompleteOpen(true)}
          >
            Mark done
          </Button>
        ) : null}

        {/* Failed action, if any */}
        {actionError ? (
          <View className="flex-row items-center gap-2 rounded-md border border-error/25 bg-error/10 px-3.5 py-2.5">
            <AppText variant="caption" className="flex-1 text-error" accessibilityRole="alert">
              {actionError.message}
            </AppText>
            <Pressable
              onPress={() => {
                stateMutation.reset();
                deleteMutation.reset();
                undoMutation.reset();
                rotationMutation.reset();
              }}
              accessibilityRole="button"
              accessibilityLabel="Dismiss the error message"
              className="rounded-full border border-error/30 px-2.5 py-1 active:opacity-70"
            >
              <AppText variant="label" className="text-error">
                Dismiss
              </AppText>
            </Pressable>
          </View>
        ) : null}

        {historyQuery.isPending ? <ListSkeleton count={3} /> : hero}

        {historyQuery.isPending ? null : statsRow}

        {rotationBlock}

        {historyQuery.isPending ? null : historyBlock}

        {isAdmin ? (
          <View className="gap-2.5 rounded-lg border border-error/25 bg-error/5 p-4">
            <View className="flex-row items-center gap-2">
              <Trash2 size={16} color="#EF4444" />
              <AppText variant="subheading">Danger zone</AppText>
            </View>
            <Muted className="text-2xs leading-4">
              Deleting removes this task, its schedule and every completion for everyone. To keep
              the history instead, archive it from the actions menu.
            </Muted>
            <Button
              variant="danger"
              fullWidth
              icon={<Trash2 size={16} color="#EF4444" />}
              onPress={() => setConfirm('delete')}
            >
              Delete task permanently
            </Button>
          </View>
        ) : null}
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />

      <Screen
        eyebrow="Chore"
        showBack
        right={
          task && !taskQuery.isPending ? (
            <Pressable
              onPress={() => setMoreOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="More task actions"
              hitSlop={12}
              className="h-10 w-10 items-center justify-center rounded-full border border-border bg-surface active:opacity-70"
            >
              <MoreHorizontal size={20} color="#FAFAFA" />
            </Pressable>
          ) : null
        }
      >
        {content}
      </Screen>

      {/* More sheet */}
      <Sheet
        visible={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="Task actions"
      >
        <SheetAction
          icon={<Pencil size={17} color="#F7A5A5" />}
          label="Edit task"
          hint="Change the title, schedule or description"
          onPress={openEdit}
        />

        {canReassign && task ? (
          <SheetAction
            icon={<ArrowLeftRight size={17} color="#F7A5A5" />}
            label="Reassign an occurrence"
            hint="Cover for a flatmate, or swap people between two chores"
            onPress={() => {
              setMoreOpen(false);
              setCoverOpen(true);
            }}
          />
        ) : null}

        {isAdmin && task ? (
          <SheetAction
            icon={
              task.state === 'active' ? (
                <Archive size={17} color="#FCE570" />
              ) : (
                <ArchiveRestore size={17} color="#4ADE80" />
              )
            }
            label={task.state === 'active' ? 'Archive task' : 'Restore task'}
            hint={
              task.state === 'active'
                ? 'Hide it from the list, keep its history'
                : 'Bring it back to the active list'
            }
            onPress={() => {
              setMoreOpen(false);
              setConfirm(task.state === 'active' ? 'archive' : 'restore');
            }}
          />
        ) : null}

        {canDelete && task ? (
          <SheetAction
            icon={<Trash2 size={17} color="#EF4444" />}
            label="Delete task"
            hint="Remove the task and its history permanently"
            onPress={() => {
              setMoreOpen(false);
              setConfirm('delete');
            }}
          />
        ) : null}

        {isAdmin && rotation && task?.schedule_type === 'rotation' ? (
          <>
            <SheetAction
              icon={<SkipForward size={17} color="#FCE570" />}
              label="Skip turn"
              hint="Jump past this person to the next in the order"
              onPress={() => {
                setMoreOpen(false);
                setConfirm('skip');
              }}
            />
            <SheetAction
              icon={<ArrowLeftRight size={17} color="#F7A5A5" />}
              label="Swap turn"
              hint="Trade the current turn with a flatmate"
              onPress={() => openMemberPicker('swap')}
            />
            <SheetAction
              icon={<UserRound size={17} color="#F7A5A5" />}
              label="Reassign turn"
              hint="Hand this turn to a flatmate"
              onPress={() => openMemberPicker('reassign')}
            />
          </>
        ) : null}

        {!isAdmin ? (
          <Muted className="text-2xs">
            Only flat admins can create or delete tasks, archive them, or change rotations — ask
            an admin if you need one of those.
          </Muted>
        ) : null}
      </Sheet>

      {/* Rotation member picker */}
      <Sheet
        visible={memberPickerOpen}
        onClose={() => setMemberPickerOpen(false)}
        title={rotationAction === 'swap' ? 'Swap the turn with…' : 'Hand the turn to…'}
      >
        {members.length === 0 ? (
          <EmptyState
            variant="compact"
            icon={UserRound}
            title="Nobody to pick from"
            message="This flat has no members yet. Invite a flatmate first and their name will appear here."
            actionLabel="Close"
            onAction={() => setMemberPickerOpen(false)}
          />
        ) : (
          members.map((member) => {
            const isCurrent = member.user_id === rotation?.current_member_id;
            return (
              <Pressable
                key={member.user_id}
                onPress={() => pickMember(member.user_id)}
                accessibilityRole="button"
                accessibilityLabel={`Select ${member.profile.full_name}`}
                className="flex-row items-center gap-3 rounded-md border border-border bg-surface-alt px-3.5 py-3 active:opacity-75"
              >
                <Avatar
                  name={member.profile.full_name}
                  uri={member.profile.avatar_url}
                  size={36}
                />
                <View className="flex-1">
                  <AppText variant="subheading" numberOfLines={1}>
                    {member.profile.full_name}
                  </AppText>
                  <Muted className="text-2xs">
                    {member.role === 'admin' ? 'Admin' : 'Member'}
                    {isCurrent ? ' · has the turn now' : ''}
                  </Muted>
                </View>
                {isCurrent ? <Badge tone="primary">Now</Badge> : null}
                <ChevronRight size={16} color="#52525B" />
              </Pressable>
            );
          })
        )}
      </Sheet>

      {/* Destructive / rotation confirmations */}
      {confirm && confirmConfig ? (
        <Confirm
          visible
          title={confirmConfig.title}
          message={confirmConfig.message}
          confirmLabel={confirmConfig.confirmLabel}
          destructive={confirmConfig.destructive}
          loading={mutationBusy}
          onConfirm={() => void handleConfirm()}
          onCancel={resetConfirm}
        />
      ) : null}

      {/* Cover / swap one occurrence */}
      {canReassign && task ? (
        <CoverSheet
          visible={coverOpen}
          onClose={() => setCoverOpen(false)}
          householdId={task.household_id}
          taskId={task.id}
          date={today}
          title={task.title}
          scheduleType={task.schedule_type}
          members={members}
        />
      ) : null}

      {/* Log a completion (today or a past date) from the detail screen */}
      {completeOpen && task && householdId && user ? (
        <CompleteSheet
          visible
          onClose={() => setCompleteOpen(false)}
          householdId={householdId}
          taskId={task.id}
          assignmentId={null}
          completionDate={null}
          title={task.title}
          category={task.category}
          icon={task.icon}
          color={task.color}
          scheduleType={task.schedule_type}
          members={members}
          currentUserId={user.id}
          timezone={active?.timezone ?? 'UTC'}
          rotationMemberId={rotation?.current_member_id ?? null}
          assignedTo={[]}
          onCompleted={() => void historyQuery.refetch()}
        />
      ) : null}
    </>
  );
}

/** One row in the "More" sheet. */
function SheetAction({
  icon,
  label,
  hint,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  hint: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      className="flex-row items-center gap-3 rounded-md border border-border bg-surface-alt px-3.5 py-3 active:opacity-75"
    >
      <View className="h-9 w-9 items-center justify-center rounded-md border border-border bg-surface">
        {icon}
      </View>
      <View className="flex-1">
        <AppText variant="subheading">{label}</AppText>
        <Muted className="text-2xs">{hint}</Muted>
      </View>
      <ChevronRight size={16} color="#52525B" />
    </Pressable>
  );
}

/** Filter pill used by the history member filter. */
function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`Filter history by ${label}`}
      className={cn(
        'rounded-full border px-3 py-1.5 active:opacity-75',
        selected
          ? 'border-secondary bg-secondary'
          : 'border-border bg-surface',
      )}
    >
      <AppText
        variant="label"
        className={selected ? 'text-[#0F0F11]' : 'text-on-surface-variant'}
      >
        {label}
      </AppText>
    </Pressable>
  );
}

/** A single completion in the history list. */
function HistoryRow({
  completion,
  members,
  timezone,
  last = false,
  shared = false,
}: {
  completion: CompletionWithRelations;
  members: Member[];
  timezone: string;
  last?: boolean;
  /** Shared chores credit every selected person as a doer, not a helper. */
  shared?: boolean;
}) {
  const corrected = !!completion.corrects || !!completion.corrected_at;
  const doneAt = completion.performed_at
    ? formatClockIn(completion.performed_at, timezone)
    : null;

  return (
    <View
      className={cn(
        'gap-1.5 px-4 py-3.5',
        !last && 'border-b border-border',
      )}
    >
      <View className="flex-row items-center justify-between gap-2">
        <AppText variant="subheading">
          {formatDateShort(completion.completion_date)}
          {doneAt ? ` · ${doneAt}` : ''}
        </AppText>
        {corrected ? <Badge tone="warning">Corrected</Badge> : null}
      </View>

      <Muted className="text-2xs">
        Done by{' '}
        {shared
          ? joinNames(doerNames(members, completion))
          : memberName(members, completion.performed_by)}
        {completion.completed_by !== completion.performed_by
          ? ` · recorded by ${memberName(members, completion.completed_by)}`
          : ''}
      </Muted>

      {completion.assigned_to.length > 0 ? (
        <Muted className="text-2xs">
          Assigned to {memberNames(members, completion.assigned_to).join(', ')}
        </Muted>
      ) : null}

      {!shared && helpersOf(members, completion).length > 0 ? (
        <Muted className="text-2xs">
          With {helpersOf(members, completion).join(', ')}
        </Muted>
      ) : null}

      {completion.notes ? (
        <AppText
          variant="body"
          className="mt-0.5 rounded-md border border-border bg-surface-alt px-2.5 py-1.5 leading-5"
        >
          {completion.notes}
        </AppText>
      ) : null}
    </View>
  );
}

function memberName(members: Member[], userId: string | null | undefined): string {
  if (!userId) return 'Unknown';
  return members.find((m) => m.user_id === userId)?.profile.full_name ?? 'Unknown';
}

function memberNames(members: Member[], ids: string[]): string[] {
  return Array.from(new Set(ids)).map((id) => memberName(members, id));
}

/** Everyone who took part in a completion, performer first. */
function doerNames(members: Member[], completion: CompletionWithRelations): string[] {
  return memberNames(members, [completion.performed_by, ...completion.contributors]);
}

/** Contributors of a completion, minus the person who performed it. */
function helpersOf(members: Member[], completion: CompletionWithRelations): string[] {
  return memberNames(
    members,
    completion.contributors.filter((id) => id !== completion.performed_by),
  );
}

/** Short "12 Jan" label for a timestamp column, or null when unusable. */
function shortStamp(value: string | null | undefined): string | null {
  if (!value) return null;
  const day = value.slice(0, 10);
  return isIsoDate(day) ? formatDateShort(day) : null;
}
