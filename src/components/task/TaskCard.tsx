import { router } from 'expo-router';
import { Check, ChevronRight, Undo2 } from '@/components/ui/icons';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Avatar } from '@/components/ui/Badge';
import { AppText } from '@/components/ui/Card';
import { CategoryIcon } from '@/components/ui/CategoryIcon';
import { cn } from '@/components/ui/cn';
import { CompleteSheet } from '@/components/task/CompleteSheet';
import { formatDayLabel } from '@/lib/scheduling';
import type { AssignmentStatus, Member, RotationState } from '@/types/domain';
import type { TaskWithSchedule } from '@/lib/queries/tasks';

/**
 * The task row used on the dashboard and the task list.
 *
 * A flat surface with a categorical tile, the chore name, the people and date
 * as micro metadata, and one action: complete / undo. Overdue rows switch the
 * hairline to red; completed rows to mint. Tapping the body opens details.
 */
export function TaskCard({
  task,
  status = 'pending',
  assignees = [],
  date,
  assignmentId = null,
  rotation,
  members,
  currentUserId,
  timezone = 'UTC',
  today,
  showDate = true,
  onCompleted,
  onUndo,
}: {
  task: TaskWithSchedule;
  status?: AssignmentStatus;
  assignees?: string[];
  date?: string;
  assignmentId?: string | null;
  rotation?: RotationState | null;
  members: Member[];
  currentUserId: string;
  /** Household timezone used by the completion date + time picker. */
  timezone?: string;
  today: string;
  showDate?: boolean;
  onCompleted?: () => void;
  onUndo?: () => void;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  // The sheet is only mounted after the row is opened for the first time.
  // Mounting one per card would create a hidden Modal, a NetInfo listener and
  // an offline-queue query for every chore on the screen.
  const [sheetMounted, setSheetMounted] = useState(false);
  // Bumped on every open so the sheet remounts with fresh state instead of
  // resetting itself inside an effect.
  const [sheetSession, setSheetSession] = useState(0);

  const done = status === 'completed';
  const skipped = status === 'skipped';
  const overdue = !done && !skipped && !!date && date < today;

  const assigneeMembers = assignees
    .map((id) => members.find((m) => m.user_id === id))
    .filter((m): m is Member => !!m);

  const rotationMember = rotation
    ? (members.find((m) => m.user_id === rotation.current_member_id) ?? null)
    : null;

  return (
    <>
      <Pressable
        onPress={() => router.push(`/task/${task.id}`)}
        accessibilityRole="button"
        accessibilityLabel={`${task.title}, ${done ? 'completed' : overdue ? 'overdue' : 'pending'}`}
        className={cn(
          'flex-row items-center gap-2.5 rounded-md border bg-surface px-3 py-2.5 active:opacity-80',
          done
            ? 'border-success/30'
            : overdue
              ? 'border-error/40'
              : 'border-border',
        )}
      >
        <CategoryIcon category={task.category} icon={task.icon} color={task.color} />

        <View className="flex-1 gap-0.5">
          <AppText
            variant="subheading"
            numberOfLines={1}
            className={cn(done && 'text-on-surface-variant line-through')}
          >
            {task.title}
          </AppText>

          <View className="flex-row flex-wrap items-center gap-x-2 gap-y-0.5">
            {assigneeMembers.length > 0 ? (
              <View className="flex-row items-center -space-x-1.5">
                {assigneeMembers.slice(0, 4).map((m) => (
                  <Avatar
                    key={m.user_id}
                    name={m.profile.full_name}
                    uri={m.profile.avatar_url}
                    size={18}
                  />
                ))}
              </View>
            ) : null}

            {rotationMember ? (
              <AppText variant="caption" className="text-on-surface-variant">
                Turn: {rotationMember.profile.full_name}
              </AppText>
            ) : null}

            {showDate && date ? (
              <AppText
                variant="caption"
                className={cn(
                  overdue ? 'font-label text-error' : 'text-on-surface-variant',
                )}
              >
                {overdue ? `Overdue · ${formatDayLabel(date, today)}` : formatDayLabel(date, today)}
              </AppText>
            ) : null}

            {task.schedule_type === 'on_demand' && !done ? (
              <AppText variant="caption" className="text-on-surface-variant">
                Anytime
              </AppText>
            ) : null}
          </View>
        </View>

        {done ? (
          <Pressable
            onPress={onUndo}
            accessibilityRole="button"
            accessibilityLabel={`Undo completion of ${task.title}`}
            hitSlop={8}
            className="h-9 w-9 items-center justify-center rounded-full border border-success/30 bg-success/10 active:opacity-70"
          >
            <Undo2 size={15} color="#4ADE80" />
          </Pressable>
        ) : (
          <Pressable
            onPress={() => {
              setSheetSession((n) => n + 1);
              setSheetMounted(true);
              setSheetOpen(true);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Mark ${task.title} as done`}
            hitSlop={8}
            className={cn(
              'h-9 w-9 items-center justify-center rounded-full border active:opacity-70',
              skipped
                ? 'border-border bg-surface-alt'
                : 'border-primary/40 bg-primary/10',
            )}
          >
            <Check
              size={16}
              color={skipped ? '#A1A1AA' : '#F7A5A5'}
              strokeWidth={2.6}
            />
          </Pressable>
        )}

        <ChevronRight size={13} color="#52525B" />
      </Pressable>

      {/* Completion sheet: the only place a completion is ever recorded. */}
      {sheetMounted ? (
        <CompleteSheet
          key={sheetSession}
          visible={sheetOpen}
          onClose={() => setSheetOpen(false)}
          householdId={task.household_id}
          taskId={task.id}
          assignmentId={assignmentId}
          completionDate={date ?? null}
          title={task.title}
          category={task.category}
          icon={task.icon}
          color={task.color}
          scheduleType={task.schedule_type}
          members={members}
          currentUserId={currentUserId}
          timezone={timezone}
          rotationMemberId={rotation?.current_member_id ?? null}
          assignedTo={assignees}
          onCompleted={onCompleted}
        />
      ) : null}
    </>
  );
}
