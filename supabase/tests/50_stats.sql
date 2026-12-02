-- ============================================================================
-- TEST: statistics — fair contribution, task counts, trends, pending work
-- ============================================================================
select public.test_reset();
select public.test_seed();
select public.test_household('77770000-0000-0000-0000-000000000002', 'Stats Flat');

set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;

do $$
declare
  v_h      uuid := '77770000-0000-0000-0000-000000000002';
  v_ankit  uuid := '11111111-1111-1111-1111-111111111111';
  v_adarsh uuid := '22222222-2222-2222-2222-222222222222';
  v_anmol  uuid := '33333333-3333-3333-3333-333333333333';
  v_ashish uuid := '44444444-4444-4444-4444-444444444444';
  v_daily  uuid;
  v_ondemand uuid;
  v_rot    uuid;
  v_weekly uuid;
  v_weekly_assignment uuid;
  v_result jsonb;
  v_stats  jsonb;
  v_member jsonb;
begin
  -- A dated task whose assignments we can leave pending (=> overdue / due).
  select (public.save_task(
    p_household_id => v_h,
    p_title => 'Kitchen cleaning',
    p_category => 'cleaning',
    p_schedule_type => 'fixed_weekly',
    p_start_date => public.test_today() - 3,
    p_config => jsonb_build_object(
      'weekdays', to_jsonb(array[0,1,2,3,4,5,6]),
      'weekdayAssignees', (
        select jsonb_object_agg(g::text, to_jsonb(array[v_ankit])) from generate_series(0, 6) g
      )
    )
  ) ->> 'id')::uuid into v_weekly;
end
$$;

-- Pretend the app was offline for three days so those days were never generated.
reset role;
update public.task_schedules s
set materialized_through = public.test_today() - 5
from public.tasks t
where t.id = s.task_id and t.household_id = '77770000-0000-0000-0000-000000000002';
set role authenticated;

do $$
declare
  v_h      uuid := '77770000-0000-0000-0000-000000000002';
  v_ankit  uuid := '11111111-1111-1111-1111-111111111111';
  v_adarsh uuid := '22222222-2222-2222-2222-222222222222';
  v_anmol  uuid := '33333333-3333-3333-3333-333333333333';
  v_ashish uuid := '44444444-4444-4444-4444-444444444444';
  v_daily  uuid;
  v_ondemand uuid;
  v_rot    uuid;
  v_weekly uuid;
  v_weekly_assignment uuid;
  v_result jsonb;
  v_stats  jsonb;
  v_member jsonb;
begin
  select id into v_weekly from public.tasks
  where household_id = v_h and title = 'Kitchen cleaning';

  perform public.materialize_assignments(v_h, public.test_today() - 5, public.test_today() + 5);

  v_stats := public.household_stats(v_h, null, null);

  perform public.assert_eq((v_stats #>> '{totals,overdue}')::int, 3,
    'three missed days show up as overdue');
  perform public.assert_eq((v_stats #>> '{totals,due_today}')::int, 1,
    'today''s assignment shows as due today');

  -- ── now do real work ───────────────────────────────────────────────────────
  select id into v_weekly_assignment from public.task_assignments
  where task_id = v_weekly and assigned_date = public.test_today();

  v_result := public.complete_task(v_weekly, v_weekly_assignment, null, v_ankit, null, null, 's-weekly');

  select (public.save_task(
    p_household_id => v_h,
    p_title => 'Dinner',
    p_category => 'food',
    p_schedule_type => 'daily_shared',
    p_config => jsonb_build_object('memberIds', to_jsonb(array[v_ankit, v_adarsh]))
  ) ->> 'id')::uuid into v_daily;

  perform public.materialize_assignments(v_h, public.test_today(), public.test_today());
  select id into v_weekly_assignment from public.task_assignments
  where task_id = v_daily and assigned_date = public.test_today();

  -- Adarsh cooked, Anmol helped → 1 point split 0.5 / 0.5
  v_result := public.complete_task(v_daily, v_weekly_assignment, null, v_adarsh,
                                   array[v_anmol], null, 's-daily');

  select (public.save_task(
    p_household_id => v_h,
    p_title => 'Buy groceries',
    p_category => 'shopping',
    p_schedule_type => 'on_demand',
    p_config => '{}'::jsonb
  ) ->> 'id')::uuid into v_ondemand;
  v_result := public.complete_task(v_ondemand, null, null, v_anmol, null, null, 's-ondemand');

  select (public.save_task(
    p_household_id => v_h,
    p_title => 'Take out the trash',
    p_category => 'garbage',
    p_schedule_type => 'rotation',
    p_config => jsonb_build_object('memberIds', to_jsonb(array[v_ankit, v_adarsh, v_anmol, v_ashish]))
  ) ->> 'id')::uuid into v_rot;
  v_result := public.complete_task(v_rot, null, null, v_ashish, null, null, 's-rot');

  -- ── assertions ─────────────────────────────────────────────────────────────
  v_stats := public.household_stats(v_h, null, null);

  perform public.assert_eq((v_stats #>> '{totals,completions}')::int, 4,
    'four completions were recorded');
  perform public.assert_eq((v_stats #>> '{totals,today}')::int, 4,
    'all four happened today');
  perform public.assert_eq((v_stats #>> '{totals,overdue}')::int, 3,
    'overdue days stay overdue until someone completes them');
  perform public.assert_eq((v_stats #>> '{totals,due_today}')::int, 0,
    'today''s work is done, so nothing is due today');

  -- fair contribution: a shared completion never counts as a full point twice
  v_member := (select m from jsonb_array_elements(v_stats -> 'by_member') m
               where m ->> 'user_id' = v_ankit::text limit 1);
  perform public.assert_eq((v_member ->> 'led')::int, 1,
    'Ankit led exactly one completion');
  perform public.assert_eq((v_member ->> 'participations')::int, 1,
    'Ankit took part in exactly one completion');
  perform public.assert_eq((v_member ->> 'fair_share')::numeric, 1.0,
    'Ankit''s fair share is 1.0');

  v_member := (select m from jsonb_array_elements(v_stats -> 'by_member') m
               where m ->> 'user_id' = v_adarsh::text limit 1);
  perform public.assert_eq((v_member ->> 'led')::int, 1,
    'Adarsh led exactly one completion');
  perform public.assert_eq((v_member ->> 'participations')::int, 1,
    'Adarsh took part in exactly one completion');
  perform public.assert_eq((v_member ->> 'fair_share')::numeric, 0.5,
    'Adarsh''s shared completion is worth 0.5, not 1.0');

  v_member := (select m from jsonb_array_elements(v_stats -> 'by_member') m
               where m ->> 'user_id' = v_anmol::text limit 1);
  perform public.assert_eq((v_member ->> 'led')::int, 1,
    'Anmol led exactly one completion');
  perform public.assert_eq((v_member ->> 'participations')::int, 2,
    'Anmol counts his own completion and the shared one he helped with');
  perform public.assert_eq((v_member ->> 'fair_share')::numeric, 1.5,
    'Anmol gets 1.0 for his own work plus 0.5 for helping Adarsh');

  v_member := (select m from jsonb_array_elements(v_stats -> 'by_member') m
               where m ->> 'user_id' = v_ashish::text limit 1);
  perform public.assert_eq((v_member ->> 'led')::int, 1,
    'Ashish led exactly one completion');
  perform public.assert_eq((v_member ->> 'participations')::int, 1,
    'Ashish took part in exactly one completion');
  perform public.assert_eq((v_member ->> 'share_pct')::numeric, 25.0,
    'contributions add up to 100% across the household');

  -- 1 + 0.5 + 1.5 + 1 = 4 points for 4 completions — nothing is invented
  perform public.assert_eq(
    (select round(sum((m ->> 'fair_share')::numeric), 2)
       from jsonb_array_elements(v_stats -> 'by_member') m)::numeric,
    4.00,
    'fair shares add up to the number of completions');

  perform public.assert_eq(
    (select count(*) from jsonb_array_elements(v_stats -> 'by_task'))::int, 4,
    'every task with completions appears in the task breakdown');

  perform public.assert_eq(
    (select round(sum((t ->> 'completions')::numeric))::int
       from jsonb_array_elements(v_stats -> 'by_task') t)::int, 4,
    'task counts add up to the number of completions');

  perform public.assert_eq(
    (select sum((d ->> 'completions')::int)::int
       from jsonb_array_elements(v_stats -> 'trend') d)::int, 4,
    'the trend chart sums to the total');

  perform public.assert_eq(
    (v_stats #>> '{trend,0,day}')::date, public.test_today() - 29,
    'the trend starts at the first day of the range');

  raise notice 'ok - statistics behave as specified';
end
$$;

reset role;
