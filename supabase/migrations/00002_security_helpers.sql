-- ============================================================================
-- FlatMate — 00002_security_helpers.sql
-- SECURITY DEFINER helpers used by Row Level Security policies.
-- They must be SECURITY DEFINER so that reading household_members does not
-- recurse through its own RLS policies.
-- ============================================================================

create or replace function public.is_household_member(p_household_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.household_members m
    where m.household_id = p_household_id
      and m.user_id = auth.uid()
  );
$$;

create or replace function public.is_household_admin(p_household_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.household_members m
    where m.household_id = p_household_id
      and m.user_id = auth.uid()
      and m.role = 'admin'
  );
$$;

-- True when the caller can see the other profile because they live together.
create or replace function public.shares_household_with(p_other_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.household_members mine
    join public.household_members theirs
      on theirs.household_id = mine.household_id
     and theirs.user_id = p_other_id
    where mine.user_id = auth.uid()
  ) or auth.uid() = p_other_id;
$$;

-- Is a given user a member of the given household? (used by server logic)
create or replace function public.is_member_of(p_user_id uuid, p_household_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.household_members
    where household_id = p_household_id and user_id = p_user_id
  );
$$;

grant execute on function public.is_household_member(uuid) to authenticated, anon;
grant execute on function public.is_household_admin(uuid) to authenticated, anon;
grant execute on function public.shares_household_with(uuid) to authenticated, anon;
grant execute on function public.is_member_of(uuid, uuid) to authenticated, anon;
