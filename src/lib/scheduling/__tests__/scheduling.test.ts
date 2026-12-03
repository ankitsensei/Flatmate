import {
  addDays,
  daysUntil,
  diffDays,
  fairShare,
  formatActivityTime,
  formatActivityTimeIn,
  formatClockIn,
  formatDateShort,
  formatDayLabel,
  formatShare,
  isIsoDate,
  isOverdue,
  nextRotationIndex,
  normalizeRotationIndex,
  percentage,
  parseIsoDate,
  rotationPreview,
  todayIn,
  toIsoDate,
  weekDates,
  weekdayIndex,
  zonedDateTimeToIso,
} from '@/lib/scheduling';

describe('ISO date handling', () => {
  it('accepts YYYY-MM-DD and rejects everything else', () => {
    expect(isIsoDate('2026-11-28')).toBe(true);
    expect(isIsoDate('28/11/2026')).toBe(false);
    expect(isIsoDate('2026-11-28T10:00:00Z')).toBe(false);
    expect(isIsoDate(20261128)).toBe(false);
    expect(isIsoDate(null)).toBe(false);
  });

  it('round-trips a date through parse and format', () => {
    expect(toIsoDate(parseIsoDate('2026-11-28'), 'UTC')).toBe('2026-11-28');
  });

  it('throws on a malformed date instead of silently producing NaN', () => {
    expect(() => parseIsoDate('not-a-date')).toThrow();
  });
});

describe('household timezone', () => {
  it("computes today in the household's timezone, not the device's", () => {
    // 2026-11-28 20:00 UTC = 2026-11-29 01:30 in Kolkata (UTC+5:30)
    const instant = new Date('2026-11-28T20:00:00Z');
    expect(todayIn('Asia/Kolkata', instant)).toBe('2026-11-29');
    expect(todayIn('UTC', instant)).toBe('2026-11-28');
    expect(todayIn('America/New_York', instant)).toBe('2026-11-28');
  });

  it('crosses midnight correctly in a negative-offset timezone', () => {
    const instant = new Date('2026-11-29T03:00:00Z');
    expect(todayIn('America/Los_Angeles', instant)).toBe('2026-11-28');
    expect(todayIn('Asia/Tokyo', instant)).toBe('2026-11-29');
  });

  it('falls back to UTC for an invalid timezone instead of crashing', () => {
    expect(todayIn('Not/AZone', new Date('2026-01-01T12:00:00Z'))).toBe('2026-01-01');
  });
});

describe('weekday index (Monday = 0)', () => {
  it.each([
    ['2026-11-23', 0], // Monday
    ['2026-11-24', 1],
    ['2026-11-25', 2],
    ['2026-11-26', 3],
    ['2026-11-27', 4],
    ['2026-11-28', 5], // Saturday
    ['2026-11-29', 6], // Sunday
  ])('%s is weekday %i', (iso, expected) => {
    expect(weekdayIndex(iso)).toBe(expected);
  });

  it('builds the Monday-to-Sunday week containing a date', () => {
    const week = weekDates('2026-11-28'); // Saturday
    expect(week).toHaveLength(7);
    expect(week[0]).toBe('2026-11-23'); // Monday
    expect(week[6]).toBe('2026-11-29'); // Sunday
    expect(week[5]).toBe('2026-11-28');
  });
});

describe('date arithmetic', () => {
  it('adds days across month boundaries', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
  });

  it('adds days across a leap year', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
  });

  it('measures the distance between two dates', () => {
    expect(diffDays('2026-11-28', '2026-11-25')).toBe(3);
    expect(diffDays('2026-11-25', '2026-11-28')).toBe(-3);
    expect(daysUntil('2026-11-28', '2026-11-28')).toBe(0);
  });

  it('detects overdue assignments', () => {
    expect(isOverdue('2026-11-27', '2026-11-28')).toBe(true);
    expect(isOverdue('2026-11-28', '2026-11-28')).toBe(false);
    expect(isOverdue('2026-11-29', '2026-11-28')).toBe(false);
  });
});

describe('rotation maths', () => {
  it('advances by exactly one and wraps around', () => {
    expect(nextRotationIndex(0, 4)).toBe(1);
    expect(nextRotationIndex(2, 4)).toBe(3);
    expect(nextRotationIndex(3, 4)).toBe(0); // wraps to the first member
  });

  it('is safe for weird inputs', () => {
    expect(normalizeRotationIndex(-1, 4)).toBe(3);
    expect(normalizeRotationIndex(10, 4)).toBe(2);
    expect(normalizeRotationIndex(5, 0)).toBe(0);
    expect(nextRotationIndex(-1, 4)).toBe(0);
    expect(nextRotationIndex(10, 4)).toBe(3);
  });

  it('advances only when told to — a preview can hold still', () => {
    const members = ['ankit', 'adarsh', 'anmol', 'ashish'];
    expect(rotationPreview(members, 0, 'advance')).toEqual({ index: 1, memberId: 'adarsh' });
    expect(rotationPreview(members, 3, 'advance')).toEqual({ index: 0, memberId: 'ankit' });
    // skip jumps over the current person
    expect(rotationPreview(members, 0, 'skip')).toEqual({ index: 2, memberId: 'anmol' });
    // manual correction
    expect(rotationPreview(members, 0, 'set', 3)).toEqual({ index: 3, memberId: 'ashish' });
  });

  it('never indexes out of range with no members', () => {
    expect(rotationPreview([], 0, 'advance')).toEqual({ index: 0, memberId: null });
  });
});

describe('fair-share statistics', () => {
  it('gives a solo completion full credit', () => {
    expect(fairShare(1)).toBe(1);
  });

  it('splits credit between everyone who took part', () => {
    expect(fairShare(2)).toBe(0.5);
    expect(fairShare(4)).toBe(0.25);
  });

  it('never invents credit for zero participants', () => {
    expect(fairShare(0)).toBe(0);
    expect(fairShare(-3)).toBe(0);
  });

  it('shares add up to exactly one completion', () => {
    const fourWays = fairShare(4) * 4;
    expect(fourWays).toBeCloseTo(1, 10);
    const threeWays = fairShare(3) * 3;
    expect(threeWays).toBeCloseTo(1, 10);
  });

  it('formats shares without floating point noise', () => {
    expect(formatShare(1)).toBe('1');
    expect(formatShare(0.5)).toBe('0.5');
    expect(formatShare(fairShare(3))).toBe('0.33');
    expect(formatShare(0)).toBe('0');
  });

  it('computes percentages safely when there is nothing to divide by', () => {
    expect(percentage(3, 0)).toBe(0);
    expect(percentage(1, 4)).toBe(25);
    expect(percentage(0, 10)).toBe(0);
  });
});

describe('display formatting', () => {
  it('formats a date for the UI', () => {
    expect(formatDateShort('2026-11-28')).toBe('28 Nov');
    expect(formatDateShort('2026-01-05')).toBe('5 Jan');
  });

  it('labels relative days', () => {
    const today = '2026-11-28';
    expect(formatDayLabel('2026-11-28', today)).toBe('Today');
    expect(formatDayLabel('2026-11-29', today)).toBe('Tomorrow');
    expect(formatDayLabel('2026-11-27', today)).toBe('Yesterday');
    expect(formatDayLabel('2026-11-30', today)).toBe('In 2 days');
    expect(formatDayLabel('2026-11-25', today)).toBe('3 days ago');
    expect(formatDayLabel('2026-11-10', today)).toBe('10 Nov');
  });

  it('renders activity timestamps relative to today', () => {
    const today = '2026-11-28';
    expect(formatActivityTime('2026-11-28T13:35:00', today)).toBe('1:35 PM');
    expect(formatActivityTime('2026-11-27T10:20:00', today)).toBe('Yesterday, 10:20 AM');
    expect(formatActivityTime('2026-11-24T09:10:00', today)).toBe('4 days ago, 9:10 AM');
    expect(formatActivityTime('2026-10-01T09:10:00', today)).toBe('1 Oct, 9:10 AM');
  });

  it('returns an empty string for a broken timestamp instead of "Invalid Date"', () => {
    expect(formatActivityTime('nonsense', '2026-11-28')).toBe('');
  });
});

describe('performed-at timezone conversion', () => {
  it('converts a flat-local date + time to the matching UTC instant', () => {
    // Kolkata is UTC+5:30 all year.
    expect(zonedDateTimeToIso('2026-12-02', '19:35', 'Asia/Kolkata')).toBe(
      '2026-12-02T14:05:00.000Z',
    );
    expect(formatClockIn('2026-12-02T14:05:00.000Z', 'Asia/Kolkata')).toBe('7:35 PM');
  });

  it('handles daylight-saving offsets on both sides of the year', () => {
    // New York: EDT (UTC-4) in July, EST (UTC-5) in December.
    expect(zonedDateTimeToIso('2026-07-01', '19:35', 'America/New_York')).toBe(
      '2026-07-01T23:35:00.000Z',
    );
    expect(zonedDateTimeToIso('2026-12-02', '19:35', 'America/New_York')).toBe(
      '2026-12-03T00:35:00.000Z',
    );
  });

  it('labels activity moments in the household timezone', () => {
    // 14:05 UTC is still 2 Dec in Kolkata, but 9:05 AM in New York.
    expect(
      formatActivityTimeIn('2026-12-02T14:05:00.000Z', '2026-12-02', 'Asia/Kolkata'),
    ).toBe('7:35 PM');
    expect(
      formatActivityTimeIn('2026-12-02T14:05:00.000Z', '2026-12-02', 'America/New_York'),
    ).toBe('9:05 AM');
  });

  it('falls back to UTC for an invalid timezone', () => {
    expect(zonedDateTimeToIso('2026-12-02', '19:35', 'Not/AZone')).toBe(
      '2026-12-02T19:35:00.000Z',
    );
  });
});
