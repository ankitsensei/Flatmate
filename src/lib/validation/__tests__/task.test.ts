import { defaultTaskForm, inviteCodeSchema, taskFormSchema } from '@/lib/validation/task';

const TODAY = '2026-11-28';

function base(overrides: Partial<ReturnType<typeof defaultTaskForm>> = {}) {
  // Every case needs a valid title; tests that care about the title override it.
  return { ...defaultTaskForm(TODAY), title: 'Sweep the floor', ...overrides };
}

describe('task form — common rules', () => {
  it('starts with sensible defaults', () => {
    const form = defaultTaskForm(TODAY);
    expect(form.schedule_type).toBe('on_demand');
    expect(form.start_date).toBe(TODAY);
    expect(form.category).toBe('cleaning');
    expect(form.reminder_enabled).toBe(false);
  });

  it('rejects an empty title', () => {
    const result = taskFormSchema.safeParse(base({ title: '   ' }));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].path).toEqual(['title']);
    }
  });

  it('rejects an over-long title', () => {
    expect(taskFormSchema.safeParse(base({ title: 'x'.repeat(81) })).success).toBe(false);
    expect(taskFormSchema.safeParse(base({ title: 'x'.repeat(80) })).success).toBe(true);
  });

  it('trims the title', () => {
    const result = taskFormSchema.safeParse(base({ title: '  Take out trash  ' }));
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.title).toBe('Take out trash');
  });

  it('rejects an end date before the start date', () => {
    const result = taskFormSchema.safeParse(
      base({ start_date: '2026-11-28', end_date: '2026-11-27' }),
    );
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes('end_date'))).toBe(true);
    }
  });

  it('accepts an empty end date (means "no end")', () => {
    expect(taskFormSchema.safeParse(base({ end_date: '' })).success).toBe(true);
    expect(taskFormSchema.safeParse(base({ end_date: '2026-12-31' })).success).toBe(true);
  });

  it('rejects a malformed reminder time', () => {
    expect(taskFormSchema.safeParse(base({ reminder_time: '9am' })).success).toBe(false);
    expect(taskFormSchema.safeParse(base({ reminder_time: '09:00' })).success).toBe(true);
    expect(taskFormSchema.safeParse(base({ reminder_time: '25:00' })).success).toBe(false);
  });
});

describe('task form — fixed weekly', () => {
  const weekly = (weeklyDays: { weekday: 0 | 1 | 2 | 3 | 4 | 5 | 6; memberIds: string[] }[]) =>
    taskFormSchema.safeParse(
      base({ schedule_type: 'fixed_weekly', weeklyDays, memberIds: [] }),
    );

  it('needs at least one weekday', () => {
    expect(weekly([]).success).toBe(false);
  });

  it('accepts one member per weekday', () => {
    const result = weekly([
      { weekday: 0, memberIds: ['ankit'] },
      { weekday: 3, memberIds: ['adarsh'] },
    ]);
    expect(result.success).toBe(true);
  });

  it('accepts several members sharing one weekday', () => {
    const result = weekly([{ weekday: 5, memberIds: ['anmol', 'adarsh', 'ashish'] }]);
    expect(result.success).toBe(true);
  });

  it('rejects a weekday with nobody on it', () => {
    expect(weekly([{ weekday: 5, memberIds: [] }]).success).toBe(false);
  });

  it('rejects the same weekday twice', () => {
    const result = weekly([
      { weekday: 0, memberIds: ['ankit'] },
      { weekday: 0, memberIds: ['adarsh'] },
    ]);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(
        result.error.issues.some(
          (i) => i.path[0] === 'weeklyDays' && i.message.includes('already in the schedule'),
        ),
      ).toBe(true);
    }
  });

  it('rejects a weekday outside 0–6', () => {
    expect(weekly([{ weekday: 7, memberIds: ['ankit'] } as never]).success).toBe(false);
    expect(weekly([{ weekday: -1, memberIds: ['ankit'] } as never]).success).toBe(false);
  });
});

describe('task form — daily shared', () => {
  it('needs at least one responsible member', () => {
    const result = taskFormSchema.safeParse(base({ schedule_type: 'daily_shared', memberIds: [] }));
    expect(result.success).toBe(false);
  });

  it('accepts several members', () => {
    const result = taskFormSchema.safeParse(
      base({ schedule_type: 'daily_shared', memberIds: ['adarsh', 'anmol'] }),
    );
    expect(result.success).toBe(true);
  });

  it('rejects duplicate members', () => {
    const result = taskFormSchema.safeParse(
      base({ schedule_type: 'daily_shared', memberIds: ['adarsh', 'adarsh'] }),
    );
    expect(result.success).toBe(false);
  });
});

describe('task form — rotation', () => {
  it('needs at least two members', () => {
    expect(
      taskFormSchema.safeParse(base({ schedule_type: 'rotation', memberIds: ['ankit'] })).success,
    ).toBe(false);
    expect(
      taskFormSchema.safeParse(
        base({ schedule_type: 'rotation', memberIds: ['ankit', 'adarsh'] }),
      ).success,
    ).toBe(true);
  });

  it('accepts all four FlatMate members', () => {
    const result = taskFormSchema.safeParse(
      base({
        schedule_type: 'rotation',
        memberIds: ['1111', '2222', '3333', '4444'],
      }),
    );
    expect(result.success).toBe(true);
  });
});

describe('task form — on demand', () => {
  it('needs nobody assigned', () => {
    expect(taskFormSchema.safeParse(base({ schedule_type: 'on_demand' })).success).toBe(true);
  });

  it('still validates the title', () => {
    expect(
      taskFormSchema.safeParse(base({ schedule_type: 'on_demand', title: '' })).success,
    ).toBe(false);
  });
});

describe('invitation codes', () => {
  it('requires exactly 10 characters', () => {
    expect(inviteCodeSchema.safeParse('ABCD1234EF').success).toBe(true);
    expect(inviteCodeSchema.safeParse('ABCD1234').success).toBe(false);
    expect(inviteCodeSchema.safeParse('ABCD1234EFF').success).toBe(false);
  });

  it('upper-cases and trims what the user typed', () => {
    const result = inviteCodeSchema.safeParse('  abcd1234ef ');
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toBe('ABCD1234EF');
  });

  it('rejects punctuation and spaces', () => {
    expect(inviteCodeSchema.safeParse('ABCD-1234E').success).toBe(false);
    expect(inviteCodeSchema.safeParse('ABCD 1234E').success).toBe(false);
  });
});
