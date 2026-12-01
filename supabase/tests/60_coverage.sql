-- ============================================================================
-- TEST: cover / swap — one occurrence, several people, responsibility moves
--       without touching the recorded history.
--
-- Scenario modelled after the real request:
--   Breakfast (daily) = Anmol + Adarsh.  Dinner (daily) = Ankit + Ashish.
--   Adarsh is out → Ankit does breakfast in his place, and Adarsh does dinner
--   in Ankit's place.
-- ============================================================================
select public.test_reset();
select public.test_seed();
select public.test_household('77770000-0000-0000-0000-000000000006', 'Coverage Flat');

-- An outsider who belongs to no household of ours.
insert into auth.users (id, email, raw_user_meta_data)
values ('55555555-5555-5555-5555-555555555555', 'outsider@example.com', '{"full_name":"Outsider"}')
on conflict (id) do nothing;

set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;

do $$
declare
  v_h          uuid := '77770000-0000-0000-0000-000000000006';
  v_ankit      uuid := '11111111-1111-1111-1111-111111111111';
  v_adarsh     uuid := '22222222-2222-2222-2222-222222222222';
  v_anmol      uuid := '33333333-3333-3333-3333-333333333333';
  v_ashish     uuid := '44444444-4444-4444-4444-444444444444';
  v_outsider   uuid := '55555555-5555-5555-5555-555555555555';
  v_breakfast  uuid;
  v_dinner     uuid;
  v_today      uuid;
  v_tomorrow   uuid;
  v_dinner_t   uuid;
  v_break_t    uuid;
  v_n          int;
  v_result     jsonb;
  v_result_id  uuid;
begin
  -- ── setup: two two-person daily tasks ─────────────────────────────────────
  select (public.save_task(
    p_household_id => v_h,
    p_title => 'Breakfast',
    p_category => 'food',
    p_schedule_type => 'daily_shared',
    p_start_date => public.test_today(),
    p_config => jsonb_build_object('memberIds', to_jsonb(array[v_anmol, v_adarsh]))
  ) ->> 'id')::uuid into v_breakfast;

  select (public.save_task(
    p_household_id => v_h,
    p_title => 'Dinner',
    p_category => 'food',
    p_schedule_type => 'daily_shared',
    p_start_date => public.test_today(),
    p_config => jsonb_build_object('memberIds', to_jsonb(array[v_ankit, v_ashish]))
  ) ->> 'id')::uuid into v_dinner;

  perform public.materialize_assignments(v_h, public.test_today(), public.test_today() + 1);

  select id into v_today    from public.task_assignments where task_id = v_breakfast and assigned_date = public.test_today();
  select id into v_break_t  from public.task_assignments where task_id = v_breakfast and assigned_date = public.test_today() + 1;
  select id into v_tomorrow from public.task_assignments where task_id = v_dinner    and assigned_date = public.test_today() + 1;
  -- today's dinner is v_dinner_today, found through the same lookup
  select id into v_dinner_t from public.task_assignments where task_id = v_dinner and assigned_date = public.test_today();

  perform public.assert_true(v_today is not null, 'today''s breakfast occurrence exists');
  perform public.assert_true(v_dinner_t is not null, 'today''s dinner occurrence exists');
  perform public.assert_true(v_break_t is not null, 'tomorrow''s breakfast occurrence exists');
  perform public.assert_true(v_tomorrow is not null, 'tomorrow''s dinner occurrence exists');

  -- ── a task can be done by two people ──────────────────────────────────────
  perform public.assert_eq(
    (select count(*) from public.task_assignment_assignees where assignment_id = v_today)::int, 2,
    'breakfast starts with two responsible people');

  -- ── cover: Ankit does breakfast in Adarsh's place ──────────────────────────
  v_result := public.cover_assignment(v_today, v_adarsh, v_ankit);

  perform public.assert_eq(
    (select count(*) from public.task_assignment_assignees where assignment_id = v_today)::int, 2,
    'covering keeps the occurrence two-person (one out, one in)');
  perform public.assert_true(
    exists (select 1 from public.task_assignment_assignees
            where assignment_id = v_today and user_id = v_ankit),
    'the covering person is now responsible');
  perform public.assert_true(
    not exists (select 1 from public.task_assignment_assignees
                where assignment_id = v_today and user_id = v_adarsh),
    'the covered person is no longer responsible');
  perform public.assert_true(
    exists (select 1 from public.assignment_covers
            where assignment_id = v_today
              and covered_user_id = v_adarsh
              and cover_user_id = v_ankit
              and kind = 'cover'
              and actor_id = v_ankit),
    'the cover is recorded in the audit trail');
  perform public.assert_true(
    exists (select 1 from public.activity_logs
            where household_id = v_h
              and action = 'assignment_covered'
              and summary like '%Ankit%Adarsh%'),
    'the flat can see the cover in the activity feed');

  -- ── guard rails on cover ──────────────────────────────────────────────────
  begin
    perform public.cover_assignment(v_today, v_anmol, v_ankit);
    raise exception 'ASSERTION FAILED: covering with someone already assigned must fail';
  exception when others then
    if sqlerrm like '%ASSERTION FAILED%' then raise; end if;
    if sqlerrm not like '%already_assigned%' then
      raise exception 'ASSERTION FAILED: expected already_assigned, got %', sqlerrm;
    end if;
    raise notice 'ok - the cover is refused when the replacement is already responsible';
  end;

  begin
    perform public.cover_assignment(v_today, v_ashish, v_adarsh);
    raise exception 'ASSERTION FAILED: covering someone who is not on the task must fail';
  exception when others then
    if sqlerrm like '%ASSERTION FAILED%' then raise; end if;
    if sqlerrm not like '%covered_user_not_assigned%' then
      raise exception 'ASSERTION FAILED: expected covered_user_not_assigned, got %', sqlerrm;
    end if;
    raise notice 'ok - only people actually on the occurrence can be covered';
  end;

  begin
    perform public.cover_assignment(v_today, v_anmol, v_anmol);
    raise exception 'ASSERTION FAILED: covering yourself must fail';
  exception when others then
    if sqlerrm like '%ASSERTION FAILED%' then raise; end if;
    if sqlerrm not like '%cannot_cover_self%' then
      raise exception 'ASSERTION FAILED: expected cannot_cover_self, got %', sqlerrm;
    end if;
    raise notice 'ok - covering yourself is refused';
  end;

  begin
    perform public.cover_assignment(v_today, v_anmol, v_outsider);
    raise exception 'ASSERTION FAILED: covering with an outsider must fail';
  exception when others then
    if sqlerrm like '%ASSERTION FAILED%' then raise; end if;
    if sqlerrm not like '%cover_user_not_member%' then
      raise exception 'ASSERTION FAILED: expected cover_user_not_member, got %', sqlerrm;
    end if;
    raise notice 'ok - only flatmates can take over an occurrence';
  end;

  -- ── swap: Adarsh takes tomorrow's breakfast, Ankit takes tomorrow's dinner
  perform public.swap_assignment_members(v_break_t, v_adarsh, v_tomorrow, v_ankit);

  perform public.assert_true(
    exists (select 1 from public.task_assignment_assignees
            where assignment_id = v_break_t and user_id = v_ankit)
    and exists (select 1 from public.task_assignment_assignees
                where assignment_id = v_break_t and user_id = v_anmol),
    'after the swap breakfast is Anmol + Ankit');
  perform public.assert_true(
    exists (select 1 from public.task_assignment_assignees
            where assignment_id = v_tomorrow and user_id = v_adarsh)
    and exists (select 1 from public.task_assignment_assignees
                where assignment_id = v_tomorrow and user_id = v_ashish),
    'after the swap dinner is Adarsh + Ashish');

  select count(*) into v_n from public.assignment_covers
  where kind = 'swap'
    and ((assignment_id = v_break_t and covered_user_id = v_adarsh)
      or (assignment_id = v_tomorrow and covered_user_id = v_ankit));
  perform public.assert_eq(v_n, 2, 'a swap writes one audit row per side');

  perform public.assert_true(
    exists (select 1 from public.activity_logs
            where household_id = v_h and action = 'assignment_swapped'),
    'the swap reaches the activity feed');

  -- ── guard rails on swap ───────────────────────────────────────────────────
  begin
    perform public.swap_assignment_members(v_break_t, v_adarsh, v_break_t, v_ankit);
    raise exception 'ASSERTION FAILED: swapping a task with itself must fail';
  exception when others then
    if sqlerrm like '%ASSERTION FAILED%' then raise; end if;
    if sqlerrm not like '%cannot_swap_same_task%' then
      raise exception 'ASSERTION FAILED: expected cannot_swap_same_task, got %', sqlerrm;
    end if;
    raise notice 'ok - a task cannot be swapped with itself';
  end;

  begin
    perform public.swap_assignment_members(v_break_t, v_adarsh, v_tomorrow, v_outsider);
    raise exception 'ASSERTION FAILED: swapping with an outsider must fail';
  exception when others then
    if sqlerrm like '%ASSERTION FAILED%' then raise; end if;
    if sqlerrm not like '%cover_user_not_member%' then
      raise exception 'ASSERTION FAILED: expected cover_user_not_member, got %', sqlerrm;
    end if;
    raise notice 'ok - a swap cannot involve someone outside the flat';
  end;

  -- ── a cover survives re-materialisation (regeneration must not undo it) ──
  perform public.materialize_assignments(v_h, public.test_today(), public.test_today() + 1);

  perform public.assert_true(
    exists (select 1 from public.task_assignment_assignees
            where assignment_id = v_today and user_id = v_ankit)
    and not exists (select 1 from public.task_assignment_assignees
                    where assignment_id = v_today and user_id = v_adarsh),
    're-running materialise keeps today''s cover instead of reverting to the rota');
  perform public.assert_true(
    exists (select 1 from public.assignment_covers where assignment_id = v_today),
    'the cover audit row survives re-materialisation');

  -- ── completed occurrences are immutable ───────────────────────────────────
  perform public.complete_task(
    p_task_id => v_breakfast,
    p_assignment_id => v_today,
    p_completion_date => public.test_today(),
    p_performed_by => v_ankit
  );

  begin
    perform public.cover_assignment(v_today, v_anmol, v_adarsh);
    raise exception 'ASSERTION FAILED: covering a completed occurrence must fail';
  exception when others then
    if sqlerrm like '%ASSERTION FAILED%' then raise; end if;
    if sqlerrm not like '%assignment_not_pending%' then
      raise exception 'ASSERTION FAILED: expected assignment_not_pending, got %', sqlerrm;
    end if;
    raise notice 'ok - a completed occurrence cannot be reassigned (undo first)';
  end;

  raise notice 'ok - cover and swap behave as specified';

  -- ── RLS: an outsider cannot reassign occurrences in somebody else's flat ──
  -- (look the assignment up while we are still a member — the outsider's RLS
  --  view is empty by design, which is exactly what we then assert.)
  select a.id into v_result_id
  from public.task_assignments a
  where a.household_id = v_h
  order by a.assigned_date
  limit 1;

  if v_result_id is null then
    raise exception 'ASSERTION FAILED: no assignment found for the RLS check';
  end if;

  perform set_config('request.jwt.claim.sub', v_outsider::text, false);

  begin
    perform public.cover_assignment(v_result_id, v_anmol, v_ashish);
    raise exception 'ASSERTION FAILED: an outsider must not be able to reassign';
  exception when others then
    if sqlerrm like '%ASSERTION FAILED%' then raise; end if;
    if sqlerrm not like '%not_authorized%' then
      raise exception 'ASSERTION FAILED: expected not_authorized, got %', sqlerrm;
    end if;
    raise notice 'ok - an outsider cannot touch another flat''s occurrences';
  end;

  perform set_config('request.jwt.claim.sub', v_ankit::text, false);
end $$;

-- ── permissions ──────────────────────────────────────────────────────────────
-- RLS: an outsider reads no cover rows.
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
select public.assert_eq(
  (select count(*) from public.assignment_covers)::int, 0,
  'a member of no flat sees no cover rows');

-- The anon key may not call the functions (checked as superuser: only role
-- members can query another role's privileges).
reset role;
select public.assert_eq(
  has_function_privilege('anon', 'public.cover_assignment(uuid,uuid,uuid)', 'EXECUTE'),
  false,
  'the public anon key cannot reassign responsibility');

select public.assert_eq(
  has_function_privilege('anon', 'public.swap_assignment_members(uuid,uuid,uuid,uuid)', 'EXECUTE'),
  false,
  'the public anon key cannot swap responsibility');
