import type { ScheduleType, WeekdayIndex } from '@/types/domain';
import type { TaskFormValues } from '@/lib/validation/task';

/**
 * Converts between the form's friendly shape and the JSONB `config` the
 * database engine reads.
 *
 * Two conventions meet here, so they are isolated in this one file:
 *
 *  - The app numbers weekdays **Monday = 0 … Sunday = 6** (human friendly).
 *  - PostgreSQL's `extract(isodow)`/`extract(dow)` for the schedule engine
 *    uses **Sunday = 0 … Saturday = 6**.
 *
 * `toSqlDow` / `fromSqlDow` are the only places that translation happens.
 * The mapping is covered by unit tests so a mistake here cannot silently
 * shift a whole rota by one day.
 */

/** App weekday (Mon=0) → PostgreSQL `extract(dow)` (Sun=0). */
export function toSqlDow(weekday: WeekdayIndex): number {
  return (weekday + 1) % 7;
}

/** PostgreSQL `extract(dow)` (Sun=0) → app weekday (Mon=0). */
export function fromSqlDow(dow: number): WeekdayIndex {
  return ((dow + 6) % 7) as WeekdayIndex;
}

/**
 * Builds the `p_config` argument for `save_task`.
 * The returned object is sent straight to Postgres as JSONB.
 */
export function buildScheduleConfig(values: TaskFormValues): Record<string, unknown> {
  switch (values.schedule_type as ScheduleType) {
    case 'fixed_weekly': {
      const days = [...values.weeklyDays].sort((a, b) => a.weekday - b.weekday);
      const weekdayAssignees: Record<string, string[]> = {};
      for (const day of days) {
        // Several people can share one weekday — the engine takes the whole
        // array (see `assignment_assignees`).
        weekdayAssignees[toSqlDow(day.weekday)] = day.memberIds;
      }
      return {
        // Which weekdays this rota covers (SQL dow convention).
        weekdays: days.map((d) => toSqlDow(d.weekday)),
        // Who is responsible on each of those weekdays.
        weekdayAssignees,
        // A flat pool of everyone involved (used for display + fallback).
        memberIds: Array.from(new Set(days.flatMap((d) => d.memberIds))),
      };
    }

    case 'daily_shared':
    case 'rotation':
      // Order matters for rotation — it IS the turn order.
      return { memberIds: values.memberIds };

    case 'on_demand':
    default:
      return values.memberIds.length > 0 ? { memberIds: values.memberIds } : {};
  }
}

/**
 * Reads a stored `config` back into form values (used when editing).
 * Never throws: a malformed or missing config yields sensible empty values.
 */
export function parseScheduleConfig(
  scheduleType: ScheduleType,
  config: Record<string, unknown> | null | undefined,
): { memberIds: string[]; weeklyDays: { weekday: WeekdayIndex; memberIds: string[] }[] } {
  const raw = config ?? {};

  const memberIds = Array.isArray(raw.memberIds)
    ? (raw.memberIds as unknown[]).filter((v): v is string => typeof v === 'string')
    : [];

  if (scheduleType !== 'fixed_weekly') {
    return { memberIds, weeklyDays: [] };
  }

  const weeklyDays: { weekday: WeekdayIndex; memberIds: string[] }[] = [];

  const assignees = raw.weekdayAssignees;
  if (assignees && typeof assignees === 'object' && !Array.isArray(assignees)) {
    for (const [key, value] of Object.entries(assignees as Record<string, unknown>)) {
      const dow = Number(key);
      if (!Number.isInteger(dow) || dow < 0 || dow > 6) continue;

      const ids = Array.isArray(value)
        ? value.filter((v): v is string => typeof v === 'string')
        : typeof value === 'string'
          ? [value]
          : [];

      if (ids.length > 0) weeklyDays.push({ weekday: fromSqlDow(dow), memberIds: ids });
    }
  }

  // Fallback: older rows may only carry `weekdays` + a shared pool.
  if (weeklyDays.length === 0 && Array.isArray(raw.weekdays) && memberIds.length > 0) {
    for (const dow of raw.weekdays) {
      if (typeof dow !== 'number' || dow < 0 || dow > 6) continue;
      weeklyDays.push({
        weekday: fromSqlDow(dow),
        memberIds: [memberIds[weeklyDays.length % memberIds.length]!],
      });
    }
  }

  weeklyDays.sort((a, b) => a.weekday - b.weekday);
  return { memberIds, weeklyDays };
}
