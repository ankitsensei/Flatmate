import { fireEvent, render, screen } from '@testing-library/react-native';

import { CoverSheet } from '@/components/task/CoverSheet';
import { useOfflineQueue } from '@/lib/offline/queue';
import {
  materializeNotice,
  useCoverAssignment,
  useDayAssignments,
  useMaterializeAssignments,
  useSwapAssignmentMembers,
} from '@/lib/queries/tasks';
import type { AssignmentWithTask } from '@/lib/queries/tasks';
import type { Member } from '@/types/domain';

/**
 * Cover / swap.
 *
 * The scenario the feature exists for, checked end to end at the UI level:
 *
 *   Breakfast (daily) = Anmol + Adarsh.  Dinner (daily) = Ankit + Ashish.
 *   Adarsh is out → Ankit covers breakfast, and the two swap so nobody ends
 *   up with two jobs.
 *
 * The query hooks are mocked with the *real* row shapes so a field the sheet
 * reads but the server never sends fails here instead of on a phone.
 */

jest.mock('@/lib/queries/tasks', () => ({
  materializeNotice: jest.fn(() => null),
  useMaterializeAssignments: jest.fn(),
  useDayAssignments: jest.fn(),
  useCoverAssignment: jest.fn(),
  useSwapAssignmentMembers: jest.fn(),
}));
jest.mock('@/lib/offline/queue', () => ({ useOfflineQueue: jest.fn() }));

const mockMaterialize = useMaterializeAssignments as jest.Mock;
const mockDay = useDayAssignments as jest.Mock;
const mockCover = useCoverAssignment as jest.Mock;
const mockSwap = useSwapAssignmentMembers as jest.Mock;
const mockNotice = materializeNotice as jest.Mock;
const mockOffline = useOfflineQueue as jest.Mock;

const HOUSEHOLD = '99999999-9999-9999-9999-999999999999';
const TODAY = '2026-12-01';

const ANKIT = '11111111-1111-1111-1111-111111111111';
const ADARSH = '22222222-2222-2222-2222-222222222222';
const ANMOL = '33333333-3333-3333-3333-333333333333';
const ASHISH = '44444444-4444-4444-4444-444444444444';

const members: Member[] = [ANKIT, ADARSH, ANMOL, ASHISH].map(
  (id, index): Member => ({
    household_id: HOUSEHOLD,
    user_id: id,
    role: index === 0 ? 'admin' : 'member',
    nickname: null,
    joined_at: '2026-01-01T00:00:00.000Z',
    profile: {
      id,
      full_name: ['Ankit', 'Adarsh', 'Anmol', 'Ashish'][index]!,
      avatar_url: null,
      email: `${id.slice(0, 4)}@example.com`,
    },
  }),
);

function occurrence(
  id: string,
  taskId: string,
  title: string,
  assignees: string[],
  status: 'pending' | 'completed' = 'pending',
): AssignmentWithTask {
  return {
    id,
    household_id: HOUSEHOLD,
    task_id: taskId,
    assigned_date: TODAY,
    status,
    due_time: null,
    completed_at: null,
    completed_by: null,
    schedule_version: 1,
    assignees,
    task: {
      id: taskId,
      household_id: HOUSEHOLD,
      title,
      description: null,
      category: 'food',
      icon: 'utensils',
      color: '#10b981',
      schedule_type: 'daily_shared',
      state: 'active',
      start_date: TODAY,
      end_date: null,
      archived_at: null,
      created_by: ANKIT,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
      schedule: {
        id: 'sched-1',
        kind: 'daily_shared',
        config: { memberIds: assignees },
        reminder_enabled: false,
        reminder_time: '09:00',
        version: 1,
      },
    },
  } as unknown as AssignmentWithTask;
}

function query(data: unknown, extra: Record<string, unknown> = {}) {
  return {
    data,
    isLoading: false,
    isPending: false,
    isFetching: false,
    isError: false,
    error: null,
    isSuccess: true,
    refetch: jest.fn(),
    ...extra,
  };
}

function mutation() {
  return {
    mutateAsync: jest.fn(async () => ({})),
    isPending: false,
    reset: jest.fn(),
    error: null,
  };
}

const breakfast = occurrence('a-breakfast', 't-breakfast', 'Breakfast', [ANMOL, ADARSH]);
const dinner = occurrence('a-dinner', 't-dinner', 'Dinner', [ANKIT, ASHISH]);

function renderSheet() {
  return render(
    <CoverSheet
      visible
      onClose={jest.fn()}
      householdId={HOUSEHOLD}
      taskId="t-breakfast"
      date={TODAY}
      title="Breakfast"
      scheduleType="daily_shared"
      members={members}
    />,
  );
}

describe('CoverSheet', () => {
  let coverMutation: ReturnType<typeof mutation>;
  let swapMutation: ReturnType<typeof mutation>;

  beforeEach(() => {
    jest.clearAllMocks();
    coverMutation = mutation();
    swapMutation = mutation();
    mockMaterialize.mockReturnValue(query(null));
    mockCover.mockReturnValue(coverMutation);
    mockSwap.mockReturnValue(swapMutation);
    mockNotice.mockReturnValue(null);
    mockOffline.mockReturnValue({ isOnline: true, pendingCount: 0, refresh: jest.fn() });
  });

  it('shows who is responsible today and offers both ways to move them', async () => {
    mockDay.mockReturnValue(query([breakfast, dinner]));

    await renderSheet();

    expect(await screen.findByText('Breakfast')).toBeTruthy();
    // both responsible people are visible as choices
    expect(screen.getByText('Anmol')).toBeTruthy();
    expect(screen.getByText('Adarsh')).toBeTruthy();
    // …and so is everyone who could take over
    expect(screen.getByText('Ankit')).toBeTruthy();
    expect(screen.getByText('Ashish')).toBeTruthy();

    expect(screen.getByText('Cover for someone')).toBeTruthy();
    expect(screen.getByText('Swap with a task')).toBeTruthy();
  });

  it('covers for someone: one occurrence changes hands', async () => {
    mockDay.mockReturnValue(query([breakfast, dinner]));

    await renderSheet();

    // defaults: first responsible person is away, first free flatmate covers
    await fireEvent.press(await screen.findByText('Ankit covers it'));

    expect(coverMutation.mutateAsync).toHaveBeenCalledWith({
      householdId: HOUSEHOLD,
      taskId: 't-breakfast',
      assignmentId: 'a-breakfast',
      coveredUserId: ANMOL,
      coverUserId: ANKIT,
    });
    expect(swapMutation.mutateAsync).not.toHaveBeenCalled();
  });

  it('lets you choose who is away and who takes over', async () => {
    mockDay.mockReturnValue(query([breakfast, dinner]));

    await renderSheet();

    await fireEvent.press(await screen.findByText('Adarsh'));
    await fireEvent.press(await screen.findByText('Ashish'));
    await fireEvent.press(await screen.findByText('Ashish covers it'));

    expect(coverMutation.mutateAsync).toHaveBeenCalledWith({
      householdId: HOUSEHOLD,
      taskId: 't-breakfast',
      assignmentId: 'a-breakfast',
      coveredUserId: ADARSH,
      coverUserId: ASHISH,
    });
  });

  it('swaps one person between two pending occurrences', async () => {
    mockDay.mockReturnValue(query([breakfast, dinner]));

    await renderSheet();

    await fireEvent.press(await screen.findByText('Swap with a task'));
    expect(await screen.findByText('Swap with which task?')).toBeTruthy();

    await fireEvent.press(await screen.findByText('Swap Anmol and Ankit'));

    expect(swapMutation.mutateAsync).toHaveBeenCalledWith({
      householdId: HOUSEHOLD,
      taskId: 't-breakfast',
      assignmentA: 'a-breakfast',
      userA: ANMOL,
      assignmentB: 'a-dinner',
      userB: ANKIT,
    });
    expect(coverMutation.mutateAsync).not.toHaveBeenCalled();
  });

  it('says there is nothing to move once the occurrence is recorded as done', async () => {
    mockDay.mockReturnValue([
      { ...breakfast, status: 'completed' },
      dinner,
    ]);

    await renderSheet();

    expect(await screen.findByText('Nothing to move today')).toBeTruthy();
    expect(screen.queryByText('Nothing scheduled today')).toBeNull();
  });

  it('does not claim "nothing to move" when the rota could not be loaded', async () => {
    mockDay.mockReturnValue(
      query(undefined, {
        isError: true,
        isSuccess: false,
        error: new Error('Could not load the day.'),
      }),
    );

    await renderSheet();

    expect(await screen.findByText("Couldn't load today's rota")).toBeTruthy();
    expect(screen.queryByText('Nothing to move today')).toBeNull();
  });

  it('asks for another chore when this is the only thing due today', async () => {
    mockDay.mockReturnValue(query([breakfast]));

    await renderSheet();
    await fireEvent.press(await screen.findByText('Swap with a task'));

    expect(await screen.findByText('No other task due today')).toBeTruthy();
  });
});
