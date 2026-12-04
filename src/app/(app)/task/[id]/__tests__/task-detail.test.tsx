import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import TaskDetailScreen from '@/app/(app)/task/[id]/index';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useActiveHousehold } from '@/lib/household/active-household';
import { useMembers } from '@/lib/queries/household';
import { addDays, todayIn } from '@/lib/scheduling';
import {
  materializeNotice,
  useCoverAssignment,
  useDayAssignments,
  useManageRotation,
  useMaterializeAssignments,
  useRotation,
  useSetTaskState,
  useSwapAssignmentMembers,
  useTask,
  useTaskHistory,
  useUndoCompletion,
  useCompleteTask,
  useDeleteTask,
} from '@/lib/queries/tasks';
import { useOfflineQueue } from '@/lib/offline/queue';
import type { CompletionWithRelations, TaskWithSchedule } from '@/lib/queries/tasks';
import type { Member } from '@/types/domain';

/**
 * The task screen is the app's most-rendered detail page, and it now also
 * mounts the cover / swap sheet. This test drives the exact path a person
 * takes — open the task → ⋯ More → "Reassign an occurrence" — so a crash in
 * that path fails here instead of on a phone.
 */

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({ id: 'task-1' })),
  Stack: { Screen: () => null },
}));
jest.mock('@/lib/queries/tasks', () => ({
  useTask: jest.fn(),
  useTaskHistory: jest.fn(),
  useRotation: jest.fn(),
  useUndoCompletion: jest.fn(),
  useSetTaskState: jest.fn(),
  useManageRotation: jest.fn(),
  useMaterializeAssignments: jest.fn(),
  useDayAssignments: jest.fn(),
  useCoverAssignment: jest.fn(),
  useSwapAssignmentMembers: jest.fn(),
  useCompleteTask: jest.fn(),
  useDeleteTask: jest.fn(),
  materializeNotice: jest.fn(() => null),
}));
jest.mock('@/lib/queries/household', () => ({ useMembers: jest.fn() }));
jest.mock('@/lib/household/active-household', () => ({ useActiveHousehold: jest.fn() }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: jest.fn() }));
jest.mock('@/lib/offline/queue', () => ({
  useOfflineQueue: jest.fn(),
  newIdempotencyKey: jest.fn(() => 'task-detail-key'),
  enqueueCompletion: jest.fn(),
}));

const mockTask = useTask as jest.Mock;
const mockHistory = useTaskHistory as jest.Mock;
const mockRotation = useRotation as jest.Mock;
const mockMembers = useMembers as jest.Mock;
const mockHousehold = useActiveHousehold as jest.Mock;
const mockDay = useDayAssignments as jest.Mock;
const mockMaterialize = useMaterializeAssignments as jest.Mock;
const mockCover = useCoverAssignment as jest.Mock;
const mockSwap = useSwapAssignmentMembers as jest.Mock;
const mockOffline = useOfflineQueue as jest.Mock;
const mockUndo = useUndoCompletion as jest.Mock;
const mockSetState = useSetTaskState as jest.Mock;
const mockManage = useManageRotation as jest.Mock;
const mockComplete = useCompleteTask as jest.Mock;
const mockDelete = useDeleteTask as jest.Mock;
const mockAuth = useAuth as jest.Mock;

const HOUSEHOLD = '99999999-9999-9999-9999-999999999999';
const ANKIT = '11111111-1111-1111-1111-111111111111';
const ASHISH = '22222222-2222-2222-2222-222222222222';

const members: Member[] = [
  { user_id: ANKIT, full_name: 'Ankit' },
  { user_id: ASHISH, full_name: 'Ashish' },
].map(
  (m): Member => ({
    household_id: HOUSEHOLD,
    user_id: m.user_id,
    role: 'admin',
    nickname: null,
    joined_at: '2026-01-01T00:00:00.000Z',
    profile: { id: m.user_id, full_name: m.full_name, avatar_url: null, email: 'x@example.com' },
  }),
);

function task(scheduleType: 'daily_shared' | 'rotation' | 'fixed_weekly') {
  return {
    id: 'task-1',
    household_id: HOUSEHOLD,
    title: 'Breakfast',
    description: null,
    category: 'food',
    icon: 'utensils',
    color: '#10b981',
    schedule_type: scheduleType,
    state: 'active',
    start_date: '2026-12-01',
    end_date: null,
    archived_at: null,
    created_by: ANKIT,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    schedule: {
      id: 'sched-1',
      kind: scheduleType,
      config: {},
      reminder_enabled: false,
      reminder_time: '08:00',
      version: 1,
    },
  } as unknown as TaskWithSchedule;
}

const completion: CompletionWithRelations = {
  id: 'c-1',
  household_id: HOUSEHOLD,
  task_id: 'task-1',
  assignment_id: null,
  completion_date: '2026-12-01',
  performed_at: '2026-12-01T08:00:00.000Z',
  assigned_to: [ANKIT],
  completed_by: ANKIT,
  performed_by: ANKIT,
  status: 'completed',
  notes: null,
  corrects: null,
  corrected_by: null,
  corrected_at: null,
  created_at: '2026-12-01T08:00:00.000Z',
  contributors: [ASHISH],
};

/** Today's pending occurrence of the task under test. */
function occurrence(assignees: string[], status: 'pending' | 'completed' = 'pending') {
  return {
    id: 'a-1',
    household_id: HOUSEHOLD,
    task_id: 'task-1',
    assigned_date: '2026-12-01',
    status,
    due_time: null,
    completed_at: null,
    completed_by: null,
    schedule_version: 1,
    assignees,
  };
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
  return { mutateAsync: jest.fn(async () => ({})), isPending: false, reset: jest.fn(), error: null };
}

function stub(
  scheduleType: 'daily_shared' | 'rotation' | 'fixed_weekly',
  role: 'admin' | 'member' = 'admin',
  viewerId = ANKIT,
) {
  const taskUnderTest = task(scheduleType);
  // A member may be looking at a task they created before creation became
  // admin-only; that must not resurrect a delete button for them.
  taskUnderTest.created_by = viewerId;
  mockTask.mockReturnValue(query(taskUnderTest));
  mockHistory.mockReturnValue(query([completion]));
  mockRotation.mockReturnValue(
    query(
      scheduleType === 'rotation'
        ? {
            task_id: 'task-1',
            household_id: HOUSEHOLD,
            member_ids: [ASHISH, ANKIT],
            current_index: 0,
            current_member_id: ASHISH,
            version: 3,
            last_completed_at: null,
            last_completed_by: null,
          }
        : null,
    ),
  );
  mockMembers.mockReturnValue(query(members));
  mockHousehold.mockReturnValue({
    active: { id: HOUSEHOLD, name: 'We4', timezone: 'Asia/Kolkata', role },
    activeId: HOUSEHOLD,
    households: [{ id: HOUSEHOLD, name: 'We4', role }],
    needsHousehold: false,
  });
  mockMaterialize.mockReturnValue(query(null));
  mockDay.mockReturnValue(query([]));
  mockCover.mockReturnValue(mutation());
  mockSwap.mockReturnValue(mutation());
  mockUndo.mockReturnValue(mutation());
  mockSetState.mockReturnValue(mutation());
  mockManage.mockReturnValue(mutation());
  mockComplete.mockReturnValue(mutation());
  mockDelete.mockReturnValue(mutation());
  mockAuth.mockReturnValue({ user: { id: viewerId }, profile: null });
  mockOffline.mockReturnValue({ isOnline: true, pendingCount: 0, refresh: jest.fn() });
}

describe('TaskDetailScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockHistory.mockReturnValue(query([]));
    (materializeNotice as jest.Mock).mockReturnValue(null);
  });

  it('renders the task, its last completion and its history', async () => {
    stub('daily_shared');

    await render(<TaskDetailScreen />);

    expect(await screen.findByText('Breakfast')).toBeTruthy();
    // Shared chores credit every selected person as a doer.
    expect(screen.getByText('Ankit & Ashish')).toBeTruthy();
    expect(screen.getByText('Undo last completion')).toBeTruthy();
    expect(screen.getByText('History')).toBeTruthy();
  });

  it('offers "Reassign an occurrence" for a shared task and opens the sheet', async () => {
    stub('daily_shared');
    // Ankit is responsible; Ashish is free to take over.
    mockDay.mockReturnValue(query([occurrence([ANKIT])]));

    await render(<TaskDetailScreen />);

    await fireEvent.press(await screen.findByLabelText('More task actions'));
    const action = await screen.findByText('Reassign an occurrence');
    await fireEvent.press(action);

    // The cover sheet is now on screen with both ways to move somebody.
    expect(await screen.findByText('Cover for someone')).toBeTruthy();
    expect(screen.getByText('Swap with a task')).toBeTruthy();
    expect(screen.getByText("Who can't make it?")).toBeTruthy();
  });

  it('does not offer reassignment for a rotation task', async () => {
    stub('rotation');

    await render(<TaskDetailScreen />);

    await fireEvent.press(await screen.findByLabelText('More task actions'));

    expect(await screen.findByText('Edit task')).toBeTruthy();
    expect(screen.queryByText('Reassign an occurrence')).toBeNull();
  });

  it('deletes a task after a destructive confirmation', async () => {
    stub('daily_shared');
    const mutateAsync = jest.fn(async () => ({ id: 'task-1' }));
    mockDelete.mockReturnValue({ mutateAsync, isPending: false, reset: jest.fn(), error: null });

    await render(<TaskDetailScreen />);

    await fireEvent.press(await screen.findByLabelText('More task actions'));
    await fireEvent.press(await screen.findByText('Delete task'));
    expect(await screen.findByText('Delete this task permanently?')).toBeTruthy();
    await fireEvent.press(await screen.findByText('Delete forever'));

    expect(mutateAsync).toHaveBeenCalledWith({ taskId: 'task-1', householdId: HOUSEHOLD });
    expect(router.replace).toHaveBeenCalledWith('/(app)/(tabs)/tasks');
  });

  it('shows a visible delete button in the danger zone for admins', async () => {
    stub('daily_shared');

    await render(<TaskDetailScreen />);

    expect(await screen.findByText('Danger zone')).toBeTruthy();
    expect(screen.getByText('Delete task permanently')).toBeTruthy();
  });

  it('hides every delete affordance from non-admin members, even the creator', async () => {
    stub('daily_shared', 'member', ASHISH);

    await render(<TaskDetailScreen />);

    expect(await screen.findByText('Breakfast')).toBeTruthy();
    expect(screen.queryByText('Danger zone')).toBeNull();
    expect(screen.queryByText('Delete task permanently')).toBeNull();

    await fireEvent.press(screen.getByLabelText('More task actions'));
    expect(await screen.findByText('Edit task')).toBeTruthy();
    expect(screen.queryByText('Delete task')).toBeNull();
    expect(
      screen.getByText(/Only flat admins can create or delete tasks/),
    ).toBeTruthy();
  });

  it('logs a completion for a past date from the detail screen', async () => {
    stub('fixed_weekly');
    const mutateAsync = jest.fn(async () => ({ duplicate: false }));
    mockComplete.mockReturnValue({ mutateAsync, isPending: false });

    await render(<TaskDetailScreen />);

    await fireEvent.press(await screen.findByLabelText('Mark this task done'));
    await fireEvent.press(await screen.findByLabelText('Change completion date'));
    await fireEvent.press(await screen.findByLabelText('Pick yesterday'));
    await fireEvent.press(await screen.findByText('Confirm completion'));

    const yesterday = addDays(todayIn('Asia/Kolkata'), -1);
    expect(mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        taskId: 'task-1',
        assignmentId: null,
        completionDate: yesterday,
        performedAt: expect.any(String),
      }),
    );
  });

  it('renders without the cover sheet when the task has no occurrence today', async () => {
    stub('daily_shared');
    mockDay.mockReturnValue(query([]));

    await render(<TaskDetailScreen />);

    await fireEvent.press(await screen.findByLabelText('More task actions'));
    await fireEvent.press(await screen.findByText('Reassign an occurrence'));

    expect(await screen.findByText('Nothing to move today')).toBeTruthy();
  });
});
