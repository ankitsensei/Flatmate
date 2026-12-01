-- ============================================================================
-- Shared assertion helpers for the FlatMate SQL test suite.
-- Run as a superuser BEFORE `set role authenticated`.
-- ============================================================================
create or replace function public.assert_true(p_ok boolean, p_message text)
returns void
language plpgsql
as $$
begin
  if p_ok is distinct from true then
    raise exception 'ASSERTION FAILED: %', p_message;
  end if;
  raise notice 'ok - %', p_message;
end;
$$;

create or replace function public.assert_eq(p_actual anyelement, p_expected anyelement, p_message text)
returns void
language plpgsql
as $$
begin
  if p_actual is distinct from p_expected then
    raise exception 'ASSERTION FAILED: % (expected %, got %)', p_message, p_expected, p_actual;
  end if;
  raise notice 'ok - %', p_message;
end;
$$;

-- "Today" as the test household (Asia/Kolkata) sees it.
create or replace function public.test_today()
returns date
language sql
stable
as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- A private household so a test's numbers can never be polluted by another
-- test file that ran earlier against the same database.
create or replace function public.test_household(p_id uuid, p_name text default 'Isolated Flat')returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.households (id, name, timezone, created_by)
  values (p_id, p_name, 'Asia/Kolkata', '11111111-1111-1111-1111-111111111111')
  on conflict (id) do nothing;

  insert into public.household_members (household_id, user_id, role)
  values
    (p_id, '11111111-1111-1111-1111-111111111111', 'admin'),
    (p_id, '22222222-2222-2222-2222-222222222222', 'member'),
    (p_id, '33333333-3333-3333-3333-333333333333', 'member'),
    (p_id, '44444444-4444-4444-4444-444444444444', 'member')
  on conflict (household_id, user_id) do nothing;

  return p_id;
end;
$$;

-- Wipes all application data (keeps auth.users + profiles) so every test file
-- starts from a known state and the suite is safely re-runnable.
create or replace function public.test_reset()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Test-only reset: temporarily disable row triggers so the fixture can be
  -- wiped in one go. This is superuser-gated (session_replication_role),
  -- so an app client could never use it.
  set local session_replication_role = replica;

  delete from public.activity_logs;
  delete from public.rotation_history;
  delete from public.rotation_states;
  delete from public.task_completion_contributors;
  delete from public.task_completions;
  delete from public.assignment_covers;
  delete from public.task_assignment_assignees;
  delete from public.task_assignments;
  delete from public.task_schedules;
  delete from public.tasks;
  delete from public.household_invitations;
  delete from public.notification_preferences;
  delete from public.device_push_tokens;
  delete from public.household_members;
  delete from public.households;
end;
$$;

-- Test fixture: a household with the four FlatMate members.
create or replace function public.test_seed()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user1 uuid := '11111111-1111-1111-1111-111111111111';
  v_user2 uuid := '22222222-2222-2222-2222-222222222222';
  v_user3 uuid := '33333333-3333-3333-3333-333333333333';
  v_user4 uuid := '44444444-4444-4444-4444-444444444444';
  v_household uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (v_user1, 'ankit@example.com',  '{"full_name":"Ankit"}'::jsonb),
    (v_user2, 'adarsh@example.com', '{"full_name":"Adarsh"}'::jsonb),
    (v_user3, 'anmol@example.com',  '{"full_name":"Anmol"}'::jsonb),
    (v_user4, 'ashish@example.com', '{"full_name":"Ashish"}'::jsonb)
  on conflict (id) do nothing;

  insert into public.households (id, name, timezone, created_by)
  values ('99999999-9999-9999-9999-999999999999', 'FlatMate Test Flat', 'Asia/Kolkata', v_user1)
  on conflict (id) do nothing;

  v_household := '99999999-9999-9999-9999-999999999999';

  -- keep the fixture exactly four members no matter what earlier tests did
  delete from public.household_members
  where household_id = v_household
    and user_id not in (v_user1, v_user2, v_user3, v_user4);

  insert into public.household_members (household_id, user_id, role)
  values
    (v_household, v_user1, 'admin'),
    (v_household, v_user2, 'member'),
    (v_household, v_user3, 'member'),
    (v_household, v_user4, 'member')
  on conflict (household_id, user_id) do nothing;

  return jsonb_build_object(
    'household_id', v_household,
    'ankit', v_user1,
    'adarsh', v_user2,
    'anmol', v_user3,
    'ashish', v_user4
  );
end;
$$;
