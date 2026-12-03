import { render, screen, userEvent, within } from '@testing-library/react-native';

import { CompleteSheet } from '@/components/task/CompleteSheet';
import { useOfflineQueue } from '@/lib/offline/queue';
import { useCompleteTask } from '@/lib/queries/tasks';
import { addDays, todayIn } from '@/lib/scheduling';
import type { Member } from '@/types/domain';

/**
 * Shared daily completion.
 *
 * Breakfast is assigned to Adarsh and Anmol. When anyone taps "Mark as done"
 * both flatmates must already be selected, the list must allow more than one
 * person, and clearing it must still record a completion (credited to the
 * person confirming).
 */

jest.mock('@/lib/queries/tasks', () => ({ useCompleteTask: jest.fn() }));
jest.mock('@/lib/offline/queue', () => ({
  useOfflineQueue: jest.fn(),
  newIdempotencyKey: jest.fn(() => 'test-idempotency-key'),
  enqueueCompletion: jest.fn(),
}));

const mockComplete = useCompleteTask as jest.Mock;
const mockOffline = useOfflineQueue as jest.Mock;

const HOUSEHOLD = '99999999-9999-9999-9999-999999999999';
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

let mutateAsync: jest.Mock;

function renderSheet(
  overrides: Partial<React.ComponentProps<typeof CompleteSheet>> = {},
) {
  return render(
    <CompleteSheet
      visible
      onClose={jest.fn()}
      householdId={HOUSEHOLD}
      taskId="t-breakfast"
      assignmentId="a-breakfast"
      completionDate="2026-12-02"
      title="Breakfast"
      category="food"
      scheduleType="daily_shared"
      members={members}
      currentUserId={ANKIT}
      assignedTo={[ADARSH, ANMOL]}
      {...overrides}
    />,
  );
}

/** The selectable chip for a member (the "Assigned to" badges are not chips). */
function chip(name: string) {
  const found = screen
    .getAllByRole('checkbox')
    .find((element) => within(element).queryByText(name));
  if (!found) throw new Error(`No selectable chip for ${name}`);
  return found;
}

describe('CompleteSheet for shared daily tasks', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mutateAsync = jest.fn(async () => ({}));
    mockComplete.mockReturnValue({ mutateAsync, isPending: false });
    mockOffline.mockReturnValue({ refresh: jest.fn() });
  });

  it('pre-selects the assigned flatmates and credits all of them', async () => {
    const user = userEvent.setup();
    await renderSheet();

    expect(chip('Adarsh').props.accessibilityState).toEqual({ checked: true });
    expect(chip('Anmol').props.accessibilityState).toEqual({ checked: true });
    expect(chip('Ankit').props.accessibilityState).toEqual({ checked: false });

    await user.press(screen.getByText('Confirm completion'));

    // One performer + one contributor: household_stats splits the point 50/50.
    expect(mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ performedBy: ADARSH, contributedBy: [ANMOL] }),
    );
  });

  it('allows adding and removing people', async () => {
    const user = userEvent.setup();
    await renderSheet();

    await user.press(chip('Ankit'));
    await user.press(chip('Adarsh'));
    await user.press(screen.getByText('Confirm completion'));

    expect(mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ performedBy: ANKIT, contributedBy: [ANMOL] }),
    );
  });

  it('is optional: clearing everyone credits the person confirming', async () => {
    const user = userEvent.setup();
    await renderSheet();

    await user.press(chip('Adarsh'));
    await user.press(chip('Anmol'));
    await user.press(screen.getByText('Confirm completion'));

    expect(mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ performedBy: ANKIT, contributedBy: [] }),
    );
  });

  it('keeps the single performer + optional helpers for other schedules', async () => {
    const user = userEvent.setup();
    await renderSheet({ scheduleType: 'rotation', rotationMemberId: ASHISH, assignedTo: [] });

    expect(screen.getByText('Who did it?')).toBeTruthy();
    expect(screen.getByText('Who helped? (optional)')).toBeTruthy();
    expect(screen.queryByText('Who did it? (optional)')).toBeNull();

    await user.press(screen.getByText('Confirm completion'));

    expect(mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ performedBy: ASHISH, contributedBy: [] }),
    );
  });

  it('can log a completion for a past date and drops the stale assignment id', async () => {
    const user = userEvent.setup();
    await renderSheet({ completionDate: '2026-12-01', timezone: 'UTC' });

    await user.press(screen.getByLabelText('Change completion date'));
    await user.press(screen.getByLabelText('Pick yesterday'));
    await user.press(screen.getByText('Confirm completion'));

    const yesterday = addDays(todayIn('UTC'), -1);
    expect(mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        assignmentId: null,
        completionDate: yesterday,
        performedAt: expect.any(String),
      }),
    );
  });

  it('keeps the assignment when the date is unchanged', async () => {
    const user = userEvent.setup();
    await renderSheet({ completionDate: '2026-12-01', timezone: 'UTC' });

    await user.press(screen.getByText('Confirm completion'));

    expect(mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        assignmentId: 'a-breakfast',
        completionDate: '2026-12-01',
      }),
    );
  });
});
