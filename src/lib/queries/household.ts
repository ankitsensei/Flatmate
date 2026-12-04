import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { qk } from '@/lib/queries/keys';
import { supabase } from '@/lib/supabase/client';
import { toUserMessage } from '@/lib/supabase/errors';
import type { Household, HouseholdRole, Member, Profile } from '@/types/domain';

/** A household the signed-in user belongs to, with their own role in it. */
export type MyHousehold = Household & { role: HouseholdRole };

/**
 * Households the signed-in user is a member of.
 * RLS guarantees this can only ever be *their* households.
 */
export function useHouseholds(userId: string | null | undefined) {
  return useQuery({
    queryKey: qk.households(userId ?? 'anonymous'),
    enabled: !!userId,
    // The flat list only changes when the user joins/leaves or an admin
    // renames the flat; those mutations invalidate this key explicitly.
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<MyHousehold[]> => {
      const { data, error } = await supabase
        .from('household_members')
        .select(
          'role, household:households(id, name, timezone, created_by, archived_at, created_at, updated_at)',
        )
        // RLS lets a member see everyone else in the flat, so without this
        // filter the query returns one row per flatmate and the switcher
        // shows the same household several times.
        .eq('user_id', userId!)
        .order('joined_at', { ascending: true });

      if (error) throw new Error(toUserMessage(error));

      // One membership per flat is enforced in the database, but a malformed
      // embed or an old cached response must never reach the UI twice: the
      // switcher keys rows by household id, so duplicates break React keys.
      const rows = (data ?? []) as unknown as {
        role: HouseholdRole;
        household: Household | null;
      }[];
      const byId = new Map<string, MyHousehold>();
      for (const row of rows) {
        if (!row.household) continue;
        byId.set(row.household.id, { ...row.household, role: row.role });
      }
      return [...byId.values()];
    },
  });
}

/** Everyone living in the household, with their profile. */
export function useMembers(householdId: string | null | undefined) {
  return useQuery({
    queryKey: qk.members(householdId ?? ''),
    enabled: !!householdId,
    // Membership changes are rare and invalidate this key when they happen.
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Member[]> => {
      const { data, error } = await supabase
        .from('household_members')
        .select(
          'household_id, user_id, role, nickname, joined_at, profile:profiles(id, full_name, avatar_url, email)',
        )
        .eq('household_id', householdId!)
        .order('joined_at', { ascending: true });

      if (error) throw new Error(toUserMessage(error));
      const rows = (data ?? []) as unknown as (Omit<Member, 'profile'> & {
        profile: Pick<Profile, 'id' | 'full_name' | 'avatar_url' | 'email'> | null;
      })[];

      return rows
        .filter((r) => r.profile)
        .map((r) => ({ ...r, profile: r.profile! }));
    },
  });
}

export function useActiveInvitations(householdId: string | null | undefined) {
  return useQuery({
    queryKey: qk.invitations(householdId ?? ''),
    enabled: !!householdId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('household_invitations')
        .select('id, code, role, uses, max_uses, expires_at, revoked_at, created_at')
        .eq('household_id', householdId!)
        .is('revoked_at', null)
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false });

      if (error) throw new Error(toUserMessage(error));
      return (data ?? []) as unknown as {
        id: string;
        code: string;
        role: HouseholdRole;
        uses: number;
        max_uses: number;
        expires_at: string;
        revoked_at: string | null;
        created_at: string;
      }[];
    },
  });
}

// ── Mutations ────────────────────────────────────────────────────────────────

export function useCreateHousehold() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ name, timezone }: { name: string; timezone?: string }) => {
      const { data, error } = await supabase.rpc('create_household', {
        p_name: name,
        p_timezone: timezone ?? null,
      });
      if (error) {
        // Keep the raw server error visible to the developer in Metro.
        if (__DEV__) console.warn('[create_household]', error.code, error.message);
        throw new Error(toUserMessage(error));
      }
      return data as { id: string };
    },
    onSuccess: (data) => {
      void qc.invalidateQueries({ queryKey: ['households'] });
      return data;
    },
  });
}

export function useJoinHousehold() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (code: string) => {
      const { data, error } = await supabase.rpc('join_household', { p_code: code });
      if (error) throw new Error(toUserMessage(error));
      // join_household returns household_id / role / already_member (00003).
      return data as { household_id: string; role: HouseholdRole; already_member: boolean };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['households'] });
    },
  });
}

export function useUpdateHousehold() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      householdId,
      name,
      timezone,
    }: {
      householdId: string;
      name?: string;
      timezone?: string;
    }) => {
      const { error } = await supabase.rpc('update_household', {
        p_household_id: householdId,
        p_name: name ?? null,
        p_timezone: timezone ?? null,
      });
      if (error) throw new Error(toUserMessage(error));
    },
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: qk.household(vars.householdId) });
      void qc.invalidateQueries({ queryKey: ['households'] });
    },
  });
}

export function useCreateInvitation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ householdId, ttlSeconds }: { householdId: string; ttlSeconds?: number }) => {
      const { data, error } = await supabase.rpc('create_invitation', {
        p_household_id: householdId,
        p_ttl_seconds: ttlSeconds ?? 604800,
      });
      if (error) throw new Error(toUserMessage(error));

      // Never hand an unvalidated payload to the renderer: a malformed RPC
      // result must surface as a friendly error, not a red screen.
      const payload = data as { code?: unknown; expires_at?: unknown } | null;
      if (
        !payload ||
        typeof payload.code !== 'string' ||
        payload.code.length === 0 ||
        typeof payload.expires_at !== 'string' ||
        Number.isNaN(new Date(payload.expires_at).getTime())
      ) {
        throw new Error('Could not create an invite code. Please try again.');
      }
      return { code: payload.code, expires_at: payload.expires_at };
    },
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: qk.invitations(vars.householdId) });
    },
  });
}

export function useRevokeInvitation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ invitationId, householdId }: { invitationId: string; householdId: string }) => {
      const { error } = await supabase.rpc('revoke_invitation', { p_invitation_id: invitationId });
      if (error) throw new Error(toUserMessage(error));
    },
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: qk.invitations(vars.householdId) });
    },
  });
}

export function useRemoveMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ householdId, userId }: { householdId: string; userId: string }) => {
      const { error } = await supabase.rpc('remove_member', {
        p_household_id: householdId,
        p_user_id: userId,
      });
      if (error) throw new Error(toUserMessage(error));
    },
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: qk.members(vars.householdId) });
      void qc.invalidateQueries({ queryKey: ['households'] });
    },
  });
}

export function useSetMemberRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      householdId,
      userId,
      role,
    }: {
      householdId: string;
      userId: string;
      role: HouseholdRole;
    }) => {
      const { error } = await supabase.rpc('set_member_role', {
        p_household_id: householdId,
        p_user_id: userId,
        p_role: role,
      });
      if (error) throw new Error(toUserMessage(error));
    },
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: qk.members(vars.householdId) });
    },
  });
}
