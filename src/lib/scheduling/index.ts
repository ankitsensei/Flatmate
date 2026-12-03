/**
 * Date + scheduling helpers used by the UI.
 *
 * IMPORTANT: the database is the source of truth for scheduling. These
 * helpers only *display* data and run purely local checks (form validation,
 * "is it overdue?", fair-share maths) so the screen feels instant. They
 * deliberately mirror the SQL in `supabase/migrations/` — the matching tests
 * keep the two in step.
 *
 * All dates are ISO strings (`YYYY-MM-DD`) and are always interpreted in the
 * household timezone, exactly like the SQL engine does with
 * `(now() at time zone <tz>)::date`.
 */

import type { IsoDate, WeekdayIndex } from '@/types/domain';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDate(value: unknown): value is IsoDate {
  return typeof value === 'string' && ISO_DATE_RE.test(value);
}

/** Formats a Date as `YYYY-MM-DD` **in the given IANA timezone**. */
export function toIsoDate(date: Date, timeZone: string): IsoDate {
  // en-CA renders as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/** "Today" for a household. Falls back to UTC if the timezone is unusable. */
export function todayIn(timeZone: string, now: Date = new Date()): IsoDate {
  try {
    return toIsoDate(now, timeZone);
  } catch {
    return toIsoDate(now, 'UTC');
  }
}

/** Parses `YYYY-MM-DD` into a UTC midnight Date (safe for arithmetic). */
export function parseIsoDate(iso: IsoDate): Date {
  const m = ISO_DATE_RE.exec(iso);
  if (!m) throw new Error(`Invalid ISO date: ${iso}`);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

export function toIsoDateUTC(date: Date): IsoDate {
  const y = date.getUTCFullYear();
  const m = `${date.getUTCMonth() + 1}`.padStart(2, '0');
  const d = `${date.getUTCDate()}`.padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(iso: IsoDate, days: number): IsoDate {
  const d = parseIsoDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return toIsoDateUTC(d);
}

export function diffDays(a: IsoDate, b: IsoDate): number {
  return Math.round((parseIsoDate(a).getTime() - parseIsoDate(b).getTime()) / 86_400_000);
}

/** Day of week for an ISO date, Monday = 0. */
export function weekdayIndex(iso: IsoDate): WeekdayIndex {
  const day = parseIsoDate(iso).getUTCDay(); // 0 = Sunday
  return ((day + 6) % 7) as WeekdayIndex;
}

/** The 7 dates of the ISO week (Mon–Sun) containing `iso`. */
export function weekDates(iso: IsoDate): IsoDate[] {
  const start = addDays(iso, -weekdayIndex(iso));
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export function isOverdue(assignedDate: IsoDate, today: IsoDate): boolean {
  return assignedDate < today;
}

/** 1 = today, 2 = tomorrow, … negative = in the past. */
export function daysUntil(iso: IsoDate, today: IsoDate): number {
  return diffDays(iso, today);
}

// ── Presentation ─────────────────────────────────────────────────────────────

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function formatDateShort(iso: IsoDate): string {
  const d = parseIsoDate(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

export function formatDateFull(iso: IsoDate): string {
  const d = parseIsoDate(iso);
  return `${WEEKDAY_LONG[weekdayIndex(iso)]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function formatDayLabel(iso: IsoDate, today: IsoDate): string {
  const delta = daysUntil(iso, today);
  if (delta === 0) return 'Today';
  if (delta === 1) return 'Tomorrow';
  if (delta === -1) return 'Yesterday';
  if (delta > 1 && delta < 7) return `In ${delta} days`;
  if (delta < -1 && delta > -7) return `${Math.abs(delta)} days ago`;
  return formatDateShort(iso);
}

const WEEKDAY_LONG = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export function formatTime24(hhmm: string): string {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!m) return hhmm;
  let h = Number(m[1]);
  const min = m[2];
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${min} ${suffix}`;
}

/** "1:35 PM" style label from an ISO timestamp. */
export function formatClock(isoTimestamp: string): string {
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return '';
  let h = d.getHours();
  const min = `${d.getMinutes()}`.padStart(2, '0');
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${min} ${suffix}`;
}

/**
 * The wall-clock parts of an instant in a given timezone.
 *
 * Used for exact `performed_at` values: a flatmate in Kolkata picks
 * "2 Dec, 7:35 PM" and the database stores the matching UTC instant.
 */
function wallClockParts(
  instant: Date,
  timeZone: string,
): { date: IsoDate; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(instant);

  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '0';

  return {
    date: `${value('year')}-${value('month')}-${value('day')}`,
    hour: Number(value('hour')),
    minute: Number(value('minute')),
  };
}

/** How far `timeZone` is ahead of UTC at `instant`, in milliseconds. */
function zoneOffsetMs(instant: Date, timeZone: string): number {
  const clock = wallClockParts(instant, timeZone);
  const d = parseIsoDate(clock.date);
  const asUtc = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    clock.hour,
    clock.minute,
    instant.getUTCSeconds(),
  );
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * Converts a wall-clock date + `HH:mm` in `timeZone` to an ISO instant.
 *
 * Two passes handle DST boundaries: the first guess uses the offset at the
 * naive UTC time, the second corrects it with the offset at the resulting
 * instant. Invalid zones fall back to UTC, matching `todayIn`.
 */
export function zonedDateTimeToIso(
  isoDate: IsoDate,
  time: string,
  timeZone: string,
): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match) throw new Error(`Invalid time: ${time}`);

  const d = parseIsoDate(isoDate);
  const naive = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    Number(match[1]),
    Number(match[2]),
  );

  const zone = (() => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone }).format();
      return timeZone;
    } catch {
      return 'UTC';
    }
  })();

  const first = naive - zoneOffsetMs(new Date(naive), zone);
  const second = naive - zoneOffsetMs(new Date(first), zone);
  return new Date(second).toISOString();
}

/** Current wall-clock `HH:mm` in the given timezone. */
export function currentTimeIn(timeZone: string, now: Date = new Date()): string {
  try {
    const clock = wallClockParts(now, timeZone);
    return `${`${clock.hour}`.padStart(2, '0')}:${`${clock.minute}`.padStart(2, '0')}`;
  } catch {
    const clock = wallClockParts(now, 'UTC');
    return `${`${clock.hour}`.padStart(2, '0')}:${`${clock.minute}`.padStart(2, '0')}`;
  }
}

/** "1:35 PM" in the household's timezone, not the phone's. */
export function formatClockIn(isoTimestamp: string, timeZone: string): string {
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return '';
  try {
    const clock = wallClockParts(d, timeZone);
    const suffix = clock.hour >= 12 ? 'PM' : 'AM';
    const h = clock.hour % 12 || 12;
    return `${h}:${`${clock.minute}`.padStart(2, '0')} ${suffix}`;
  } catch {
    return formatClock(isoTimestamp);
  }
}

/** `formatActivityTime`, but computed in the flat's timezone. */
export function formatActivityTimeIn(
  isoTimestamp: string,
  today: IsoDate,
  timeZone: string,
): string {
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return '';
  let datePart: IsoDate;
  try {
    datePart = wallClockParts(d, timeZone).date;
  } catch {
    datePart = toIsoDateUTC(d);
  }
  const delta = daysUntil(datePart, today);
  const clock = formatClockIn(isoTimestamp, timeZone);
  if (delta === 0) return clock;
  if (delta === -1) return `Yesterday, ${clock}`;
  if (delta > -7 && delta < 0) return `${Math.abs(delta)} days ago, ${clock}`;
  return `${formatDateShort(datePart)}, ${clock}`;
}

/** "yesterday", "2 days ago", or a date — for activity feed rows. */
export function formatActivityTime(isoTimestamp: string, today: IsoDate): string {
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return '';
  const datePart = toIsoDateUTC(d);
  const delta = daysUntil(datePart, today);
  const clock = formatClock(isoTimestamp);
  if (delta === 0) return clock;
  if (delta === -1) return `Yesterday, ${clock}`;
  if (delta > -7 && delta < 0) return `${Math.abs(delta)} days ago, ${clock}`;
  return `${formatDateShort(datePart)}, ${clock}`;
}

// ── Rotation maths (mirrors the SQL engine) ──────────────────────────────────

/**
 * Wraps any index into `0 … memberCount-1`.
 * Handles negatives, overshoot and an empty order without ever indexing out
 * of range — the same safety the SQL engine gets from its CHECK constraint.
 */
export function normalizeRotationIndex(index: number, memberCount: number): number {
  if (memberCount <= 0) return 0;
  return ((index % memberCount) + memberCount) % memberCount;
}

/**
 * The index the rotation lands on after **one** completion.
 * Pure modulo so the order wraps around — identical to the SQL function.
 */
export function nextRotationIndex(currentIndex: number, memberCount: number): number {
  return normalizeRotationIndex(currentIndex + 1, memberCount);
}

/** Applies `skip`/`complete`/`reassign` locally for optimistic previews. */
export function rotationPreview(
  memberIds: string[],
  currentIndex: number,
  action: 'advance' | 'skip' | 'set',
  targetIndex?: number,
): { index: number; memberId: string | null } {
  if (memberIds.length === 0) return { index: 0, memberId: null };
  const count = memberIds.length;
  const index =
    action === 'set'
      ? normalizeRotationIndex(targetIndex ?? currentIndex, count)
      : // `skip` jumps over the current person: advance twice.
        nextRotationIndex(currentIndex + (action === 'skip' ? 1 : 0), count);
  return { index, memberId: memberIds[index] ?? null };
}

// ── Fair-share statistics (mirrors household_stats) ──────────────────────────

/**
 * A completion performed by N people is worth 1/N to each of them.
 *
 * A task done alone = 1.0. Done by two = 0.5 each. Done by four = 0.25 each.
 * This is what stops "Ankit did it with 3 friends" from counting as 4 whole
 * chores of contribution.
 */
export function fairShare(participantCount: number): number {
  if (participantCount <= 0) return 0;
  return 1 / participantCount;
}

/** Rounds a fair share for display without lying about small values. */
export function formatShare(value: number): string {
  if (value === 0) return '0';
  // Round to 2 decimals and stringify: 1 → "1", 0.5 → "0.5", 1/3 → "0.33".
  return String(Math.round(value * 100) / 100);
}

/** Percentage of the household total, safe when the total is 0. */
export function percentage(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 100);
}
