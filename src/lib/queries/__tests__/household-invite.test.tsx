import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { useCreateInvitation } from '@/lib/queries/household';
import { supabase } from '@/lib/supabase/client';

/**
 * Regression for the "Create invite code" crash.
 *
 * On the hosted database the RPC used to fail with
 * `{code: '42883', message: 'function gen_random_bytes(integer) does not exist'}`,
 * and a *malformed success payload* would have been handed straight to the
 * renderer (`data as { code, expires_at }`), which then threw
 * `RangeError: Invalid time value` on screen. Both cases must now reject with a
 * message a person can read — never SQL, never a crash.
 */

jest.mock('@/lib/supabase/client', () => ({ supabase: { rpc: jest.fn() } }));

const mockRpc = supabase.rpc as jest.Mock;

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { gcTime: Infinity },
    },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const HOUSEHOLD = '99999999-9999-9999-9999-999999999999';
const VALID_EXPIRES = '2026-12-07T21:03:20.795928+05:30';

describe('useCreateInvitation', () => {
  beforeEach(() => jest.clearAllMocks());

  it('returns the code and expires_at from a well-formed payload', async () => {
    mockRpc.mockResolvedValue({
      data: { id: 'x', code: 'QTVFESNZ4F', expires_at: VALID_EXPIRES, role: 'member' },
      error: null,
    });

    const { result } = await renderHook(() => useCreateInvitation(), { wrapper });

    await waitFor(async () => {
      const out = await result.current.mutateAsync({ householdId: HOUSEHOLD });
      expect(out).toEqual({ code: 'QTVFESNZ4F', expires_at: VALID_EXPIRES });
    });
  });

  it('rejects with a friendly message when expires_at is missing', async () => {
    mockRpc.mockResolvedValue({ data: { id: 'x', code: 'BROKEN' }, error: null });

    const { result } = await renderHook(() => useCreateInvitation(), { wrapper });

    await expect(
      result.current.mutateAsync({ householdId: HOUSEHOLD }),
    ).rejects.toThrow('Could not create an invite code. Please try again.');
  });

  it('rejects when the server returns null instead of a payload', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });

    const { result } = await renderHook(() => useCreateInvitation(), { wrapper });

    await expect(
      result.current.mutateAsync({ householdId: HOUSEHOLD }),
    ).rejects.toThrow('Could not create an invite code. Please try again.');
  });

  it('never leaks SQL internals for the 42883 failure', async () => {
    // Exactly what the hosted database returned before the fix.
    mockRpc.mockResolvedValue({
      data: null,
      error: { code: '42883', message: 'function gen_random_bytes(integer) does not exist' },
    });

    const { result } = await renderHook(() => useCreateInvitation(), { wrapper });

    try {
      await result.current.mutateAsync({ householdId: HOUSEHOLD });
      throw new Error('expected the mutation to reject');
    } catch (e) {
      const text = (e as Error).message;
      expect(text).not.toMatch(/gen_random_bytes|42883|function /i);
      expect(text).toMatch(/Something went wrong|try again/i);
    }
  });
});
