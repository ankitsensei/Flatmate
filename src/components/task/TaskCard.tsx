import { router } from 'expo-router';
import { Check, ChevronRight, Undo2 } from 'lucide-react-native';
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
 * Shows, at a glance: what it is, who it is for, whether it is done, and the
 * one action that matters (complete / undo). Tapping the body opens details.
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
  today: string;
  showDate?: boolean;
  onCompleted?: () => void;
  onUndo?: () => void;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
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
          'flex-row items-center gap-3 rounded-card border p-3.5 active:opacity-90',
          'bg-surface-raised dark:bg-dsurface-raised',
          done
            ? 'border-success/40'
            : overdue
              ? 'border-danger/50'
              : 'border-surface-border/70 dark:border-dsurface-border',
        )}
      >
        <CategoryIcon category={task.category} icon={task.icon} color={task.color} size={19} />

        <View className="flex-1 gap-1">
          <AppText
            variant="subheading"
            numberOfLines={1}
            className={cn(done && 'text-surface-muted dark:text-dsurface-muted line-through')}
          >
            {task.title}
          </AppText>

          <View className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
            {assigneeMembers.length > 0 ? (
              <View className="flex-row items-center -space-x-1.5">
                {assigneeMembers.slice(0, 4).map((m) => (
                  <Avatar
                    key={m.user_id}
                    name={m.profile.full_name}
                    uri={m.profile.avatar_url}
                    size={20}
                    className="border border-surface-raised dark:border-dsurface-raised"
                  />
                ))}
              </View>
            ) : null}

            {rotationMember ? (
              <AppText variant="caption" className="text-surface-muted dark:text-dsurface-muted">
                Turn: {rotationMember.profile.full_name}
              </AppText>
            ) : null}

            {showDate && date ? (
              <AppText
                variant="caption"
                className={cn(
                  overdue ? 'font-bold text-danger' : 'text-surface-muted dark:text-dsurface-muted',
                )}
              >
                {overdue ? `Overdue · ${formatDayLabel(date, today)}` : formatDayLabel(date, today)}
              </AppText>
            ) : null}

            {task.schedule_type === 'on_demand' && !done ? (
              <AppText variant="caption" className="text-surface-muted dark:text-dsurface-muted">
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
            className="h-10 w-10 items-center justify-center rounded-full bg-success/10 active:opacity-70"
          >
            <Undo2 size={18} className="text-success" />
          </Pressable>
        ) : (
          <Pressable
            onPress={() => {
              setSheetSession((n) => n + 1);
              setSheetOpen(true);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Mark ${task.title} as done`}
            hitSlop={8}
            className={cn(
              'h-10 w-10 items-center justify-center rounded-full border-2 active:opacity-70',
              skipped
                ? 'border-surface-border dark:border-dsurface-border'
                : 'border-primary-500 bg-primary-50 dark:bg-primary-950',
            )}
          >
            <Check size={19} className="text-primary-600 dark:text-primary-400" strokeWidth={2.6} />
          </Pressable>
        )}

        <ChevronRight size={16} className="text-surface-muted" />
      </Pressable>

      {/* Completion sheet: the only place a completion is ever recorded. */}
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
        rotationMemberId={rotation?.current_member_id ?? null}
        assignedTo={assignees}
        onCompleted={onCompleted}
      />
    </>
  );
}
