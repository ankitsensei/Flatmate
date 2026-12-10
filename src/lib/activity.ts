import { formatDayLabel, toIsoDate } from '@/lib/scheduling';
import type { IsoDate } from '@/types/domain';

/**
 * Presentation helpers for the activity feed.
 *
 * Kept free of React and Supabase so the grouping rules can be unit-tested
 * directly — date boundaries are exactly the kind of logic that silently
 * breaks across timezones.
 */

type FeedItem = {
  id: string;
  created_at: string;
};

/**
 * Who did the chore and who tapped the completion button.
 *
 * The database stores both: `performed_by` is the flatmate who actually did
 * the work, `completed_by` is the account that submitted the sheet. They
 * differ whenever someone marks a chore done on another flatmate's behalf,
 * which is exactly the case the activity feed needs to make visible.
 */
export type ActivityActors = {
  performer: string | null;
  checkedBy: string | null;
};

export function activityActors(
  item: { action: string; payload?: Record<string, unknown> },
  nameFor: (userId: string) => string | undefined,
): ActivityActors | null {
  if (item.action !== 'task_completed') return null;

  const performedBy = item.payload?.performed_by;
  const completedBy = item.payload?.completed_by;

  return {
    performer:
      typeof performedBy === 'string' ? (nameFor(performedBy) ?? null) : null,
    checkedBy:
      typeof completedBy === 'string' ? (nameFor(completedBy) ?? null) : null,
  };
}

export type ActivityTextSegment = {
  text: string;
  /** True when the segment is a flatmate's name and should get a chip. */
  name: boolean;
};

/**
 * Splits the leading actor names off an activity summary so they can be
 * highlighted separately.
 *
 * Completion summaries begin with the people who did the chore
 * ("Adarsh & Anmol completed …"); every other action gets the actor prefixed
 * by the screen. Only the leading names are split, so a task title that
 * happens to contain a flatmate's name stays plain text.
 */
export function splitActorNames(text: string, names: string[]): ActivityTextSegment[] {
  const candidates = Array.from(new Set(names.filter((name) => name.trim().length > 0))).sort(
    (a, b) => b.length - a.length,
  );
  if (candidates.length === 0) return [{ text, name: false }];

  const matchName = (value: string): string | null => {
    for (const candidate of candidates) {
      if (!value.startsWith(candidate)) continue;
      const next = value.charAt(candidate.length);
      if (next === '' || /\s|,|&/.test(next)) return candidate;
    }
    return null;
  };

  let name = matchName(text);
  if (!name) return [{ text, name: false }];

  const segments: ActivityTextSegment[] = [];
  let rest = text;

  while (name) {
    segments.push({ text: name, name: true });
    rest = rest.slice(name.length);

    const separator = rest.match(/^(\s*(?:,|&|\band\b)\s*)/);
    if (!separator) break;

    const afterSeparator = rest.slice(separator[1].length);
    const nextName = matchName(afterSeparator);
    if (!nextName) break;

    segments.push({ text: separator[1], name: false });
    rest = afterSeparator;
    name = nextName;
  }

  if (rest) segments.push({ text: rest, name: false });
  return segments;
}

/**
 * When the feed row happened, from the flat's point of view.
 *
 * A completion logged today for a chore done last Friday carries the real
 * `performed_at` in its payload; show that instead of the moment the button
 * was tapped. Older rows (and every other action) fall back to `created_at`.
 */
export function activityTimestamp(item: {
  action: string;
  created_at: string;
  payload?: Record<string, unknown>;
}): string {
  if (item.action === 'task_completed') {
    const performedAt = item.payload?.performed_at;
    if (typeof performedAt === 'string') return performedAt;
  }
  return item.created_at;
}

type DayGroup<T extends FeedItem> = {
  /** "Today", "Yesterday", "3 days ago" or a date. */
  label: string;
  /** ISO date (household timezone) the group's items fall on. */
  date: IsoDate;
  items: T[];
};

/**
 * Groups feed items into calendar days using the household's timezone,
 * newest day first. Items are expected newest-first (the query order) and
 * keep that order inside each group.
 */
export function groupActivityByDay<T extends FeedItem>(
  items: T[],
  today: IsoDate,
  timeZone: string,
  /** Override the timestamp used for grouping (e.g. performed_at). */
  getTimestamp: (item: T) => string = (item) => item.created_at,
): DayGroup<T>[] {
  const groups: DayGroup<T>[] = [];
  const indexByDate = new Map<string, number>();

  for (const item of items) {
    const date = toIsoDate(new Date(getTimestamp(item)), timeZone);
    const existing = indexByDate.get(date);
    if (existing === undefined) {
      indexByDate.set(date, groups.length);
      groups.push({ label: formatDayLabel(date, today), date, items: [item] });
    } else {
      groups[existing]!.items.push(item);
    }
  }

  return groups;
}
