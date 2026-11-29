import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Check, User, Users } from 'lucide-react-native';

import { AppText, Muted } from '@/components/ui/Card';
import { Avatar, Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { CategoryIcon } from '@/components/ui/CategoryIcon';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { useCompleteTask } from '@/lib/queries/tasks';
import { useOfflineQueue, newIdempotencyKey, enqueueCompletion } from '@/lib/offline/queue';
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
  rotationMemberId?: string | null;
  assignedTo?: string[];
  onCompleted?: () => void;
}) {
  const completeMutation = useCompleteTask();
  const { isOnline, refresh } = useOfflineQueue();

  const defaultPerformer = rotationMemberId ?? currentUserId;
  const [performedBy, setPerformedBy] = useState(defaultPerformer);
  const [helpers, setHelpers] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [queued, setQueued] = useState(false);

  // Generate the idempotency key ONCE per sheet session. Retries and double
  // taps reuse it, so the database can recognise a repeat.
  const idempotencyKey = useRef(newIdempotencyKey());

  useEffect(() => {
    if (!visible) return;
    setPerformedBy(rotationMemberId ?? currentUserId);
    setHelpers([]);
    setNotes('');
    setError(null);
    setQueued(false);
    completeMutation.reset();
    idempotencyKey.current = newIdempotencyKey();
  }, [visible, rotationMemberId, currentUserId, completeMutation]);

  const toggleHelper = (userId: string) => {
    setHelpers((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  };

  const submit = async () => {
    setError(null);

    const input = {
      householdId,
      taskId,
      assignmentId,
      completionDate,
      performedBy,
      contributedBy: helpers,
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

  const performer = members.find((m) => m.user_id === performedBy);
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
            <View className="flex-row items-center justify-center gap-2 rounded-xl bg-warning/10 px-3 py-2.5">
              <AppText variant="caption" className="text-warning">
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
      <View className="flex-row items-center gap-3 rounded-2xl bg-surface-sunken dark:bg-dsurface-sunken p-3.5">
        <CategoryIcon category={category} icon={icon} color={color} size={18} />
        <View className="flex-1">
          <AppText variant="subheading" numberOfLines={1}>
            {title}
          </AppText>
          <Muted className="text-2xs">
            {scheduleType === 'rotation' ? 'Rotational task' : 'Shared responsibility'}
          </Muted>
        </View>
        <Badge tone="primary">{completionDate ?? 'Today'}</Badge>
      </View>

      {assignedNames.length > 0 ? (
        <View className="flex-row flex-wrap items-center gap-1.5">
          <AppText variant="caption" className="text-surface-muted dark:text-dsurface-muted">
            Assigned to:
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
          <User size={14} className="text-surface-muted" />
          <AppText variant="label" className="text-surface-muted dark:text-dsurface-muted">
            Who did it?
          </AppText>
        </View>
        <View className="flex-row flex-wrap gap-2">
          {members.map((member) => {
            const active = member.user_id === performedBy;
            return (
              <Pressable
                key={member.user_id}
                onPress={() => setPerformedBy(member.user_id)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                className={`flex-row items-center gap-2 rounded-pill border px-3 py-2 ${
                  active
                    ? 'border-primary-500 bg-primary-50 dark:bg-primary-950'
                    : 'border-surface-border dark:border-dsurface-border bg-surface-raised dark:bg-dsurface-raised'
                }`}
              >
                <Avatar name={member.profile.full_name} uri={member.profile.avatar_url} size={22} />
                <AppText
                  variant="caption"
                  className={active ? 'font-bold text-primary-700 dark:text-primary-300' : ''}
                >
                  {member.profile.full_name}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Who helped */}
      <View className="gap-2">
        <View className="flex-row items-center gap-1.5">
          <Users size={14} className="text-surface-muted" />
          <AppText variant="label" className="text-surface-muted dark:text-dsurface-muted">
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
                  className={`flex-row items-center gap-2 rounded-pill border px-3 py-2 ${
                    active
                      ? 'border-success bg-success/10'
                      : 'border-surface-border dark:border-dsurface-border bg-surface-raised dark:bg-dsurface-raised'
                  }`}
                >
                  {active ? <Check size={13} className="text-success" /> : null}
                  <AppText variant="caption" className={active ? 'font-semibold text-success' : ''}>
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
        <View className="rounded-xl bg-danger/10 px-3.5 py-3">
          <AppText variant="caption" className="text-danger" accessibilityRole="alert">
            {error}
          </AppText>
        </View>
      ) : null}
    </Sheet>
  );
}
