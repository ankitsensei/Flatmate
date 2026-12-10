import { render, screen } from '@testing-library/react-native';

import { HouseholdActivityScreen } from '@/components/activity/HouseholdActivityScreen';
import { useActiveHousehold } from '@/lib/household/active-household';
import { useMembers } from '@/lib/queries/household';
import { useActivity } from '@/lib/queries/tasks';
import type { Member } from '@/types/domain';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
}));
jest.mock('@/lib/household/active-household', () => ({ useActiveHousehold: jest.fn() }));
jest.mock('@/lib/queries/household', () => ({ useMembers: jest.fn() }));
jest.mock('@/lib/queries/tasks', () => ({ useActivity: jest.fn() }));

const HOUSEHOLD = '99999999-9999-9999-9999-999999999999';
const ANKIT = '11111111-1111-1111-1111-111111111111';
const ADARSH = '22222222-2222-2222-2222-222222222222';

const members: Member[] = [
  {
    household_id: HOUSEHOLD,
    user_id: ANKIT,
    role: 'admin',
    nickname: null,
    joined_at: '2026-01-01T00:00:00.000Z',
    profile: { id: ANKIT, full_name: 'Ankit', avatar_url: null, email: 'a@example.com' },
  },
  {
    household_id: HOUSEHOLD,
    user_id: ADARSH,
    role: 'member',
    nickname: null,
    joined_at: '2026-01-01T00:00:00.000Z',
    profile: { id: ADARSH, full_name: 'Adarsh', avatar_url: null, email: 'd@example.com' },
  },
];

const completed = {
  id: 'activity-1',
  actor_id: ANKIT,
  action: 'task_completed',
  entity_type: 'task',
  entity_id: 'task-1',
  summary: 'Adarsh completed "Breakfast"',
  payload: {
    performed_by: ADARSH,
    completed_by: ANKIT,
    performed_at: '2026-12-10T04:30:00.000Z',
  },
  created_at: '2026-12-10T04:31:00.000Z',
};

const created = {
  id: 'activity-2',
  actor_id: ANKIT,
  action: 'task_created',
  entity_type: 'task',
  entity_id: 'task-2',
  summary: 'created the task "Mopping"',
  payload: {},
  created_at: '2026-12-10T03:00:00.000Z',
};

function activityQuery(items: unknown[], hasNextPage = false) {
  return {
    data: { pages: [{ items }] },
    isLoading: false,
    isError: false,
    error: null,
    refetch: jest.fn(),
    hasNextPage,
    isFetchingNextPage: false,
    fetchNextPage: jest.fn(),
  };
}

function stub(items: unknown[], hasNextPage = false) {
  (useActiveHousehold as jest.Mock).mockReturnValue({
    active: { id: HOUSEHOLD, name: 'We4', timezone: 'Asia/Kolkata', role: 'admin' },
    activeId: HOUSEHOLD,
  });
  (useMembers as jest.Mock).mockReturnValue({ data: members });
  (useActivity as jest.Mock).mockReturnValue(activityQuery(items, hasNextPage));
}

describe('HouseholdActivityScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows who did the chore, when, and who tapped the completion button', async () => {
    stub([completed]);
    await render(<HouseholdActivityScreen showBack />);

    expect(await screen.findByText('Household activity')).toBeTruthy();
    expect(screen.getByText('Adarsh completed "Breakfast"')).toBeTruthy();
    expect(screen.getByText('Done by Adarsh · Checked by Ankit')).toBeTruthy();
  });

  it('keeps the existing actor prefix for non-completion actions', async () => {
    stub([created]);
    await render(<HouseholdActivityScreen />);

    expect(await screen.findByText('Ankit created the task "Mopping"')).toBeTruthy();
  });

  it('offers the next page of older activity', async () => {
    stub([completed], true);
    await render(<HouseholdActivityScreen />);

    expect(await screen.findByText('Load older activity')).toBeTruthy();
  });
});
