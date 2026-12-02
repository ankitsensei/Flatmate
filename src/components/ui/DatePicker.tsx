import { ChevronLeft, ChevronRight } from '@/components/ui/icons';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { AppText, Muted } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';
import { WEEKDAY_SHORT, addDays, toIsoDateUTC, weekdayIndex } from '@/lib/scheduling';
import type { IsoDate } from '@/types/domain';

const MONTHS_LONG = [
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

/**
 * Calendar date picker.
 *
 * Written by hand instead of pulling in a native date-picker library:
 *  - no extra native module, so it works in Expo Go and on the web
 *  - full control over the design
 *  - dates are handled as ISO strings the same way the database does
 */
export function DatePicker({
  value,
  onChange,
  min,
  max,
  today,
}: {
  value: IsoDate | null;
  onChange: (date: IsoDate) => void;
  /** Earliest selectable date (inclusive). */
  min?: IsoDate;
  /** Latest selectable date (inclusive). */
  max?: IsoDate;
  today: IsoDate;
}) {
  const initial = value ?? today;
  const [cursor, setCursor] = useState<IsoDate>(initial.slice(0, 7) + '-01');

  const year = Number(cursor.slice(0, 4));
  const month = Number(cursor.slice(5, 7)); // 1-12

  const days = useMemo(() => buildMonth(year, month), [year, month]);

  const shiftMonth = (delta: number) => {
    const next = new Date(Date.UTC(year, month - 1 + delta, 1));
    setCursor(toIsoDateUTC(next));
  };

  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between">
        <Pressable
          onPress={() => shiftMonth(-1)}
          accessibilityLabel="Previous month"
          hitSlop={10}
          className="h-9 w-9 items-center justify-center rounded-full border border-border bg-surface active:opacity-70"
        >
          <ChevronLeft size={16} color="#FAFAFA" />
        </Pressable>

        <AppText variant="heading">
          {MONTHS_LONG[month - 1]} {year}
        </AppText>

        <Pressable
          onPress={() => shiftMonth(1)}
          accessibilityLabel="Next month"
          hitSlop={10}
          className="h-9 w-9 items-center justify-center rounded-full border border-border bg-surface active:opacity-70"
        >
          <ChevronRight size={16} color="#FAFAFA" />
        </Pressable>
      </View>

      <View className="flex-row">
        {WEEKDAY_SHORT.map((day) => (
          <View key={day} className="flex-1 items-center py-1">
            <AppText variant="label" className="text-on-surface-variant">
              {day.slice(0, 2)}
            </AppText>
          </View>
        ))}
      </View>

      <View className="flex-row flex-wrap">
        {days.map((iso) => {
          const disabled = (min && iso < min) || (max && iso > max);
          const selected = iso === value;
          const isToday = iso === today;

          return (
            <Pressable
              key={iso}
              disabled={!!disabled}
              onPress={() => onChange(iso)}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled: !!disabled }}
              accessibilityLabel={iso}
              className={cn(
                'h-11 w-[14.28%] items-center justify-center rounded-md',
                disabled && 'opacity-30',
                selected && 'bg-primary',
                !selected && isToday && 'border border-primary/60',
              )}
            >
              <AppText
                variant="mono"
                className={cn(
                  'text-sm',
                  selected
                    ? 'text-[#1A1A1C]'
                    : isToday
                      ? 'text-primary'
                      : 'text-on-surface',
                )}
              >
                {Number(iso.slice(8, 10))}
              </AppText>
            </Pressable>
          );
        })}
      </View>

      <View className="flex-row items-center justify-between">
        <Muted className="text-2xs">
          {min ? `Earliest: ${min}` : 'No earliest date'}
        </Muted>
        <Pressable
          onPress={() => onChange(today)}
          accessibilityRole="button"
          className="rounded-full border border-border bg-surface px-3 py-1.5 active:opacity-70"
        >
          <AppText variant="label" className="text-primary">
            Today
          </AppText>
        </Pressable>
      </View>
    </View>
  );
}

/** The 6–7 weeks needed to render a whole month, Monday first. */
function buildMonth(year: number, month: number): IsoDate[] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const startOffset = weekdayIndex(toIsoDateUTC(first));
  const start = addDays(toIsoDateUTC(first), -startOffset);

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

  return Array.from({ length: totalCells }, (_, i) => addDays(start, i));
}
