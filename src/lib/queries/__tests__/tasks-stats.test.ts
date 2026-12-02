import { normalizeStats } from '@/lib/queries/tasks';

/**
 * The Stats tab crashed with `Invalid ISO date: undefined` when the payload
 * carried a key the renderer does not read (`date` instead of `day`) or a
 * `null` column. `normalizeStats` sits between the RPC and the screen: it
 * either returns a payload the screen is guaranteed to survive, or `null`
 * (which the screen turns into an error state instead of a red screen).
 */

const FALLBACK = { from: '2026-11-01', to: '2026-11-30', today: '2026-11-30' };

const realPayload = {
  range: { from: '2026-11-01', to: '2026-11-30', today: '2026-11-30' },
  totals: { completions: 12, today: 2, due_today: 3, overdue: 1, this_week: 12, this_month: 40 },
  by_member: [
    { user_id: '11111111-1111-1111-1111-111111111111', name: 'Ankit', led: 7, participations: 9, fair_share: 6.5, share_pct: 58.3 },
  ],
  by_task: [
    { task_id: 'task-1', title: 'Dishes', completions: 8, last_date: '2026-11-30', last_by: 'Ankit' },
  ],
  trend: [
    { day: '2026-11-29', completions: 3 },
    { day: '2026-11-30', completions: 4 },
  ],
};

describe('normalizeStats', () => {
  it('passes a real household_stats payload through unchanged', () => {
    const stats = normalizeStats(realPayload, FALLBACK);
    expect(stats).not.toBeNull();
    expect(stats!.totals.completions).toBe(12);
    expect(stats!.by_member[0]!.name).toBe('Ankit');
    expect(stats!.by_member[0]!.led).toBe(7);
    expect(stats!.by_member[0]!.participations).toBe(9);
    expect(stats!.trend).toHaveLength(2);
    expect(stats!.range.from).toBe('2026-11-01');
  });

  it('drops trend rows whose day is unusable instead of throwing later', () => {
    const stats = normalizeStats(
      {
        ...realPayload,
        trend: [
          { day: '2026-11-30', completions: 4 },
          { day: null, completions: 1 }, // would crash formatDayLabel
          { completions: 2 }, // old payload shape used `date`
          { day: 'not-a-date', completions: 3 },
        ],
      },
      FALLBACK,
    );

    expect(stats).not.toBeNull();
    expect(stats!.trend).toEqual([{ day: '2026-11-30', completions: 4 }]);
  });

  it('returns null when totals are missing so the screen shows an error', () => {
    expect(normalizeStats({ ...realPayload, totals: undefined }, FALLBACK)).toBeNull();
    expect(normalizeStats({ totals: { completions: 'many' } }, FALLBACK)).toBeNull();
    expect(normalizeStats(null, FALLBACK)).toBeNull();
    expect(normalizeStats('boom', FALLBACK)).toBeNull();
  });

  it('returns null when the section arrays are missing', () => {
    expect(normalizeStats({ totals: realPayload.totals }, FALLBACK)).toBeNull();
    expect(normalizeStats({ ...realPayload, by_member: null }, FALLBACK)).toBeNull();
  });

  it('coerces rows the screen would otherwise read blind', () => {
    const stats = normalizeStats(
      {
        ...realPayload,
        range: undefined, // an older function had no range block
        by_member: [{ user_id: 'u1', name: '', led: null, share_pct: null, fair_share: null }],
        by_task: [{ task_id: 't1', title: 'Bin', completions: null }],
      },
      FALLBACK,
    );

    expect(stats).not.toBeNull();
    expect(stats!.by_member[0]).toMatchObject({
      name: 'Someone',
      led: 0,
      participations: 0,
      share_pct: 0,
    });
    expect(stats!.by_task).toHaveLength(0);
    // a missing server range falls back to the range we asked for
    expect(stats!.range).toEqual(FALLBACK);
  });
});
