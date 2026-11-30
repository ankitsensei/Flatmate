import { fireEvent, render, screen } from '@testing-library/react-native';

import InviteScreen from '@/app/(app)/household/invite';
import { useActiveHousehold } from '@/lib/household/active-household';
import {
  useActiveInvitations,
  useCreateInvitation,
  useRevokeInvitation,
} from '@/lib/queries/household';

/**
 * Regression: "Invite people" crashed.
 *
 * The screen is rendered here with the *real* shapes returned by
 * `useActiveInvitations` (household_invitations rows) and
 * `useCreateInvitation` (create_invitation's jsonb), so any field the screen
 * reads but the server never sends fails this test instead of the app.
 */

jest.mock('@/lib/queries/household', () => ({
  useActiveInvitations: jest.fn(),
  useCreateInvitation: jest.fn(),
  useRevokeInvitation: jest.fn(),
}));
jest.mock('@/lib/household/active-household', () => ({ useActiveHousehold: jest.fn() }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => undefined) }));

const mockHousehold = useActiveHousehold as jest.Mock;
const mockInvitations = useActiveInvitations as jest.Mock;
const mockCreate = useCreateInvitation as jest.Mock;
const mockRevoke = useRevokeInvitation as jest.Mock;

/** A live invitation row, exactly as `household_invitations` selects it. */
const invitationRow = {
  id: 'aaaaaaaa-0000-0000-0000-000000000001',
  code: 'K7QP2M',
  role: 'member',
  uses: 0,
  max_uses: 5,
  expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
  revoked_at: null,
  created_at: new Date().toISOString(),
};

function queryResult(data: unknown, isLoading = false) {
  return { data, isLoading, isError: false, error: null, isSuccess: !isLoading, refetch: jest.fn() };
}

/**
 * Exactly what `create_invitation` returns (supabase/migrations/
 * 00003_household_functions.sql: `jsonb_build_object('id', …, 'code', …,
 * 'expires_at', …, 'role', …)`).
 */
const createResult = {
  id: 'aaaaaaaa-0000-0000-0000-000000000009',
  code: 'NEW123',
  expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
  role: 'member',
};

function mutation(result: unknown = createResult) {
  return {
    mutateAsync: jest.fn(async () => result),
    isPending: false,
    reset: jest.fn(),
  };
}

describe('InviteScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockHousehold.mockReturnValue({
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
    mockCreate.mockReturnValue(mutation());
    mockRevoke.mockReturnValue(mutation());
  });

  it('renders with no invitations yet', async () => {
    mockInvitations.mockReturnValue(queryResult([]));

    await render(<InviteScreen />);
    expect(screen.getByText('No live invitations')).toBeTruthy();
    expect(screen.getByText('Create invite code')).toBeTruthy();
  });

  it('renders live invitation rows without crashing', async () => {
    mockInvitations.mockReturnValue(queryResult([invitationRow]));

    await render(<InviteScreen />);
    expect(screen.getByText('K7QP2M')).toBeTruthy();
    expect(screen.getByText(/0\/5 used/)).toBeTruthy();
    expect(screen.getByText('Revoke')).toBeTruthy();
  });

  it('shows the freshly created code after "Create invite code" is pressed', async () => {
    mockInvitations.mockReturnValue(queryResult([]));
    const created = mutation();
    mockCreate.mockReturnValue(created);

    await render(<InviteScreen />);
    await fireEvent.press(await screen.findByText('Create invite code'));

    // the RPC result is rendered as the big code + expiry line — and again as
    // the first row of the live list, so match every occurrence
    expect(created.mutateAsync).toHaveBeenCalled();
    expect((await screen.findAllByText('NEW123')).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/expires/i).length).toBeGreaterThan(0);
  });

  it('does not crash when the server returns no expires_at', async () => {
    mockInvitations.mockReturnValue(queryResult([]));
    mockCreate.mockReturnValue(mutation({ id: 'x', code: 'BROKEN' }));

    await render(<InviteScreen />);
    await fireEvent.press(await screen.findByText('Create invite code'));

    expect((await screen.findAllByText('BROKEN')).length).toBeGreaterThan(0);
    // an unparseable expiry renders a placeholder instead of throwing
    expect(screen.getAllByText(/soon/i).length).toBeGreaterThan(0);
    expect(screen.getByText('Create invite code')).toBeTruthy();
  });

  it('does not claim "No live invitations" when the list query failed', async () => {
    mockInvitations.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: new Error('Could not load invitations. Please try again.'),
      isSuccess: false,
      refetch: jest.fn(),
    });

    await render(<InviteScreen />);
    expect(screen.queryByText('No live invitations')).toBeNull();
    expect(await screen.findByText('Could not load invitations. Please try again.')).toBeTruthy();
  });

  it('shows a skeleton while the list loads', async () => {
    mockInvitations.mockReturnValue(queryResult(undefined, true));

    await render(<InviteScreen />);
    expect(screen.getByText('Create invite code')).toBeTruthy();
  });

  it('tells non-admins that admins only', async () => {
    mockHousehold.mockReturnValue({
      active: {
        id: '99999999-9999-9999-9999-999999999999',
        name: 'FlatMate Test Flat',
        timezone: 'Asia/Kolkata',
        role: 'member',
      },
      activeId: '99999999-9999-9999-9999-999999999999',
      households: [],
      isLoading: false,
      needsHousehold: false,
      select: jest.fn(),
      reload: jest.fn(),
    });
    mockInvitations.mockReturnValue(queryResult([]));

    await render(<InviteScreen />);
    expect(screen.getByText('Admins only')).toBeTruthy();
  });
});
