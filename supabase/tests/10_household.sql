-- ============================================================================
-- TEST: authentication, household membership, invitations, RLS isolation
-- ============================================================================
select public.test_reset();
select public.test_seed();

-- An outsider who belongs to a different household.
insert into auth.users (id, email, raw_user_meta_data)
values ('55555555-5555-5555-5555-555555555555', 'outsider@example.com', '{"full_name":"Outsider"}')
on conflict (id) do nothing;

insert into public.households (id, name, created_by)
values ('88888888-8888-8888-8888-888888888888', 'Other Flat', '55555555-5555-5555-5555-555555555555')
on conflict (id) do nothing;

-- Profile bootstrap works through the auth.users trigger.
select public.assert_true(
  (select count(*) from public.profiles where id = '11111111-1111-1111-1111-111111111111') = 1,
  'profile row is created automatically on sign up');

select public.assert_eq(
  (select full_name from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  'Ankit'::text,
  'sign up metadata becomes the display name');

-- ── Ankit (admin) ────────────────────────────────────────────────────────────
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';

select public.assert_eq(
  (select count(*) from public.households)::int, 1,
  'a member only sees their own household');

select public.assert_eq(
  (select count(*) from public.household_members)::int, 4,
  'a member sees every member of their household');

select public.assert_true(
  public.is_household_admin('99999999-9999-9999-9999-999999999999'),
  'the creator is an admin');

select public.assert_true(
  (select role = 'admin' from public.household_members
    where household_id = '99999999-9999-9999-9999-999999999999'
      and user_id = '11111111-1111-1111-1111-111111111111'),
  'creator role persisted as admin');

-- ── invitations ─────────────────────────────────────────────────────────────
select public.assert_true(
  jsonb_exists(public.create_invitation(
     '99999999-9999-9999-9999-999999999999', 3600, null, 'member'), 'code'),
  'an admin can create an invitation');

-- The generator must work on a search_path that has NO extension schema
-- (Supabase keeps pgcrypto in `extensions`, which security definer functions
-- with `search_path = public, pg_temp` cannot see). It previously called
-- gen_random_bytes() and died with 42883 on the hosted database.
select public.assert_eq(
  length(public.gen_invite_code(10)), 10,
  'gen_invite_code returns exactly 10 characters');

select public.assert_eq(
  length(public.gen_invite_code(3)), 3,
  'gen_invite_code honours the requested length');

select public.assert_true(
  public.gen_invite_code(10) ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{10}$',
  'gen_invite_code only uses the unambiguous alphabet (no empty characters)');

select public.assert_true(
  (public.create_invitation(
     '99999999-9999-9999-9999-999999999999', 3600, null, 'member') ->> 'code')
    ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{10}$',
  'create_invitation returns a well-formed code and a parseable payload');

-- Non-admin must not be able to invite.
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$
begin
  begin
    perform public.create_invitation('99999999-9999-9999-9999-999999999999', 3600, null, 'member');
    raise exception 'ASSERTION FAILED: a plain member must not create invitations';
  exception when others then
    if sqlerrm like '%ASSERTION FAILED%' then raise; end if;
    raise notice 'ok - a plain member cannot create invitations (%)', sqlerrm;
  end;
end
$$;

reset role;

-- ── the outsider joins with the generated code ───────────────────────────────
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
set role authenticated;

select public.assert_eq(
  (select count(*) from public.households)::int, 1,
  'the outsider cannot see other people''s households');

do $$
declare
  v_code text;
  v_result jsonb;
begin
  -- steal the code as the household admin, then join as the outsider
  reset role;
  select code into v_code
  from public.household_invitations
  where household_id = '99999999-9999-9999-9999-999999999999'
    and revoked_at is null
  order by created_at desc limit 1;
  set role authenticated;

  v_result := public.join_household(v_code);
  perform public.assert_true(v_result ->> 'household_id' = '99999999-9999-9999-9999-999999999999',
                              'joining with a valid code returns the household id');
end
$$;

select public.assert_eq(
  (select count(*) from public.households)::int, 2,
  'after joining, both households are visible');

select public.assert_eq(
  (select count(*) from public.household_members
    where household_id = '99999999-9999-9999-9999-999999999999')::int, 5,
  'the household now has five members');

-- Expired / invalid codes are rejected.
do $$
begin
  begin
    perform public.join_household('NOPE-NOPE-NOPE');
    raise exception 'ASSERTION FAILED: an invalid code must be rejected';
  exception when others then
    if sqlerrm like '%ASSERTION FAILED%' then raise; end if;
    if sqlerrm <> 'invitation_not_found' then
      raise exception 'ASSERTION FAILED: expected invitation_not_found, got %', sqlerrm;
    end if;
    raise notice 'ok - an unknown invitation code is rejected';
  end;
end
$$;

-- ── a member of one household must not be able to touch another ─────────────
-- Remove the outsider from the test household again to restore isolation.
reset role;
delete from public.household_members
where household_id = '99999999-9999-9999-9999-999999999999'
  and user_id = '55555555-5555-5555-5555-555555555555';
set role authenticated;

update public.households set name = 'hacked'
where id = '99999999-9999-9999-9999-999999999999';

select public.assert_eq(
  (select count(*) from public.households where id = '99999999-9999-9999-9999-999999999999')::int, 0,
  'RLS blocked an update to another household (row not visible)');

-- Direct writes to engine-owned tables are denied by RLS.
do $$
begin
  begin
    insert into public.rotation_states (task_id, household_id, member_ids, current_member_id)
    values (gen_random_uuid(), '99999999-9999-9999-9999-999999999999', '{}', '11111111-1111-1111-1111-111111111111');
    raise exception 'ASSERTION FAILED: direct insert into rotation_states must be denied';
  exception when others then
    if sqlerrm like '%ASSERTION FAILED%' then raise; end if;
    raise notice 'ok - direct writes to engine tables are denied (%)', sqlerrm;
  end;
end
$$;

reset role;

select public.assert_eq(
  (select name from public.households where id = '99999999-9999-9999-9999-999999999999'),
  'FlatMate Test Flat'::text,
  'the cross-household UPDATE did not change anything');

select public.assert_eq(
  (select name from public.households where id = '88888888-8888-8888-8888-888888888888'),
  'Other Flat'::text,
  'the outsider''s own household was left alone');

-- ── the last admin cannot be demoted or removed ───────────────────────────────
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;

select public.assert_eq(
  (select count(*) from public.household_members
    where household_id = '88888888-8888-8888-8888-888888888888')::int, 0,
  'a stranger cannot even see another household''s members');

reset role;

set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
set role authenticated;

do $$
begin
  begin
    perform public.set_member_role('88888888-8888-8888-8888-888888888888',
                                   '55555555-5555-5555-5555-555555555555', 'member');
    raise exception 'ASSERTION FAILED: the last admin was allowed to demote themselves';
  exception when others then
    if sqlerrm like '%ASSERTION FAILED%' then raise; end if;
    raise notice 'ok - the last admin cannot be demoted (%)', sqlerrm;
  end;
end
$$;

do $$
begin
  begin
    perform public.remove_member('88888888-8888-8888-8888-888888888888',
                                  '55555555-5555-5555-5555-555555555555');
    raise exception 'ASSERTION FAILED: the last admin was allowed to leave';
  exception when others then
    if sqlerrm like '%ASSERTION FAILED%' then raise; end if;
    raise notice 'ok - the last admin cannot be removed (%)', sqlerrm;
  end;
end
$$;

reset role;

