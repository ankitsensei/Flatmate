import { activityActors, groupActivityByDay } from '@/lib/activity';

/**
 * Day grouping drives the whole activity feed layout, so the timezone
 * boundary rules are pinned here (household tz = Asia/Kolkata, UTC+5:30).
 */
describe('groupActivityByDay', () => {
  const tz = 'Asia/Kolkata';

  it('groups items by calendar day in the household timezone', () => {
    // The interesting case: 18:00 UTC is still the 10th in UTC, but
    // 2026-01-10T19:00Z is already 00:30 on the 11th in IST (+5:30), so it
    // must group with the 11th — the household's day, not UTC's.
    const items = [
      { id: 'a', created_at: '2026-01-11T03:30:00.000Z' }, // 11th 09:00 IST
      { id: 'b', created_at: '2026-01-10T19:00:00.000Z' }, // 11th 00:30 IST
      { id: 'c', created_at: '2026-01-10T12:00:00.000Z' }, // 10th 17:30 IST
    ];

    const groups = groupActivityByDay(items, '2026-01-11', tz);

    expect(groups).toHaveLength(2);
    expect(groups[0]!.date).toBe('2026-01-11');
    expect(groups[0]!.items.map((i) => i.id)).toEqual(['a', 'b']);
    expect(groups[1]!.date).toBe('2026-01-10');
    expect(groups[1]!.items.map((i) => i.id)).toEqual(['c']);
  });

  it('labels Today, Yesterday and older days', () => {
    const items = [
      { id: 'now', created_at: '2026-01-11T06:00:00.000Z' },
      { id: 'yest', created_at: '2026-01-10T06:00:00.000Z' },
      { id: 'old', created_at: '2026-01-05T06:00:00.000Z' },
    ];

    const groups = groupActivityByDay(items, '2026-01-11', tz);

    // Within a week formatDayLabel prefers the relative label.
    expect(groups.map((g) => g.label)).toEqual(['Today', 'Yesterday', '6 days ago']);
  });

  it('returns an empty list for no items', () => {
    expect(groupActivityByDay([], '2026-01-11', tz)).toEqual([]);
  });

  it('keeps insertion order inside a day', () => {
    const items = [
      { id: '1', created_at: '2026-01-11T09:00:00.000Z' },
      { id: '2', created_at: '2026-01-11T08:00:00.000Z' },
      { id: '3', created_at: '2026-01-11T07:00:00.000Z' },
    ];
    const groups = groupActivityByDay(items, '2026-01-11', tz);
    expect(groups[0]!.items.map((i) => i.id)).toEqual(['1', '2', '3']);
  });
});

describe('activityActors', () => {
  const names = new Map([
    ['performer-id', 'Adarsh'],
    ['checker-id', 'Ankit'],
  ]);
  const nameFor = (id: string) => names.get(id);

  it('returns the performer and the account that tapped the button', () => {
    expect(
      activityActors(
        {
          action: 'task_completed',
          payload: { performed_by: 'performer-id', completed_by: 'checker-id' },
        },
        nameFor,
      ),
    ).toEqual({ performer: 'Adarsh', checkedBy: 'Ankit' });
  });

  it('returns null for non-completion actions', () => {
    expect(
      activityActors({ action: 'task_created', payload: {} }, nameFor),
    ).toBeNull();
  });

  it('leaves names null when the member is no longer in the flat', () => {
    expect(
      activityActors(
        {
          action: 'task_completed',
          payload: { performed_by: 'gone-id', completed_by: 'checker-id' },
        },
        nameFor,
      ),
    ).toEqual({ performer: null, checkedBy: 'Ankit' });
  });

  it('ignores malformed payload ids', () => {
    expect(
      activityActors(
        {
          action: 'task_completed',
          payload: { performed_by: 42, completed_by: null },
        },
        nameFor,
      ),
    ).toEqual({ performer: null, checkedBy: null });
  });
});
