import { fireEvent, render, screen } from '@testing-library/react-native';

import TasksScreen from '@/app/(app)/(tabs)/tasks';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useActiveHousehold } from '@/lib/household/active-household';
import { useMembers } from '@/lib/queries/household';
import {
  useAssignments,
  useCompletionsForDate,
  useMaterializeAssignments,
  useCompleteTask,
  useRotations,
  useTasks,
  useUndoCompletion,
} from '@/lib/queries/tasks';
import type { TaskWithSchedule } from '@/lib/queries/tasks';
import type { Member } from '@/types/domain';

/**
 * Regression: tapping a schedule filter (Fixed / Shared / Rotation /
 * On demand) crashed the Tasks screen.
 *
 * This flat owns exactly one rotation chore, so every schedule filter except
 * "Rotation" empties the list — that is the branch the screen had never been
 * driven through before.
 */

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
}));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: jest.fn() }));
jest.mock('@/lib/household/active-household', () => ({ useActiveHousehold: jest.fn() }));
jest.mock('@/lib/queries/household', () => ({ useMembers: jest.fn() }));
jest.mock('@/lib/offline/queue', () => ({
  useOfflineQueue: jest.fn(() => ({ isOnline: true, pendingCount: 0, refresh: jest.fn() })),
  newIdempotencyKey: jest.fn(() => 'k'),
  enqueueCompletion: jest.fn(),
}));
jest.mock('@/lib/queries/tasks', () => ({
  useTasks: jest.fn(),
  useAssignments: jest.fn(),
  useCompletionsForDate: jest.fn(),
  useMaterializeAssignments: jest.fn(),
  useRotations: jest.fn(),
  useUndoCompletion: jest.fn(),
  useCompleteTask: jest.fn(),
}));

const mockAuth = useAuth as jest.Mock;
const mockHousehold = useActiveHousehold as jest.Mock;
const mockMembers = useMembers as jest.Mock;
const mockTasks = useTasks as jest.Mock;
const mockAssignments = useAssignments as jest.Mock;
const mockCompletions = useCompletionsForDate as jest.Mock;
const mockRotations = useRotations as jest.Mock;

const HOUSEHOLD = '99999999-9999-9999-9999-999999999999';
const ANKIT = '11111111-1111-1111-1111-111111111111';

const members: Member[] = [
  {
    household_id: HOUSEHOLD,
    user_id: ANKIT,
    role: 'admin',
    nickname: null,
    joined_at: '2026-01-01T00:00:00.000Z',
    profile: { id: ANKIT, full_name: 'Ankit', avatar_url: null, email: 'a@example.com' },
  },
];

const rotationTask = {
  id: 'task-1',
  household_id: HOUSEHOLD,
  title: 'Take out the trash',
  description: null,
  category: 'garbage',
  icon: 'trash-2',
  color: '#10b981',
  schedule_type: 'rotation',
  state: 'active',
  start_date: '2026-11-30',
  end_date: null,
  archived_at: null,
  created_by: ANKIT,
  created_at: '2026-11-30T00:00:00.000Z',
  updated_at: '2026-11-30T00:00:00.000Z',
  schedule: {
    id: 'sched-1',
    kind: 'rotation',
    config: {},
    reminder_enabled: false,
    reminder_time: '08:00',
    version: 1,
  },
} as unknown as TaskWithSchedule;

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

function stub(tasks: TaskWithSchedule[] = [rotationTask]) {
  mockAuth.mockReturnValue({ user: { id: ANKIT }, profile: { full_name: 'Ankit' } });
  mockHousehold.mockReturnValue({
    active: { id: HOUSEHOLD, name: 'We4', timezone: 'Asia/Kolkata', role: 'admin' },
    activeId: HOUSEHOLD,
    households: [{ id: HOUSEHOLD, name: 'We4', role: 'admin' }],
    needsHousehold: false,
  });
  mockMembers.mockReturnValue(query(members));
  mockTasks.mockReturnValue(query(tasks));
  mockAssignments.mockReturnValue(query([]));
  mockCompletions.mockReturnValue(query([]));
  mockRotations.mockReturnValue(
    query(
      tasks.some((t) => t.schedule_type === 'rotation')
        ? [
            {
              task_id: 'task-1',
              household_id: HOUSEHOLD,
              member_ids: [ANKIT],
              current_index: 0,
              current_member_id: ANKIT,
              version: 1,
              last_completed_at: null,
              last_completed_by: null,
            },
          ]
        : [],
    ),
  );
  (useMaterializeAssignments as jest.Mock).mockReturnValue(query(null));
  const pendingMutation = {
    mutateAsync: jest.fn(async () => ({})),
    isPending: false,
    reset: jest.fn(),
    error: null,
  };
  (useUndoCompletion as jest.Mock).mockReturnValue(pendingMutation);
  (useCompleteTask as jest.Mock).mockReturnValue(pendingMutation);
}

describe('TasksScreen — schedule filters', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    stub();
  });

  it('lists the rotation chore under All', async () => {
    await render(<TasksScreen />);
    expect(await screen.findByText('Take out the trash')).toBeTruthy();
  });

  it.each([
    ['Fixed'],
    ['Shared'],
    ['Rotation'],
    ['On demand'],
    ['All'],
  ])('does not crash when "%s" is tapped', async (label) => {
    await render(<TasksScreen />);

    await fireEvent.press(await screen.findByLabelText(label));

    // The screen must still be usable after filtering: either the list, or a
    // "nothing matches" empty state with a way out.
    const stillThere =
      screen.queryByText('Take out the trash') ?? (await screen.findByText('No tasks match these filters'));
    expect(stillThere).toBeTruthy();
  });

  it('offers a way back from an empty filter result', async () => {
    await render(<TasksScreen />);

    await fireEvent.press(await screen.findByLabelText('Fixed'));

    expect(await screen.findByText('No tasks match these filters')).toBeTruthy();
    await fireEvent.press(screen.getByText('Clear filters'));
    expect(await screen.findByText('Take out the trash')).toBeTruthy();
  });

  it('switches to archived and back without crashing', async () => {
    await render(<TasksScreen />);

    await fireEvent.press(await screen.findByLabelText('Archived'));
    expect(await screen.findByText('No archived tasks')).toBeTruthy();

    await fireEvent.press(screen.getByText('Show active tasks'));
    expect(await screen.findByText('Take out the trash')).toBeTruthy();
  });

  it('hides create actions from non-admin members', async () => {
    mockHousehold.mockReturnValue({
      active: { id: HOUSEHOLD, name: 'We4', timezone: 'Asia/Kolkata', role: 'member' },
      activeId: HOUSEHOLD,
      households: [{ id: HOUSEHOLD, name: 'We4', role: 'member' }],
      needsHousehold: false,
    });
    mockTasks.mockReturnValue(query([]));

    await render(<TasksScreen />);

    expect(await screen.findByText('No tasks yet')).toBeTruthy();
    expect(screen.queryByLabelText('Create a new task')).toBeNull();
    expect(screen.queryByText('Create a task')).toBeNull();
    expect(screen.getByText(/A flat admin can add the first one/)).toBeTruthy();
  });
});
