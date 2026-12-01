import { buildScheduleConfig, fromSqlDow, parseScheduleConfig, toSqlDow } from '@/lib/scheduling/config';
import { defaultTaskForm } from '@/lib/validation/task';
import type { WeekdayIndex } from '@/types/domain';

const TODAY = '2026-11-28';

function form(overrides: Partial<ReturnType<typeof defaultTaskForm>> = {}) {
  return { ...defaultTaskForm(TODAY), title: 'Lunch', ...overrides };
}

describe('weekday convention translation', () => {
  it('maps every app weekday to the PostgreSQL dow value', () => {
    // App: Mon=0 … Sun=6.  PostgreSQL: Sun=0 … Sat=6.
    expect(toSqlDow(0)).toBe(1); // Monday
    expect(toSqlDow(1)).toBe(2); // Tuesday
    expect(toSqlDow(5)).toBe(6); // Saturday
    expect(toSqlDow(6)).toBe(0); // Sunday
  });

  it('is a perfect round trip for all seven days', () => {
    for (let i = 0; i < 7; i++) {
      expect(fromSqlDow(toSqlDow(i as WeekdayIndex))).toBe(i);
    }
  });

  it('never produces an out-of-range value', () => {
    for (const dow of [-1, 0, 1, 6, 7, 13]) {
      const app = fromSqlDow(dow);
      expect(app).toBeGreaterThanOrEqual(0);
      expect(app).toBeLessThanOrEqual(6);
      expect(toSqlDow(app)).toBe(((dow % 7) + 7) % 7);
    }
  });
});

describe('buildScheduleConfig — fixed weekly', () => {
  it('writes explicit assignees keyed by PostgreSQL dow', () => {
    const config = buildScheduleConfig(
      form({
        schedule_type: 'fixed_weekly',
        weeklyDays: [
          { weekday: 0, memberIds: ['ankit'] }, // Monday  → dow 1
          { weekday: 6, memberIds: ['ashish'] }, // Sunday  → dow 0
        ],
      }),
    );

    expect(config.weekdays).toEqual([1, 0]);
    expect(config.weekdayAssignees).toEqual({
      1: ['ankit'],
      0: ['ashish'],
    });
    expect(config.memberIds).toEqual(['ankit', 'ashish']);
  });

  it('keeps everyone who shares a weekday', () => {
    const config = buildScheduleConfig(
      form({
        schedule_type: 'fixed_weekly',
        weeklyDays: [{ weekday: 5, memberIds: ['anmol', 'adarsh'] }], // Saturday
      }),
    );

    expect(config.weekdayAssignees).toEqual({ 6: ['anmol', 'adarsh'] });
    expect(config.memberIds).toEqual(['anmol', 'adarsh']);
  });

  it('sorts the rota by weekday regardless of input order', () => {
    const config = buildScheduleConfig(
      form({
        schedule_type: 'fixed_weekly',
        weeklyDays: [
          { weekday: 4, memberIds: ['c'] },
          { weekday: 0, memberIds: ['a'] },
          { weekday: 2, memberIds: ['b'] },
        ],
      }),
    );

    expect(config.weekdays).toEqual([1, 3, 5]);
    expect(Object.keys(config.weekdayAssignees as object)).toEqual(['1', '3', '5']);
  });

  it('de-duplicates the member pool', () => {
    const config = buildScheduleConfig(
      form({
        schedule_type: 'fixed_weekly',
        weeklyDays: [
          { weekday: 0, memberIds: ['ankit'] },
          { weekday: 1, memberIds: ['ankit'] },
          { weekday: 2, memberIds: ['adarsh'] },
        ],
      }),
    );
    expect(config.memberIds).toEqual(['ankit', 'adarsh']);
  });
});

describe('buildScheduleConfig — other types', () => {
  it('keeps member order for daily shared', () => {
    const config = buildScheduleConfig(
      form({ schedule_type: 'daily_shared', memberIds: ['adarsh', 'anmol'] }),
    );
    expect(config.memberIds).toEqual(['adarsh', 'anmol']);
  });

  it('keeps member order for rotation — the order IS the turn order', () => {
    const config = buildScheduleConfig(
      form({ schedule_type: 'rotation', memberIds: ['ankit', 'adarsh', 'anmol', 'ashish'] }),
    );
    expect(config.memberIds).toEqual(['ankit', 'adarsh', 'anmol', 'ashish']);
  });

  it('sends an empty config for an unassigned on-demand task', () => {
    expect(buildScheduleConfig(form({ schedule_type: 'on_demand' }))).toEqual({});
  });
});

describe('parseScheduleConfig — reading a task back for editing', () => {
  it('round-trips a fixed weekly rota', () => {
    const original = form({
      schedule_type: 'fixed_weekly',
      weeklyDays: [
        { weekday: 0, memberIds: ['ankit'] },
        { weekday: 3, memberIds: ['adarsh'] },
        { weekday: 6, memberIds: ['ashish'] },
      ],
    });

    const config = buildScheduleConfig(original);
    const parsed = parseScheduleConfig('fixed_weekly', config);

    expect(parsed.weeklyDays).toEqual([
      { weekday: 0, memberIds: ['ankit'] },
      { weekday: 3, memberIds: ['adarsh'] },
      { weekday: 6, memberIds: ['ashish'] },
    ]);
  });

  it('round-trips several people on one weekday', () => {
    const original = form({
      schedule_type: 'fixed_weekly',
      weeklyDays: [{ weekday: 5, memberIds: ['anmol', 'adarsh', 'ashish'] }],
    });

    const parsed = parseScheduleConfig('fixed_weekly', buildScheduleConfig(original));

    expect(parsed.weeklyDays).toEqual([
      { weekday: 5, memberIds: ['anmol', 'adarsh', 'ashish'] },
    ]);
  });

  it('round-trips a rotation order', () => {
    const original = form({
      schedule_type: 'rotation',
      memberIds: ['a', 'b', 'c', 'd'],
    });
    const parsed = parseScheduleConfig('rotation', buildScheduleConfig(original));
    expect(parsed.memberIds).toEqual(['a', 'b', 'c', 'd']);
  });

  it('survives a missing config', () => {
    expect(parseScheduleConfig('rotation', null)).toEqual({ memberIds: [], weeklyDays: [] });
    expect(parseScheduleConfig('fixed_weekly', undefined)).toEqual({
      memberIds: [],
      weeklyDays: [],
    });
  });

  it('ignores corrupt entries instead of crashing the editor', () => {
    const parsed = parseScheduleConfig('fixed_weekly', {
      weekdays: ['x', 99, 1],
      weekdayAssignees: { 99: ['ghost'], notanumber: ['also-ghost'], 2: ['valid'] },
      memberIds: ['valid', 42, null],
    });

    expect(parsed.memberIds).toEqual(['valid']);
    expect(parsed.weeklyDays).toEqual([{ weekday: 1, memberIds: ['valid'] }]);
  });

  it('falls back to the shared pool when only weekdays are stored', () => {
    const parsed = parseScheduleConfig('fixed_weekly', {
      weekdays: [1, 3],
      memberIds: ['ankit', 'adarsh'],
    });
    expect(parsed.weeklyDays).toEqual([
      { weekday: 0, memberIds: ['ankit'] },
      { weekday: 2, memberIds: ['adarsh'] },
    ]);
  });
});
