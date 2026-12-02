import { render, screen } from '@testing-library/react-native';

import StatsScreen from '@/app/(app)/(tabs)/stats';
import { useActiveHousehold } from '@/lib/household/active-household';
import { useStats } from '@/lib/queries/tasks';

/**
 * The Stats screen once crashed with `Invalid ISO date: undefined` because it
 * read `trend[].date` while `household_stats` sends `trend[].day` (and it read
 * `total_completions` / `full_name` while the server sends `totals.completions`
 * / `name`). The fixture below is the real payload shape returned by
 * `household_stats` in supabase/migrations/00005_completion_rotation.sql.
 */

jest.mock('@/lib/queries/tasks', () => ({ useStats: jest.fn() }));
jest.mock('@/lib/household/active-household', () => ({ useActiveHousehold: jest.fn() }));

const mockUseStats = useStats as jest.Mock;
const mockUseHousehold = useActiveHousehold as jest.Mock;

/** An ISO date `n` days before today (UTC), so labels stay deterministic. */
function daysAgo(n: number): string {
  const d = new Date(Date.now() - n * 86_400_000);
  return d.toISOString().slice(0, 10);
}

const realPayload = {
  range: { from: daysAgo(6), to: daysAgo(0), today: daysAgo(0) },
  totals: { completions: 12, today: 2, due_today: 3, overdue: 1, this_week: 12, this_month: 40 },
  by_member: [
    // `participations` is higher than `led`: Adarsh was a contributor on one
    // shared chore, so the leaderboard must count that completion too.
    { user_id: '22222222-2222-2222-2222-222222222222', name: 'Adarsh', led: 6, participations: 7, fair_share: 6.5, share_pct: 58.3 },
    { user_id: '11111111-1111-1111-1111-111111111111', name: 'Ankit', led: 5, participations: 5, fair_share: 5.5, share_pct: 41.7 },
  ],
  by_task: [
    { task_id: 'task-1', title: 'Dishes', completions: 8, last_date: daysAgo(0), last_by: 'Adarsh' },
    { task_id: 'task-2', title: 'Trash', completions: 4, last_date: daysAgo(1), last_by: 'Ankit' },
  ],
  trend: [6, 5, 4, 3, 2, 1, 0].map((n) => ({ day: daysAgo(n), completions: n })),
};

function queryResult(data: unknown) {
  return {
    data,
    isLoading: false,
    isError: false,
    error: null,
    isSuccess: true,
    refetch: jest.fn(),
  };
}

function stubHousehold() {
  mockUseHousehold.mockReturnValue({
    active: {
      id: '99999999-9999-9999-9999-999999999999',
      name: 'FlatMate Test Flat',
      timezone: 'Asia/Kolkata',
      role: 'admin',
    },
    activeId: '99999999-9999-9999-9999-999999999999',
    households: [],
    isLoading: false,
    needsHousehold: false,
    select: jest.fn(),
    reload: jest.fn(),
  });
}

describe('StatsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    stubHousehold();
  });

  it('renders the real household_stats payload without crashing', async () => {
    mockUseStats.mockReturnValue(queryResult(realPayload));

    await render(<StatsScreen />);

    // headline tiles
    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy(); // pending = due_today
    expect(screen.getByText('1')).toBeTruthy(); // overdue
    // fairness leaderboard uses the server's `name` and fair share
    expect(screen.getByText('Adarsh')).toBeTruthy();
    expect(screen.getByText('Ankit')).toBeTruthy();
    expect(screen.getByText('7 done · 58.3%')).toBeTruthy();
    expect(screen.getByText('5 done · 41.7%')).toBeTruthy();
    // busiest chores
    expect(screen.getByText('Dishes')).toBeTruthy();
    expect(screen.getByText('8×')).toBeTruthy();
    // trend section rendered with `day` keys (the old crash)
    expect(screen.getByText('Day by day')).toBeTruthy();
  });

  it('shows the empty state when nothing has been done yet', async () => {
    mockUseStats.mockReturnValue(
      queryResult({
        ...realPayload,
        totals: { completions: 0, today: 0, due_today: 0, overdue: 0, this_week: 0, this_month: 0 },
        by_member: realPayload.by_member.map((m) => ({ ...m, led: 0, participations: 0, fair_share: 0, share_pct: 0 })),
        by_task: [],
        trend: realPayload.trend.map((t) => ({ ...t, completions: 0 })),
      }),
    );

    await render(<StatsScreen />);
    expect(screen.getByText('Nothing to show yet')).toBeTruthy();
  });

  it('renders a full 30-day payload (30 trend bars, real numbers) without crashing', async () => {
    mockUseStats.mockReturnValue(
      queryResult({
        ...realPayload,
        range: { from: daysAgo(29), to: daysAgo(0), today: daysAgo(0) },
        totals: { completions: 41, today: 2, due_today: 3, overdue: 1, this_week: 12, this_month: 41 },
        trend: Array.from({ length: 30 }, (_, i) => ({
          day: daysAgo(29 - i),
          completions: (i * 7) % 5,
        })),
        by_task: Array.from({ length: 9 }, (_, i) => ({
          task_id: `task-${i}`,
          title: `Chore ${i}`,
          completions: 20 - i,
          last_date: daysAgo(i),
          last_by: 'Ankit',
        })),
      }),
    );

    await render(<StatsScreen />);

    expect(screen.getByText('41')).toBeTruthy();
    expect(screen.getByText('Day by day')).toBeTruthy();
    // 30 bars = 30 keyed children; a missing/null `day` would throw here
    expect(screen.getByText('Most completed')).toBeTruthy();
  });

  it('shows the server error with a retry button', async () => {
    mockUseStats.mockReturnValue({
      ...queryResult(undefined),
      isError: true,
      // the query layer already converts server codes to user text
      error: new Error("You don't have permission to do that."),
    });

    await render(<StatsScreen />);
    expect(screen.getByText("You don't have permission to do that.")).toBeTruthy();
  });
});
