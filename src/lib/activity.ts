import { formatDayLabel, toIsoDate } from '@/lib/scheduling';
import type { IsoDate } from '@/types/domain';

/**
 * Presentation helpers for the activity feed.
 *
 * Kept free of React and Supabase so the grouping rules can be unit-tested
 * directly — date boundaries are exactly the kind of logic that silently
 * breaks across timezones.
 */

export type FeedItem = {
  id: string;
  created_at: string;
};

export type DayGroup<T extends FeedItem> = {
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
): DayGroup<T>[] {
  const groups: DayGroup<T>[] = [];
  const indexByDate = new Map<string, number>();

  for (const item of items) {
    const date = toIsoDate(new Date(item.created_at), timeZone);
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
