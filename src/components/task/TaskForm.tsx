import { zodResolver } from '@hookform/resolvers/zod';
import { Calendar, Check, Clock, Repeat, Users } from 'lucide-react-native';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Pressable, Switch, View } from 'react-native';

import { AppText, Muted } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { DatePicker } from '@/components/ui/DatePicker';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { cn } from '@/components/ui/cn';
import { CATEGORIES, WEEKDAYS_LONG, type Member, type ScheduleType, type WeekdayIndex } from '@/types/domain';
import { defaultTaskForm, taskFormSchema, type TaskFormValues } from '@/lib/validation/task';
import { formatTime24, todayIn } from '@/lib/scheduling';

/**
 * The create/edit task form.
 *
 * Shared by both screens so a task is entered exactly the same way whether
 * it is new or being edited. Validation is the Zod schema in
 * `src/lib/validation/task.ts` — the same rules the database re-checks.
 *
 * Schedule-specific rules:
 *   fixed_weekly  → one or more members per chosen weekday
 *   daily_shared  → one or more members, every day
 *   rotation      → two or more members, order = selection order
 *   on_demand     → nobody required
 */

const SCHEDULE_OPTIONS: { type: ScheduleType; title: string; blurb: string }[] = [
  {
    type: 'fixed_weekly',
    title: 'Fixed weekly',
    blurb: 'The same crew every chosen weekday — like the lunch rota.',
  },
  {
    type: 'daily_shared',
    title: 'Daily shared',
    blurb: 'Everyone listed is responsible every single day.',
  },
  {
    type: 'rotation',
    title: 'Rotation',
    blurb: 'Turn passes on only after it is actually done.',
  },
  {
    type: 'on_demand',
    title: 'On demand',
    blurb: 'No schedule — anyone can do it whenever it comes up.',
  },
];

const REMINDER_TIMES = ['07:00', '08:00', '09:00', '18:00', '20:00', '21:00'];

export function TaskForm({
  members,
  householdTimezone,
  initialValues,
  submitLabel = 'Save task',
  submitting = false,
  onSubmit,
  onDelete,
}: {
  members: Member[];
  householdTimezone: string;
  initialValues?: Partial<TaskFormValues>;
  submitLabel?: string;
  submitting?: boolean;
  onSubmit: (values: TaskFormValues) => void | Promise<void>;
  onDelete?: () => void;
}) {
  const today = todayIn(householdTimezone);
  const [datePicker, setDatePicker] = useState<null | 'start' | 'end'>(null);
  const [weekdayPicker, setWeekdayPicker] = useState<WeekdayIndex | null>(null);

  const {
    control,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<TaskFormValues>({
    resolver: zodResolver(taskFormSchema),
    defaultValues: { ...defaultTaskForm(today), ...initialValues },
    mode: 'onBlur',
  });

  const scheduleType = watch('schedule_type');
  const memberIds = watch('memberIds') ?? [];
  const weeklyDays = watch('weeklyDays') ?? [];
  const startDate = watch('start_date');
  const endDate = watch('end_date') ?? '';
  const reminderEnabled = watch('reminder_enabled');

  const toggleMember = (userId: string) => {
    const next = memberIds.includes(userId)
      ? memberIds.filter((id) => id !== userId)
      : [...memberIds, userId];
    setValue('memberIds', next, { shouldDirty: true, shouldValidate: true });
  };

  /** Adds or removes one flatmate from a weekday. Several people can share
   *  a day, so the sheet stays open until they tap Done. */
  const toggleWeekdayMember = (weekday: WeekdayIndex, userId: string) => {
    const current = weeklyDays.find((d) => d.weekday === weekday)?.memberIds ?? [];
    const forDay = current.includes(userId)
      ? current.filter((id) => id !== userId)
      : [...current, userId];

    const others = weeklyDays.filter((d) => d.weekday !== weekday);
    const next = forDay.length > 0 ? [...others, { weekday, memberIds: forDay }] : others;
    next.sort((a, b) => a.weekday - b.weekday);
    setValue('weeklyDays', next, { shouldDirty: true, shouldValidate: true });
  };

  const clearWeekday = (weekday: WeekdayIndex) => {
    const next = weeklyDays.filter((d) => d.weekday !== weekday);
    setValue('weeklyDays', next, { shouldDirty: true, shouldValidate: true });
    setWeekdayPicker(null);
  };

  const memberName = (userId: string) =>
    members.find((m) => m.user_id === userId)?.profile.full_name ?? 'Unknown';

  return (
    <View className="gap-6">
      {/* ── Basics ─────────────────────────────────────────────── */}
      <View className="gap-4">
        <Controller
          control={control}
          name="title"
          render={({ field: { onChange, onBlur, value } }) => (
            <Input
              label="Task name"
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              error={errors.title?.message}
              placeholder="e.g. Take out the trash"
              maxLength={80}
              autoFocus={!initialValues?.title}
            />
          )}
        />

        <Controller
          control={control}
          name="description"
          render={({ field: { onChange, onBlur, value } }) => (
            <Input
              label="Description (optional)"
              value={value ?? ''}
              onChangeText={onChange}
              onBlur={onBlur}
              error={errors.description?.message}
              placeholder="Anything that helps people do it right"
              maxLength={500}
              multiline
              numberOfLines={3}
              className="h-20 text-start"
            />
          )}
        />

        {/* Category */}
        <View className="gap-2">
          <AppText variant="label" className="text-surface-muted dark:text-dsurface-muted">
            Category
          </AppText>
          <Controller
            control={control}
            name="category"
            render={({ field: { value, onChange } }) => (
              <View className="flex-row flex-wrap gap-2">
                {CATEGORIES.map((category) => {
                  const active = category.id === value;
                  return (
                    <Pressable
                      key={category.id}
                      onPress={() => onChange(category.id)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      className={cn(
                        'flex-row items-center gap-1.5 rounded-pill border px-3.5 py-2',
                        active
                          ? 'border-primary-500 bg-primary-50 dark:bg-primary-950'
                          : 'border-surface-border dark:border-dsurface-border bg-surface-raised dark:bg-dsurface-raised',
                      )}
                    >
                      {active ? <Check size={13} className="text-primary-600" /> : null}
                      <AppText
                        variant="caption"
                        className={active ? 'font-bold text-primary-700 dark:text-primary-300' : ''}
                      >
                        {category.label}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
            )}
          />
        </View>
      </View>

      {/* ── Schedule type ──────────────────────────────────────── */}
      <View className="gap-2">
        <AppText variant="label" className="text-surface-muted dark:text-dsurface-muted">
          How should it repeat?
        </AppText>
        <Controller
          control={control}
          name="schedule_type"
          render={({ field: { value, onChange } }) => (
            <View className="gap-2">
              {SCHEDULE_OPTIONS.map((option) => {
                const active = option.type === value;
                return (
                  <Pressable
                    key={option.type}
                    onPress={() => onChange(option.type)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    className={cn(
                      'flex-row items-start gap-3 rounded-2xl border p-3.5',
                      active
                        ? 'border-primary-500 bg-primary-50/70 dark:bg-primary-950/60'
                        : 'border-surface-border dark:border-dsurface-border bg-surface-raised dark:bg-dsurface-raised',
                    )}
                  >
                    <View
                      className={cn(
                        'mt-0.5 h-4 w-4 items-center justify-center rounded-full border-2',
                        active ? 'border-primary-600 bg-primary-600' : 'border-surface-muted',
                      )}
                    >
                      {active ? <View className="h-1.5 w-1.5 rounded-full bg-white" /> : null}
                    </View>
                    <View className="flex-1 gap-0.5">
                      <AppText variant="subheading" className="text-sm">
                        {option.title}
                      </AppText>
                      <Muted className="text-2xs leading-4">{option.blurb}</Muted>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        />
        {errors.weeklyDays ? (
          <AppText variant="caption" className="text-danger">
            {errors.weeklyDays.message as string}
          </AppText>
        ) : null}
        {errors.memberIds ? (
          <AppText variant="caption" className="text-danger">
            {errors.memberIds.message as string}
          </AppText>
        ) : null}
      </View>

      {/* ── Schedule-specific configuration ─────────────────────── */}
      {scheduleType === 'fixed_weekly' ? (
        <View className="gap-2">
          <View className="flex-row items-center gap-1.5">
            <Repeat size={14} className="text-surface-muted" />
            <AppText variant="label" className="text-surface-muted dark:text-dsurface-muted">
              Who does what, each day
            </AppText>
          </View>
          <View className="gap-1.5 rounded-2xl border border-surface-border dark:border-dsurface-border bg-surface-raised dark:bg-dsurface-raised p-2">
            {WEEKDAYS_LONG.map((label, index) => {
              const weekday = index as WeekdayIndex;
              const assigned = weeklyDays.find((d) => d.weekday === weekday);
              return (
                <Pressable
                  key={label}
                  onPress={() => setWeekdayPicker(weekday)}
                  accessibilityRole="button"
                  accessibilityLabel={`${label} assignment`}
                  className="flex-row items-center justify-between rounded-xl px-3 py-2.5 active:bg-surface-sunken dark:active:bg-dsurface-sunken"
                >
                  <AppText variant="body" className="font-medium">
                    {label}
                  </AppText>
                  <View className="flex-row items-center gap-2">
                    <AppText
                      variant="caption"
                      className={cn(
                        'font-semibold',
                        assigned
                          ? 'text-primary-700 dark:text-primary-300'
                          : 'text-surface-muted dark:text-dsurface-muted',
                      )}
                    >
                      {assigned
                        ? assigned.memberIds.map(memberName).join(', ')
                        : 'Not scheduled'}
                    </AppText>
                    <Calendar size={15} className="text-surface-muted" />
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {scheduleType === 'daily_shared' ||
      scheduleType === 'rotation' ||
      scheduleType === 'on_demand' ? (
        <View className="gap-2">
          <View className="flex-row items-center gap-1.5">
            <Users size={14} className="text-surface-muted" />
            <AppText variant="label" className="text-surface-muted dark:text-dsurface-muted">
              {scheduleType === 'rotation'
                ? 'Rotation order (tap in order)'
                : scheduleType === 'on_demand'
                  ? 'Usually done by (optional)'
                  : 'Responsible members'}
            </AppText>
          </View>

          <View className="flex-row flex-wrap gap-2">
            {members.map((member) => {
              const index = memberIds.indexOf(member.user_id);
              const active = index >= 0;
              return (
                <Pressable
                  key={member.user_id}
                  onPress={() => toggleMember(member.user_id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  className={cn(
                    'flex-row items-center gap-2 rounded-pill border px-3 py-2',
                    active
                      ? 'border-primary-500 bg-primary-50 dark:bg-primary-950'
                      : 'border-surface-border dark:border-dsurface-border bg-surface-raised dark:bg-dsurface-raised',
                  )}
                >
                  {scheduleType === 'rotation' && active ? (
                    <View className="h-5 w-5 items-center justify-center rounded-full bg-primary-600">
                      <AppText variant="caption" className="font-bold text-white">
                        {index + 1}
                      </AppText>
                    </View>
                  ) : null}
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

          {scheduleType === 'rotation' ? (
            <Muted className="text-2xs">
              The order you tap them in is the order the turn passes. You can change it later.
            </Muted>
          ) : null}
        </View>
      ) : null}

      {/* ── Dates ──────────────────────────────────────────────── */}
      <View className="gap-2">
        <AppText variant="label" className="text-surface-muted dark:text-dsurface-muted">
          Dates
        </AppText>
        <View className="flex-row gap-2.5">
          <Pressable
            onPress={() => setDatePicker('start')}
            className="flex-1 flex-row items-center justify-between rounded-xl border border-surface-border dark:border-dsurface-border bg-surface-raised dark:bg-dsurface-raised px-3.5 py-3 active:opacity-80"
          >
            <View>
              <Muted className="text-2xs">Starts</Muted>
              <AppText variant="body" className="font-semibold">
                {startDate}
              </AppText>
            </View>
            <Calendar size={16} className="text-surface-muted" />
          </Pressable>

          <Pressable
            onPress={() => setDatePicker('end')}
            className="flex-1 flex-row items-center justify-between rounded-xl border border-surface-border dark:border-dsurface-border bg-surface-raised dark:bg-dsurface-raised px-3.5 py-3 active:opacity-80"
          >
            <View>
              <Muted className="text-2xs">Ends (optional)</Muted>
              <AppText
                variant="body"
                className={cn('font-semibold', !endDate && 'text-surface-muted dark:text-dsurface-muted')}
              >
                {endDate || 'No end'}
              </AppText>
            </View>
            <Calendar size={16} className="text-surface-muted" />
          </Pressable>
        </View>
        {errors.end_date ? (
          <AppText variant="caption" className="text-danger">
            {errors.end_date.message}
          </AppText>
        ) : null}
      </View>

      {/* ── Reminder ───────────────────────────────────────────── */}
      <View className="gap-2">
        <View className="flex-row items-center justify-between rounded-2xl border border-surface-border dark:border-dsurface-border bg-surface-raised dark:bg-dsurface-raised px-3.5 py-3">
          <View className="flex-row items-center gap-2">
            <Clock size={16} className="text-surface-muted" />
            <View>
              <AppText variant="body" className="font-semibold">
                Daily reminder
              </AppText>
              <Muted className="text-2xs">A gentle nudge, never a spam</Muted>
            </View>
          </View>
          <Controller
            control={control}
            name="reminder_enabled"
            render={({ field: { value, onChange } }) => (
              <Switch
                value={value}
                onValueChange={onChange}
                trackColor={{ true: '#10b981', false: '#d6d3ce' }}
                accessibilityLabel="Enable daily reminder"
              />
            )}
          />
        </View>

        {reminderEnabled ? (
          <Controller
            control={control}
            name="reminder_time"
            render={({ field: { value, onChange } }) => (
              <View className="flex-row flex-wrap gap-2">
                {REMINDER_TIMES.map((time) => {
                  const active = time === value;
                  return (
                    <Pressable
                      key={time}
                      onPress={() => onChange(time)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      className={cn(
                        'rounded-pill border px-3.5 py-2',
                        active
                          ? 'border-primary-500 bg-primary-50 dark:bg-primary-950'
                          : 'border-surface-border dark:border-dsurface-border',
                      )}
                    >
                      <AppText
                        variant="caption"
                        className={active ? 'font-bold text-primary-700 dark:text-primary-300' : ''}
                      >
                        {formatTime24(time)}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
            )}
          />
        ) : null}
      </View>

      {/* ── Actions ────────────────────────────────────────────── */}
      <View className="gap-2.5 pt-1">
        <Button size="lg" fullWidth loading={submitting} onPress={() => void handleSubmit(onSubmit)()}>
          {submitLabel}
        </Button>
        {onDelete ? (
          <Button variant="danger" size="lg" fullWidth onPress={onDelete}>
            Delete task
          </Button>
        ) : null}
      </View>

      {/* ── Pickers ────────────────────────────────────────────── */}
      <Sheet
        visible={datePicker !== null}
        onClose={() => setDatePicker(null)}
        title={datePicker === 'start' ? 'Start date' : 'End date'}
      >
        <Controller
          control={control}
          name={datePicker === 'end' ? 'end_date' : 'start_date'}
          render={({ field: { value, onChange } }) => (
            <DatePicker
              value={value || null}
              onChange={(iso) => {
                onChange(iso);
                setDatePicker(null);
              }}
              today={today}
              min={datePicker === 'end' ? startDate : undefined}
            />
          )}
        />
        {datePicker === 'end' ? (
          <Button
            variant="ghost"
            size="sm"
            onPress={() => {
              setValue('end_date', '', { shouldDirty: true, shouldValidate: true });
              setDatePicker(null);
            }}
          >
            Clear end date
          </Button>
        ) : null}
      </Sheet>

      <Sheet
        visible={weekdayPicker !== null}
        onClose={() => setWeekdayPicker(null)}
        title={
          weekdayPicker !== null ? `${WEEKDAYS_LONG[weekdayPicker]} — who's responsible?` : ''
        }
        footer={
          weekdayPicker !== null ? (
            <Button size="lg" fullWidth onPress={() => setWeekdayPicker(null)}>
              Done
            </Button>
          ) : undefined
        }
      >
        <Muted className="text-2xs">
          Tap everyone who does it. One name is enough — pick two or more to share the day.
        </Muted>
        {members.map((member) => {
          const assigned =
            weekdayPicker !== null
              ? (weeklyDays.find((d) => d.weekday === weekdayPicker)?.memberIds ?? [])
              : [];
          const active = assigned.includes(member.user_id);
          return (
            <Pressable
              key={member.user_id}
              onPress={() =>
                weekdayPicker !== null && toggleWeekdayMember(weekdayPicker, member.user_id)
              }
              accessibilityRole="checkbox"
              accessibilityState={{ checked: active }}
              accessibilityLabel={member.profile.full_name}
              className={cn(
                'flex-row items-center justify-between rounded-xl border px-3.5 py-3',
                active
                  ? 'border-primary-500 bg-primary-50 dark:bg-primary-950'
                  : 'border-surface-border dark:border-dsurface-border bg-surface-raised dark:bg-dsurface-raised',
              )}
            >
              <AppText variant="body" className="font-medium">
                {member.profile.full_name}
              </AppText>
              {active ? <Check size={16} className="text-primary-600" /> : null}
            </Pressable>
          );
        })}
        {weekdayPicker !== null ? (
          <Button
            variant="ghost"
            size="sm"
            onPress={() => clearWeekday(weekdayPicker)}
          >
            Clear this day
          </Button>
        ) : null}
      </Sheet>
    </View>
  );
}
