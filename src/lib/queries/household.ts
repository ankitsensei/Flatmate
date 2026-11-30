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
    queryFn: async (): Promise<MyHousehold[]> => {
      const { data, error } = await supabase
        .from('household_members')
        .select(
          'role, household:households(id, name, timezone, created_by, archived_at, created_at, updated_at)',
        )
        .order('joined_at', { ascending: true });

      if (error) throw new Error(toUserMessage(error));
      return ((data ?? []) as unknown as { role: HouseholdRole; household: Household }[])
        .filter((row) => row.household)
        .map((row) => ({ ...row.household, role: row.role }));
    },
  });
}

export function useHousehold(householdId: string | null | undefined) {
  return useQuery({
    queryKey: qk.household(householdId ?? ''),
    enabled: !!householdId,
    queryFn: async (): Promise<Household> => {
      const { data, error } = await supabase
        .from('households')
        .select('id, name, timezone, created_by, archived_at, created_at, updated_at')
        .eq('id', householdId!)
        .maybeSingle();
      if (error) throw new Error(toUserMessage(error));
      if (!data) throw new Error("That household doesn't exist.");
      return data as Household;
    },
  });
}

/** Everyone living in the household, with their profile. */
export function useMembers(householdId: string | null | undefined) {
  return useQuery({
    queryKey: qk.members(householdId ?? ''),
    enabled: !!householdId,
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

/** Finds a member by id inside an already-loaded list (no extra request). */
export function useMemberName(members: Member[] | undefined, userId: string | null | undefined) {
  if (!userId) return 'Unknown';
  return members?.find((m) => m.user_id === userId)?.profile.full_name ?? 'Unknown';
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
      return data as { id: string; name: string };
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
      return data as { code: string; expires_at: string };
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
