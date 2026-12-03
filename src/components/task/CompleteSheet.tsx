import { useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Check, User, Users } from '@/components/ui/icons';

import { AppText, Muted } from '@/components/ui/Card';
import { Avatar, Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { CategoryIcon } from '@/components/ui/CategoryIcon';
import { Input } from '@/components/ui/Input';
import { PerformedAtPicker } from '@/components/task/PerformedAtPicker';
import { Sheet } from '@/components/ui/Sheet';
import { cn } from '@/components/ui/cn';
import { useCompleteTask } from '@/lib/queries/tasks';
import { useOfflineQueue, newIdempotencyKey, enqueueCompletion } from '@/lib/offline/queue';
import {
  currentTimeIn,
  formatDateShort,
  isIsoDate,
  todayIn,
  zonedDateTimeToIso,
} from '@/lib/scheduling';
import { isOfflineError, toUserMessage } from '@/lib/supabase/errors';
import type { Member, ScheduleType } from '@/types/domain';

/**
 * The "who actually did it?" sheet.
 *
 * This is where the three roles the product distinguishes come together:
 *   assigned to  → whoever the schedule says (shown for context)
 *   completed by → the person tapping the button (who submitted it)
 *   performed by → who actually did the work (defaults to the submitter)
 *   contributed  → anyone who helped (optional, multi-select)
 *
 * If the phone is offline the completion is queued with an idempotency key
 * generated **once**, and the UI says "waiting to sync" instead of pretending
 * the server confirmed it.
 */
export function CompleteSheet({
  visible,
  onClose,
  householdId,
  taskId,
  assignmentId,
  completionDate,
  title,
  category,
  icon,
  color,
  scheduleType,
  members,
  currentUserId,
  timezone = 'UTC',
  /** For rotations: whose turn it is (defaults the "who did it" choice). */
  rotationMemberId,
  assignedTo,
  onCompleted,
}: {
  visible: boolean;
  onClose: () => void;
  householdId: string;
  taskId: string;
  assignmentId: string | null;
  completionDate: string | null;
  title: string;
  category: Parameters<typeof CategoryIcon>[0]['category'];
  icon?: string | null;
  color?: string | null;
  scheduleType: ScheduleType;
  members: Member[];
  currentUserId: string;
  /** Household timezone; the picked date + time are interpreted here. */
  timezone?: string;
  rotationMemberId?: string | null;
  assignedTo?: string[];
  onCompleted?: () => void;
}) {
  const completeMutation = useCompleteTask();
  const { refresh } = useOfflineQueue();

  // "Shared daily" chores belong to a group, so everyone on today's
  // assignment is presumed to have taken part. The list is a multi-select:
  // tap to add or remove people, and clearing it is allowed (the person
  // confirming then gets the credit).
  const isShared = scheduleType === 'daily_shared';

  const defaultPerformer = rotationMemberId ?? currentUserId;
  const [performedBy, setPerformedBy] = useState(defaultPerformer);
  const [helpers, setHelpers] = useState<string[]>([]);
  // Only members still in the flat can be picked; a stale assignment id
  // (someone left) must not make the chip list and the payload disagree.
  const assignedMemberIds = isShared
    ? (assignedTo ?? []).filter((id) =>
        members.some((member) => member.user_id === id),
      )
    : [];
  const [sharedDoers, setSharedDoers] = useState<string[]>(() =>
    assignedMemberIds.length > 0 ? assignedMemberIds : [currentUserId],
  );
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [queued, setQueued] = useState(false);

  // When the chore was actually done. Past occurrences default to their
  // scheduled day at noon (a neutral estimate the user can correct); today's
  // defaults to the current clock time.
  const today = todayIn(timezone);
  const initialDate =
    completionDate && isIsoDate(completionDate) && completionDate <= today
      ? completionDate
      : today;
  const [performedDate, setPerformedDate] = useState(initialDate);
  const [performedTime, setPerformedTime] = useState(
    initialDate === today ? currentTimeIn(timezone) : '12:00',
  );

  // Generate the idempotency key ONCE per sheet session. Retries and double
  // taps reuse it, so the database can recognise a repeat.
  const idempotencyKey = useRef(newIdempotencyKey());

  const toggleHelper = (userId: string) => {
    setHelpers((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  };

  const toggleSharedDoer = (userId: string) => {
    setSharedDoers((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  };

  // The database records one performer plus any number of contributors, and
  // `household_stats` splits the point fairly between all of them. For a
  // shared task that means: prefer the person tapping (if they took part),
  // otherwise the first person selected; everyone else becomes a contributor.
  const performer = isShared
    ? sharedDoers.includes(currentUserId)
      ? currentUserId
      : (sharedDoers[0] ?? currentUserId)
    : performedBy;
  const contributedBy = isShared
    ? sharedDoers.filter((id) => id !== performer)
    : helpers;

  const submit = async () => {
    setError(null);

    const performedAt = zonedDateTimeToIso(performedDate, performedTime, timezone);
    if (new Date(performedAt).getTime() > Date.now() + 5 * 60 * 1000) {
      setError('The time you picked is in the future.');
      return;
    }

    // An assignment belongs to exactly one date. If the flatmate moved the
    // completion to a different day, let the database find (or create) the
    // assignment for that day instead of closing the wrong occurrence.
    const effectiveAssignmentId =
      assignmentId && completionDate && completionDate === performedDate
        ? assignmentId
        : null;

    const input = {
      householdId,
      taskId,
      assignmentId: effectiveAssignmentId,
      completionDate: performedDate,
      performedAt,
      performedBy: performer,
      contributedBy,
      notes: notes.trim() ? notes.trim() : null,
      idempotencyKey: idempotencyKey.current,
    };

    try {
      const result = await completeMutation.mutateAsync(input);

      if (result?.duplicate) {
        setError('This was already marked done.');
        return;
      }
      onCompleted?.();
      onClose();
    } catch (err) {
      // Offline → queue it and say so honestly.
      if (isOfflineError(err)) {
        await enqueueCompletion(input, idempotencyKey.current);
        setQueued(true);
        return;
      }
      setError(toUserMessage(err));
    }
  };

  const submitQueued = async () => {
    const result = await refresh();
    if (result.sent > 0) {
      onCompleted?.();
      onClose();
    } else {
      setError('Still offline — your completion is saved on this phone and will sync later.');
    }
  };

  const assignedNames = (assignedTo ?? [])
    .map((id) => members.find((m) => m.user_id === id)?.profile.full_name)
    .filter(Boolean);

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Mark as done"
      footer={
        queued ? (
          <View className="gap-2">
            <View className="flex-row items-center justify-center gap-2 rounded-md border border-accent/25 bg-accent/10 px-3 py-2.5">
              <AppText variant="caption" className="text-accent">
                Waiting for connection — not synced yet
              </AppText>
            </View>
            <Button variant="success" size="lg" fullWidth onPress={() => void submitQueued()}>
              Try to sync now
            </Button>
          </View>
        ) : (
          <Button
            variant="success"
            size="lg"
            fullWidth
            loading={completeMutation.isPending}
            onPress={() => void submit()}
          >
            Confirm completion
          </Button>
        )
      }
    >
      <View className="flex-row items-center gap-3 rounded-lg border border-border bg-surface-alt p-3.5">
        <CategoryIcon category={category} icon={icon} color={color} />
        <View className="flex-1">
          <AppText variant="subheading" numberOfLines={1}>
            {title}
          </AppText>
          <Muted className="text-2xs">
            {scheduleType === 'rotation' ? 'Rotational task' : 'Shared responsibility'}
          </Muted>
        </View>
        <Badge tone="primary">{formatDateShort(performedDate)}</Badge>
      </View>

      <PerformedAtPicker
        date={performedDate}
        time={performedTime}
        today={today}
        timezone={timezone}
        onChange={({ date, time }) => {
          setPerformedDate(date);
          setPerformedTime(time);
        }}
      />

      {assignedNames.length > 0 ? (
        <View className="flex-row flex-wrap items-center gap-1.5">
          <AppText variant="label" className="text-on-surface-variant">
            Assigned to
          </AppText>
          {assignedNames.map((name) => (
            <Badge key={name} tone="neutral">
              {name}
            </Badge>
          ))}
        </View>
      ) : null}

      {/* Who actually did it */}
      <View className="gap-2">
        <View className="flex-row items-center gap-1.5">
          {isShared ? (
            <Users size={13} color="#A1A1AA" />
          ) : (
            <User size={13} color="#A1A1AA" />
          )}
          <AppText variant="label" className="text-on-surface-variant">
            {isShared ? 'Who did it? (optional)' : 'Who did it?'}
          </AppText>
        </View>
        <View className="flex-row flex-wrap gap-2">
          {members.map((member) => {
            const active = isShared
              ? sharedDoers.includes(member.user_id)
              : member.user_id === performedBy;
            return (
              <Pressable
                key={member.user_id}
                onPress={() =>
                  isShared ? toggleSharedDoer(member.user_id) : setPerformedBy(member.user_id)
                }
                accessibilityRole={isShared ? 'checkbox' : 'button'}
                accessibilityState={isShared ? { checked: active } : { selected: active }}
                className={cn(
                  'flex-row items-center gap-2 rounded-full border px-3 py-2 active:opacity-80',
                  active
                    ? 'border-primary/50 bg-primary/15'
                    : 'border-border bg-surface',
                )}
              >
                {isShared && active ? <Check size={13} color="#F7A5A5" /> : null}
                <Avatar name={member.profile.full_name} uri={member.profile.avatar_url} size={22} />
                <AppText
                  variant="caption"
                  className={active ? 'font-label text-primary' : 'text-on-surface-variant'}
                >
                  {member.profile.full_name}
                </AppText>
              </Pressable>
            );
          })}
        </View>
        {isShared ? (
          <Muted className="text-2xs">
            {assignedMemberIds.length > 0
              ? "Everyone on today's assignment is selected by default."
              : 'The person confirming is selected by default.'}{' '}
            Tap to add or remove people — everyone selected shares the credit. Leave it
            empty to credit whoever confirms.
          </Muted>
        ) : null}
      </View>

      {/* Who helped (shared tasks already list everyone above) */}
      {!isShared ? (
        <View className="gap-2">
          <View className="flex-row items-center gap-1.5">
            <Users size={13} color="#A1A1AA" />
            <AppText variant="label" className="text-on-surface-variant">
              Who helped? (optional)
            </AppText>
          </View>
          <View className="flex-row flex-wrap gap-2">
            {members
              .filter((m) => m.user_id !== performedBy)
              .map((member) => {
                const active = helpers.includes(member.user_id);
                return (
                  <Pressable
                    key={member.user_id}
                    onPress={() => toggleHelper(member.user_id)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: active }}
                    className={cn(
                      'flex-row items-center gap-2 rounded-full border px-3 py-2 active:opacity-80',
                      active
                        ? 'border-success/50 bg-success/10'
                        : 'border-border bg-surface',
                    )}
                  >
                    {active ? <Check size={13} color="#4ADE80" /> : null}
                    <AppText
                      variant="caption"
                      className={active ? 'font-label text-success' : 'text-on-surface-variant'}
                    >
                      {member.profile.full_name}
                    </AppText>
                  </Pressable>
                );
              })}
          </View>
          <Muted className="text-2xs">
            Shared chores are split fairly between everyone who took part.
          </Muted>
        </View>
      ) : null}

      <Input
        label="Note (optional)"
        value={notes}
        onChangeText={setNotes}
        placeholder="Anything worth remembering?"
        maxLength={300}
        multiline
        containerClassName="mt-1"
      />

      {error ? (
        <View className="rounded-md border border-error/25 bg-error/10 px-3.5 py-3">
          <AppText variant="caption" className="text-error" accessibilityRole="alert">
            {error}
          </AppText>
        </View>
      ) : null}
    </Sheet>
  );
}
