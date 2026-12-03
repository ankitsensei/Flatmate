import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Calendar, Check, ChevronLeft, ChevronRight, Clock } from '@/components/ui/icons';

import { AppText, Muted } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';
import {
  addDays,
  currentTimeIn,
  formatDateFull,
  formatDayLabel,
  formatTime24,
  parseIsoDate,
  toIsoDateUTC,
  WEEKDAY_SHORT,
} from '@/lib/scheduling';
import type { IsoDate } from '@/types/domain';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** How far back a completion may be logged (matches complete_task). */
export const MAX_COMPLETION_AGE_DAYS = 365;

/**
 * "When was it done?" — an inline date + time picker for the completion
 * sheet.
 *
 * Built from the same primitives as the rest of the app instead of pulling in
 * a native picker dependency: a month grid for the date (today back one year)
 * and explicit steppers for the time. Both are plain Pressables, so the whole
 * flow is reachable to screen readers and testable in Jest.
 */
export function PerformedAtPicker({
  date,
  time,
  today,
  timezone,
  onChange,
}: {
  date: IsoDate;
  time: string;
  today: IsoDate;
  timezone: string;
  onChange: (next: { date: IsoDate; time: string }) => void;
}) {
  const [panel, setPanel] = useState<'date' | 'time' | null>(null);
  const minDate = addDays(today, -MAX_COMPLETION_AGE_DAYS);

  const setDate = (next: IsoDate) => {
    onChange({ date: next, time });
    setPanel(null);
  };

  const setTime = (next: string) => onChange({ date, time: next });

  return (
    <View className="gap-2">
      <View className="flex-row items-center gap-1.5">
        <Clock size={13} color="#A1A1AA" />
        <AppText variant="label" className="text-on-surface-variant">
          When was it done?
        </AppText>
      </View>

      <View className="flex-row gap-2">
        <Pressable
          onPress={() => setPanel((p) => (p === 'date' ? null : 'date'))}
          accessibilityRole="button"
          accessibilityLabel="Change completion date"
          accessibilityState={{ expanded: panel === 'date' }}
          className={cn(
            'flex-1 flex-row items-center gap-2 rounded-lg border px-3 py-2.5 active:opacity-80',
            panel === 'date'
              ? 'border-primary/50 bg-primary/10'
              : 'border-border bg-surface',
          )}
        >
          <Calendar size={15} color="#A1A1AA" />
          <View className="flex-1">
            <AppText variant="caption" numberOfLines={1}>
              {formatDayLabel(date, today)}
            </AppText>
            <Muted className="text-2xs" numberOfLines={1}>
              {formatDateFull(date)}
            </Muted>
          </View>
        </Pressable>

        <Pressable
          onPress={() => setPanel((p) => (p === 'time' ? null : 'time'))}
          accessibilityRole="button"
          accessibilityLabel="Change completion time"
          accessibilityState={{ expanded: panel === 'time' }}
          className={cn(
            'flex-row items-center gap-2 rounded-lg border px-3 py-2.5 active:opacity-80',
            panel === 'time'
              ? 'border-primary/50 bg-primary/10'
              : 'border-border bg-surface',
          )}
        >
          <Clock size={15} color="#A1A1AA" />
          <AppText variant="mono">{formatTime24(time)}</AppText>
        </Pressable>
      </View>

      {panel === 'date' ? (
        <MonthGrid
          date={date}
          today={today}
          minDate={minDate}
          onSelect={setDate}
        />
      ) : null}

      {panel === 'time' ? (
        <TimeStepper
          time={time}
          onChange={setTime}
          onNow={() =>
            onChange({ date: today, time: currentTimeIn(timezone) })
          }
        />
      ) : null}

      <Muted className="text-2xs">
        Log it for any day in the last year. Today is preselected when you open a
        current chore.
      </Muted>
    </View>
  );
}

function MonthGrid({
  date,
  today,
  minDate,
  onSelect,
}: {
  date: IsoDate;
  today: IsoDate;
  minDate: IsoDate;
  onSelect: (date: IsoDate) => void;
}) {
  const [view, setView] = useState(() => firstOfMonth(date));
  const parsed = parseIsoDate(view);
  const year = parsed.getUTCFullYear();
  const month = parsed.getUTCMonth();

  // Monday-first grid, matching `weekdayIndex`.
  const firstWeekday = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells: (IsoDate | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) =>
      toIsoDateUTC(new Date(Date.UTC(year, month, index + 1))),
    ),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const weeks: (IsoDate | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

  const canGoBack = view > firstOfMonth(minDate);
  const canGoForward = view < firstOfMonth(today);

  const shiftMonth = (delta: number) => {
    const next = new Date(Date.UTC(year, month + delta, 1));
    setView(toIsoDateUTC(next));
  };

  return (
    <View className="gap-2 rounded-lg border border-border bg-surface-alt p-3">
      <View className="flex-row items-center gap-2">
        <Pressable
          onPress={() => shiftMonth(-1)}
          disabled={!canGoBack}
          accessibilityRole="button"
          accessibilityLabel="Previous month"
          accessibilityState={{ disabled: !canGoBack }}
          hitSlop={8}
          className={cn(
            'h-8 w-8 items-center justify-center rounded-full border border-border',
            canGoBack ? 'bg-surface active:opacity-70' : 'bg-surface opacity-30',
          )}
        >
          <ChevronLeft size={15} color="#FAFAFA" />
        </Pressable>

        <AppText variant="subheading" className="flex-1 text-center">
          {MONTHS[month]} {year}
        </AppText>

        <Pressable
          onPress={() => shiftMonth(1)}
          disabled={!canGoForward}
          accessibilityRole="button"
          accessibilityLabel="Next month"
          accessibilityState={{ disabled: !canGoForward }}
          hitSlop={8}
          className={cn(
            'h-8 w-8 items-center justify-center rounded-full border border-border',
            canGoForward ? 'bg-surface active:opacity-70' : 'bg-surface opacity-30',
          )}
        >
          <ChevronRight size={15} color="#FAFAFA" />
        </Pressable>
      </View>

      <View className="flex-row">
        {WEEKDAY_SHORT.map((day) => (
          <View key={day} className="flex-1 items-center py-1">
            <Muted className="text-2xs">{day.slice(0, 2)}</Muted>
          </View>
        ))}
      </View>

      {weeks.map((week, weekIndex) => (
        <View key={weekIndex} className="flex-row">
          {week.map((day, dayIndex) => {
            if (!day) return <View key={`blank-${dayIndex}`} className="flex-1" />;

            const selected = day === date;
            const isToday = day === today;
            const disabled = day > today || day < minDate;

            return (
              <View key={day} className="flex-1 items-center py-0.5">
                <Pressable
                  onPress={() => onSelect(day)}
                  disabled={disabled}
                  accessibilityRole="button"
                  accessibilityLabel={formatDateFull(day)}
                  accessibilityState={{ selected, disabled }}
                  className={cn(
                    'h-9 w-9 items-center justify-center rounded-full border',
                    selected
                      ? 'border-primary bg-primary/20'
                      : isToday
                        ? 'border-accent/40 bg-accent/10'
                        : 'border-transparent',
                    disabled ? 'opacity-25' : 'active:opacity-70',
                  )}
                >
                  {selected ? (
                    <Check size={13} color="#F7A5A5" />
                  ) : (
                    <AppText
                      variant="caption"
                      className={cn(
                        isToday && 'font-label text-accent',
                        !isToday && !disabled && 'text-on-surface',
                      )}
                    >
                      {parseIsoDate(day).getUTCDate()}
                    </AppText>
                  )}
                </Pressable>
              </View>
            );
          })}
        </View>
      ))}

      <View className="flex-row justify-center gap-2 pt-1">
        <Pressable
          onPress={() => onSelect(today)}
          accessibilityRole="button"
          accessibilityLabel="Pick today"
          className="rounded-full border border-border bg-surface px-3 py-1.5 active:opacity-70"
        >
          <AppText variant="label" className="text-on-surface-variant">
            Today
          </AppText>
        </Pressable>
        <Pressable
          onPress={() => onSelect(addDays(today, -1))}
          accessibilityRole="button"
          accessibilityLabel="Pick yesterday"
          className="rounded-full border border-border bg-surface px-3 py-1.5 active:opacity-70"
        >
          <AppText variant="label" className="text-on-surface-variant">
            Yesterday
          </AppText>
        </Pressable>
      </View>
    </View>
  );
}

function TimeStepper({
  time,
  onChange,
  onNow,
}: {
  time: string;
  onChange: (time: string) => void;
  onNow: () => void;
}) {
  const [hour24, minute] = time.split(':').map(Number) as [number, number];
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 || 12;

  const setHour12 = (next: number) => {
    const wrapped = ((next - 1 + 12) % 12) + 1;
    const base = wrapped % 12;
    const nextHour = suffix === 'PM' ? base + 12 : base;
    onChange(formatParts(nextHour, minute));
  };

  const setMinute = (next: number) => {
    onChange(formatParts(hour24, (next + 60) % 60));
  };

  const setSuffix = (next: 'AM' | 'PM') => {
    const base = hour12 % 12;
    onChange(formatParts(next === 'PM' ? base + 12 : base, minute));
  };

  return (
    <View className="gap-3 rounded-lg border border-border bg-surface-alt p-3">
      <View className="flex-row items-center justify-center gap-3">
        <Stepper
          label="hour"
          value={String(hour12)}
          onDecrease={() => setHour12(hour12 - 1)}
          onIncrease={() => setHour12(hour12 + 1)}
        />

        <AppText variant="heading" className="text-on-surface-variant">
          :
        </AppText>

        <Stepper
          label="minute"
          value={`${minute}`.padStart(2, '0')}
          onDecrease={() => setMinute(minute - 1)}
          onIncrease={() => setMinute(minute + 1)}
        />

        <View className="flex-row overflow-hidden rounded-full border border-border">
          {(['AM', 'PM'] as const).map((option) => {
            const active = suffix === option;
            return (
              <Pressable
                key={option}
                onPress={() => setSuffix(option)}
                accessibilityRole="button"
                accessibilityLabel={option}
                accessibilityState={{ selected: active }}
                className={cn(
                  'px-2.5 py-1.5',
                  active ? 'bg-secondary' : 'bg-surface active:opacity-70',
                )}
              >
                <AppText
                  variant="label"
                  className={active ? 'text-[#0F0F11]' : 'text-on-surface-variant'}
                >
                  {option}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      </View>

      <Pressable
        onPress={onNow}
        accessibilityRole="button"
        accessibilityLabel="Use the current date and time"
        className="items-center rounded-full border border-border bg-surface py-1.5 active:opacity-70"
      >
        <AppText variant="label" className="text-primary">
          Now
        </AppText>
      </Pressable>
    </View>
  );
}

function Stepper({
  label,
  value,
  onDecrease,
  onIncrease,
}: {
  label: string;
  value: string;
  onDecrease: () => void;
  onIncrease: () => void;
}) {
  return (
    <View className="flex-row items-center gap-1">
      <Pressable
        onPress={onDecrease}
        accessibilityRole="button"
        accessibilityLabel={`Decrease ${label}`}
        hitSlop={6}
        className="h-8 w-8 items-center justify-center rounded-full border border-border bg-surface active:opacity-70"
      >
        <AppText variant="subheading" className="text-on-surface-variant">
          −
        </AppText>
      </Pressable>

      <AppText variant="heading" className="w-9 text-center font-mono">
        {value}
      </AppText>

      <Pressable
        onPress={onIncrease}
        accessibilityRole="button"
        accessibilityLabel={`Increase ${label}`}
        hitSlop={6}
        className="h-8 w-8 items-center justify-center rounded-full border border-border bg-surface active:opacity-70"
      >
        <AppText variant="subheading" className="text-on-surface-variant">
          +
        </AppText>
      </Pressable>
    </View>
  );
}

function firstOfMonth(iso: IsoDate): IsoDate {
  return `${iso.slice(0, 7)}-01`;
}

function formatParts(hour24: number, minute: number): string {
  return `${`${hour24}`.padStart(2, '0')}:${`${minute}`.padStart(2, '0')}`;
}
