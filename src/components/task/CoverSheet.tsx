import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { ArrowLeftRight, CalendarOff, UserRound } from 'lucide-react-native';

import { Avatar, Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { AppText, Muted } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';
import { EmptyState } from '@/components/ui/EmptyState';
import { Segmented } from '@/components/ui/Segmented';
import { Sheet } from '@/components/ui/Sheet';
import { ListSkeleton } from '@/components/ui/Skeleton';
import { useOfflineQueue } from '@/lib/offline/queue';
import {
  materializeNotice,
  useCoverAssignment,
  useDayAssignments,
  useMaterializeAssignments,
  useSwapAssignmentMembers,
  type AssignmentWithTask,
} from '@/lib/queries/tasks';
import { toUserMessage } from '@/lib/supabase/errors';
import type { Member, ScheduleType } from '@/types/domain';

/**
 * The "somebody can't make it" sheet.
 *
 * Two ways to move a person off one occurrence without touching history:
 *
 *   Cover — "Adarsh is out for breakfast, Ankit does it instead."
 *           One occurrence changes hands; the person who was away is simply no
 *           longer responsible for it.
 *   Swap  — "I'll take yours if you take mine."
 *           One person is exchanged between two occurrences, so nobody ends
 *           up with two jobs.
 *
 * Both write an `assignment_covers` audit row and both appear in the activity
 * feed, so the flat can always see why the rota differs from the schedule.
 *
 * Only occurrences that are still pending can move: once something is
 * recorded as done it is history, and history is fixed (undo first).
 */
export function CoverSheet({
  visible,
  onClose,
  householdId,
  taskId,
  date,
  title,
  scheduleType,
  members,
}: {
  visible: boolean;
  onClose: () => void;
  householdId: string;
  taskId: string;
  /** The ISO date whose occurrence is being changed (usually today). */
  date: string;
  title: string;
  scheduleType: ScheduleType;
  members: Member[];
}) {
  const { isOnline } = useOfflineQueue();

  // Only query once the sheet is on screen — the keys match what the
  // dashboard already uses, so an already-loaded day costs nothing.
  const scopeId = visible ? householdId : null;
  const materialize = useMaterializeAssignments(scopeId, date);
  const assignmentsQuery = useDayAssignments(scopeId, date);

  const coverMutation = useCoverAssignment();
  const swapMutation = useSwapAssignmentMembers();

  const [mode, setMode] = useState<'cover' | 'swap'>('cover');
  const [coveredId, setCoveredId] = useState<string | null>(null);
  const [coverId, setCoverId] = useState<string | null>(null);
  const [otherId, setOtherId] = useState<string | null>(null);
  const [swapA, setSwapA] = useState<string | null>(null);
  const [swapB, setSwapB] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const assignments = useMemo(() => assignmentsQuery.data ?? [], [assignmentsQuery.data]);

  /** This task's occurrence for `date`, if it is still pending. */
  const own: AssignmentWithTask | null = useMemo(
    () =>
      assignments.find((a) => a.task_id === taskId && a.status === 'pending') ?? null,
    [assignments, taskId],
  );

  /** Other tasks due on the same day — the possible swap partners. */
  const others = useMemo(
    () => assignments.filter((a) => a.task_id !== taskId && a.status === 'pending'),
    [assignments, taskId],
  );

  const nameOf = (userId: string) =>
    members.find((m) => m.user_id === userId)?.profile.full_name ?? 'Someone';

  // ── cover defaults ─────────────────────────────────────────────────────────
  const away = coveredId && own?.assignees.includes(coveredId) ? coveredId : (own?.assignees[0] ?? null);
  const candidates = members.filter((m) => !own?.assignees.includes(m.user_id));
  const coverBy = coverId && candidates.some((c) => c.user_id === coverId)
    ? coverId
    : (candidates[0]?.user_id ?? null);

  // ── swap defaults ──────────────────────────────────────────────────────────
  const other: AssignmentWithTask | null =
    others.find((a) => a.id === otherId) ?? others[0] ?? null;
  const swapPersonA =
    swapA && own?.assignees.includes(swapA) ? swapA : (own?.assignees[0] ?? null);
  const swapPersonB =
    swapB && other?.assignees.includes(swapB) ? swapB : (other?.assignees[0] ?? null);

  const busy = coverMutation.isPending || swapMutation.isPending;
  const notice = materializeNotice(materialize.error, isOnline);
  const rowsError = assignmentsQuery.isError
    ? (assignmentsQuery.error as Error).message
    : null;

  /** Leaves the sheet with a clean slate, so the next open starts fresh. */
  const close = () => {
    setMode('cover');
    setError(null);
    setCoveredId(null);
    setCoverId(null);
    setOtherId(null);
    setSwapA(null);
    setSwapB(null);
    coverMutation.reset();
    swapMutation.reset();
    onClose();
  };

  const submitCover = async () => {
    if (!own || !away || !coverBy) return;
    setError(null);
    try {
      await coverMutation.mutateAsync({
        householdId,
        taskId,
        assignmentId: own.id,
        coveredUserId: away,
        coverUserId: coverBy,
      });
      close();
    } catch (err) {
      setError(toUserMessage(err));
    }
  };

  const submitSwap = async () => {
    if (!own || !other || !swapPersonA || !swapPersonB) return;
    setError(null);
    try {
      await swapMutation.mutateAsync({
        householdId,
        taskId,
        assignmentA: own.id,
        userA: swapPersonA,
        assignmentB: other.id,
        userB: swapPersonB,
      });
      close();
    } catch (err) {
      setError(toUserMessage(err));
    }
  };

  const problem = rowsError ?? notice;

  let body: React.ReactNode;
  if (materialize.isLoading || assignmentsQuery.isLoading) {
    body = <ListSkeleton count={3} />;
  } else if (!own && problem) {
    body = (
      <EmptyState
        variant="compact"
        icon={CalendarOff}
        title="Couldn't load today's rota"
        message={`${problem} Nothing has been changed.`}
        actionLabel="Close"
        onAction={close}
      />
    );
  } else if (!own) {
    body = (
      <EmptyState
        variant="compact"
        icon={CalendarOff}
        title="Nothing to move today"
        message={`"${title}" has no pending occurrence on this date — it is either already done or not scheduled. Once it is recorded, undo it first and it becomes movable again.`}
        actionLabel="Close"
        onAction={close}
      />
    );
  } else if (mode === 'cover' && candidates.length === 0) {
    body = (
      <EmptyState
        variant="compact"
        icon={UserRound}
        title="Nobody left to cover"
        message="Every member of this flat is already responsible for this occurrence."
        actionLabel="Close"
        onAction={close}
      />
    );
  } else {
    body = (
      <View className="gap-4">
        {/* What is on offer */}
        <View className="flex-row items-center gap-3 rounded-2xl bg-surface-sunken p-3.5 dark:bg-dsurface-sunken">
          <View className="flex-1">
            <AppText variant="subheading" numberOfLines={1}>
              {title}
            </AppText>
            <Muted className="text-2xs">
              {scheduleType === 'fixed_weekly' ? 'Weekly occurrence' : 'Shared daily task'}
            </Muted>
          </View>
          <Badge tone="neutral">{date}</Badge>
        </View>

        <Segmented
          options={[
            { value: 'cover', label: 'Cover for someone' },
            { value: 'swap', label: 'Swap with a task' },
          ]}
          value={mode}
          onChange={setMode}
        />

        {mode === 'cover' ? (
          <View className="gap-4">
            <Picker
              question="Who can't make it?"
              hint="They stop being responsible for this one occurrence only."
              options={own.assignees.map((id) => ({ id, label: nameOf(id) }))}
              value={away}
              onChange={setCoveredId}
              members={members}
            />
            <Picker
              question="Who takes over?"
              hint={
                away
                  ? `${nameOf(away)} does "${title}" another day instead — this is not a swap.`
                  : ''
              }
              options={candidates.map((c) => ({ id: c.user_id, label: c.profile.full_name }))}
              value={coverBy}
              onChange={setCoverId}
              members={members}
            />
            <Muted className="text-2xs">
              The flat is told in the activity feed, and the change is recorded in the task’s
              history.
            </Muted>
          </View>
        ) : (
          <View className="gap-4">
            {others.length === 0 ? (
              <EmptyState
                variant="compact"
                icon={ArrowLeftRight}
                title="No other task due today"
                message="A swap needs two pending occurrences, so add or schedule another chore for today."
                actionLabel="Close"
                onAction={close}
              />
            ) : (
              <>
                <Picker
                  question="Swap with which task?"
                  hint="Both occurrences must still be pending."
                  options={others.map((a) => ({
                    id: a.id,
                    label: `${a.task?.title ?? 'Task'} · ${a.assigned_date}`,
                  }))}
                  value={other?.id ?? null}
                  onChange={setOtherId}
                />
                <Picker
                  question={`From "${title}" — who?`}
                  options={own.assignees.map((id) => ({ id, label: nameOf(id) }))}
                  value={swapPersonA}
                  onChange={setSwapA}
                  members={members}
                />
                <Picker
                  question={`From "${other?.task?.title ?? 'the other task'}" — who?`}
                  options={(other?.assignees ?? []).map((id) => ({
                    id,
                    label: nameOf(id),
                  }))}
                  value={swapPersonB}
                  onChange={setSwapB}
                  members={members}
                />
                <Muted className="text-2xs">
                  Nobody ends up doing two jobs: each person moves to the other occurrence.
                </Muted>
              </>
            )}
          </View>
        )}

        {error ? (
          <View className="rounded-xl bg-danger/10 px-3.5 py-3">
            <AppText variant="caption" className="text-danger" accessibilityRole="alert">
              {error}
            </AppText>
          </View>
        ) : null}
      </View>
    );
  }

  const canSubmit =
    !busy &&
    !!own &&
    (mode === 'cover'
      ? !!away && !!coverBy
      : !!other && !!swapPersonA && !!swapPersonB && others.length > 0);

  return (
    <Sheet
      visible={visible}
      onClose={close}
      title="Reassign an occurrence"
      footer={
        <Button
          size="lg"
          fullWidth
          loading={busy}
          disabled={!canSubmit}
          onPress={() => void (mode === 'cover' ? submitCover() : submitSwap())}
        >
          {mode === 'cover'
            ? coverBy
              ? `${nameOf(coverBy)} covers it`
              : 'Pick who covers'
            : swapPersonA && swapPersonB
              ? `Swap ${nameOf(swapPersonA)} and ${nameOf(swapPersonB)}`
              : 'Pick two people'}
        </Button>
      }
    >
      {body}
    </Sheet>
  );
}

/** A single-choice list of flatmates (or occurrences). */
function Picker({
  question,
  hint,
  options,
  value,
  onChange,
  members,
}: {
  question: string;
  hint?: string;
  options: { id: string; label: string }[];
  value: string | null;
  onChange: (id: string) => void;
  members?: Member[];
}) {
  if (options.length === 0) return null;

  return (
    <View className="gap-2">
      <AppText variant="label" className="text-surface-muted dark:text-dsurface-muted">
        {question}
      </AppText>
      <View className="flex-row flex-wrap gap-2">
        {options.map((option) => {
          const active = option.id === value;
          const member = members?.find((m) => m.user_id === option.id);
          return (
            <Pressable
              key={option.id}
              onPress={() => onChange(option.id)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              className={cn(
                'flex-row items-center gap-2 rounded-pill border px-3 py-2 active:opacity-90',
                active
                  ? 'border-primary-500 bg-primary-50 dark:bg-primary-950'
                  : 'border-surface-border bg-surface-raised dark:border-dsurface-border dark:bg-dsurface-raised',
              )}
            >
              {member ? (
                <Avatar
                  name={member.profile.full_name}
                  uri={member.profile.avatar_url}
                  size={22}
                />
              ) : null}
              <AppText
                variant="caption"
                className={active ? 'font-bold text-primary-700 dark:text-primary-300' : ''}
              >
                {option.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      {hint ? <Muted className="text-2xs">{hint}</Muted> : null}
    </View>
  );
}
