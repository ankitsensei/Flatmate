-- ============================================================================
-- TEST: scheduling engine — weekly, daily, bounds, history preservation
-- ============================================================================
select public.test_reset();
select public.test_seed();

set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;

-- ── pure helpers ────────────────────────────────────────────────────────────
select public.assert_true(
  public.date_matches_schedule('daily_shared', '{}'::jsonb, date '2026-01-01'),
  'daily_shared matches every calendar date');

select public.assert_true(
  public.date_matches_schedule('fixed_weekly', '{"weekdays":[1,3,5]}'::jsonb, date '2026-01-05'),  -- Monday
  'fixed_weekly matches a configured weekday');

select public.assert_true(
  not public.date_matches_schedule('fixed_weekly', '{"weekdays":[1,3,5]}'::jsonb, date '2026-01-06'), -- Tuesday
  'fixed_weekly ignores an unconfigured weekday');

select public.assert_true(
  not public.date_matches_schedule('rotation', '{}'::jsonb, date '2026-01-05'),
  'rotation tasks have no dated schedule');

-- ── Lunch: the fixed weekly rota from the product brief ──────────────────────
do $$
declare
  v_lunch uuid;
  v_config jsonb;
  v_day date;
  v_dow int;
  v_expected uuid;
  v_actual uuid;
  v_ankit  uuid := '11111111-1111-1111-1111-111111111111';
  v_adarsh uuid := '22222222-2222-2222-2222-222222222222';
  v_anmol  uuid := '33333333-3333-3333-3333-333333333333';
  v_ashish uuid := '44444444-4444-4444-4444-444444444444';
begin
  v_config := jsonb_build_object(
    'weekdays', to_jsonb(array[0,1,2,3,4,5,6]),
    'weekdayAssignees', jsonb_build_object(
      '0', to_jsonb(array[v_anmol]),
      '1', to_jsonb(array[v_adarsh]),
      '2', to_jsonb(array[v_ashish]),
      '3', to_jsonb(array[v_ankit]),
      '4', to_jsonb(array[v_adarsh]),
      '5', to_jsonb(array[v_ashish]),
      '6', to_jsonb(array[v_ankit])
    )
  );

  select (public.save_task(
    p_household_id => '99999999-9999-9999-9999-999999999999',
    p_title => 'Lunch',
    p_category => 'food',
    p_schedule_type => 'fixed_weekly',
    p_start_date => public.test_today() - 14,
    p_config => v_config
  ) ->> 'id')::uuid into v_lunch;

  perform public.materialize_assignments('99999999-9999-9999-9999-999999999999',
                                         public.test_today(), public.test_today() + 13);

  -- every day in the window has exactly one Lunch assignment, assigned correctly
  for v_day in select generate_series(public.test_today(), public.test_today() + 13, '1 day')::date loop
    v_dow := extract(dow from v_day)::int;
    v_expected := (v_config -> 'weekdayAssignees' -> to_char(v_dow, 'FM9999')) #>> '{0}';

    select aa.user_id into v_actual
    from public.task_assignment_assignees aa
    join public.task_assignments a on a.id = aa.assignment_id
    where a.task_id = v_lunch and a.assigned_date = v_day;

    if v_actual is null then
      raise exception 'ASSERTION FAILED: no assignee for lunch on %', v_day;
    end if;

    if v_actual <> v_expected then
      raise exception 'ASSERTION FAILED: lunch on % should belong to the right person', v_day;
    end if;
  end loop;
  raise notice 'ok - fixed weekly rota assigns every day correctly';

  -- the forward window exists, one row per day, never duplicated
  if (select count(*) from public.task_assignments where task_id = v_lunch)
     <> (select count(distinct assigned_date) from public.task_assignments where task_id = v_lunch) then
    raise exception 'ASSERTION FAILED: duplicate assignments generated';
  end if;
  raise notice 'ok - no duplicate assignments are generated';

  if (select count(*) from public.task_assignments
       where task_id = v_lunch and assigned_date between public.test_today() and public.test_today() + 13) <> 14 then
    raise exception 'ASSERTION FAILED: forward window not generated';
  end if;
  raise notice 'ok - the forward window is generated once per day';

  -- Simulate the app being offline for a while: the watermark moves back and
  -- the missed days are recovered on the next run.
  reset role;
  update public.task_schedules
  set materialized_through = public.test_today() - 10
  where task_id = v_lunch;
  set role authenticated;

  perform public.materialize_assignments('99999999-9999-9999-9999-999999999999');

  if (select count(*) from public.task_assignments
       where task_id = v_lunch and assigned_date < public.test_today()) <> 9 then
    raise exception 'ASSERTION FAILED: missed fixed tasks were not backfilled (got %)',
      (select count(*) from public.task_assignments where task_id = v_lunch and assigned_date < public.test_today());
  end if;
  raise notice 'ok - missed fixed tasks are backfilled, not lost';

  perform public.assert_true(true, 'fixed weekly schedule test finished');
end
$$;

-- ── one weekday can be shared by several people ─────────────────────────────
-- The product promise: a single task can be done by two (or more) flatmates.
do $$
declare
  v_task uuid;
  v_count int;
  v_day date;
  v_adarsh uuid := '22222222-2222-2222-2222-222222222222';
  v_anmol  uuid := '33333333-3333-3333-3333-333333333333';
begin
  select (public.save_task(
    p_household_id => '99999999-9999-9999-9999-999999999999',
    p_title => 'Deep clean',
    p_category => 'cleaning',
    p_schedule_type => 'fixed_weekly',
    p_start_date => public.test_today(),
    p_config => jsonb_build_object(
      'weekdays', to_jsonb(array[0,1,2,3,4,5,6]),
      'weekdayAssignees', (
        select jsonb_object_agg(g::text, to_jsonb(array[v_anmol, v_adarsh]))
        from generate_series(0, 6) g
      ),
      'memberIds', to_jsonb(array[v_anmol, v_adarsh])
    )
  ) ->> 'id')::uuid into v_task;

  perform public.materialize_assignments('99999999-9999-9999-9999-999999999999',
                                         public.test_today(), public.test_today() + 6);

  for v_day in select generate_series(public.test_today(), public.test_today() + 6, '1 day')::date loop
    select count(*) into v_count
    from public.task_assignment_assignees aa
    join public.task_assignments a on a.id = aa.assignment_id
    where a.task_id = v_task and a.assigned_date = v_day;

    if v_count <> 2 then
      raise exception 'ASSERTION FAILED: shared weekday on % should have 2 people, got %', v_day, v_count;
    end if;
  end loop;
  raise notice 'ok - a shared weekday materialises two responsible people';

  perform public.assert_true(
    exists (select 1 from public.task_assignment_assignees aa
            join public.task_assignments a on a.id = aa.assignment_id
            where a.task_id = v_task
              and a.assigned_date = public.test_today()
              and aa.user_id = v_anmol)
    and exists (select 1 from public.task_assignment_assignees aa
                join public.task_assignments a on a.id = aa.assignment_id
                where a.task_id = v_task
                  and a.assigned_date = public.test_today()
                  and aa.user_id = v_adarsh),
    'the shared weekday records both responsible people');
end
$$;

-- ── daily shared tasks keep every responsible member ─────────────────────────
do $$
declare
  v_breakfast uuid;
  v_members uuid[];
  v_day date;
  v_count int;
begin
  select (public.save_task(
    p_household_id => '99999999-9999-9999-9999-999999999999',
    p_title => 'Breakfast',
    p_category => 'food',
    p_schedule_type => 'daily_shared',
    p_start_date => public.test_today(),
    p_config => jsonb_build_object('memberIds', to_jsonb(array[
      '22222222-2222-2222-2222-222222222222'::uuid,
      '33333333-3333-3333-3333-333333333333'::uuid
    ]))
  ) ->> 'id')::uuid into v_breakfast;

  perform public.materialize_assignments('99999999-9999-9999-9999-999999999999',
                                         public.test_today(), public.test_today() + 6);

  for v_day in select generate_series(public.test_today(), public.test_today() + 6, '1 day')::date loop
    select count(*) into v_count
    from public.task_assignment_assignees aa
    join public.task_assignments a on a.id = aa.assignment_id
    where a.task_id = v_breakfast and a.assigned_date = v_day;

    if v_count <> 2 then
      raise exception 'ASSERTION FAILED: breakfast on % should have 2 responsible members, got %', v_day, v_count;
    end if;
  end loop;
  raise notice 'ok - daily shared tasks keep all responsible members';

  -- end_date stops generation
  perform public.save_task(
    p_task_id => v_breakfast,
    p_household_id => '99999999-9999-9999-9999-999999999999',
    p_title => 'Breakfast',
    p_category => 'food',
    p_schedule_type => 'daily_shared',
    p_start_date => public.test_today(),
    p_end_date => public.test_today() + 2,
    p_config => jsonb_build_object('memberIds', to_jsonb(array[
      '22222222-2222-2222-2222-222222222222'::uuid,
      '33333333-3333-3333-3333-333333333333'::uuid
    ]))
  );

  perform public.materialize_assignments('99999999-9999-9999-9999-999999999999',
                                         public.test_today(), public.test_today() + 6);

  if (select max(assigned_date) from public.task_assignments where task_id = v_breakfast)
     > public.test_today() + 2 then
    raise exception 'ASSERTION FAILED: end_date was ignored';
  end if;
  raise notice 'ok - end_date stops the schedule';

  perform public.assert_true(true, 'daily shared schedule test finished');
end
$$;

-- ── editing a schedule never rewrites history ────────────────────────────────
do $$
declare
  v_task uuid;
  v_assignment uuid;
  v_completion jsonb;
  v_old_member uuid := '11111111-1111-1111-1111-111111111111';
  v_new_member uuid := '44444444-4444-4444-4444-444444444444';
begin
  select (public.save_task(
    p_household_id => '99999999-9999-9999-9999-999999999999',
    p_title => 'Balcony sweep',
    p_category => 'cleaning',
    p_schedule_type => 'fixed_weekly',
    p_start_date => public.test_today(),
    p_config => jsonb_build_object(
      'weekdays', to_jsonb(array[0,1,2,3,4,5,6]),
      'weekdayAssignees', (
        select jsonb_object_agg(g::text, to_jsonb(array[v_old_member]))
        from generate_series(0, 6) g
      )
    )
  ) ->> 'id')::uuid into v_task;

  perform public.materialize_assignments('99999999-9999-9999-9999-999999999999',
                                         public.test_today(), public.test_today() + 5);

  select id into v_assignment
  from public.task_assignments
  where task_id = v_task and assigned_date = public.test_today();

  v_completion := public.complete_task(v_task, v_assignment, public.test_today(),
                                       v_old_member, null, 'did it', null);
  if (v_completion ->> 'duplicate')::boolean then
    raise exception 'ASSERTION FAILED: first completion reported as duplicate';
  end if;

  -- Now reassign every day to somebody else.
  perform public.save_task(
    p_task_id => v_task,
    p_household_id => '99999999-9999-9999-9999-999999999999',
    p_title => 'Balcony sweep',
    p_category => 'cleaning',
    p_schedule_type => 'fixed_weekly',
    p_start_date => public.test_today(),
    p_config => jsonb_build_object(
      'weekdays', to_jsonb(array[0,1,2,3,4,5,6]),
      'weekdayAssignees', (
        select jsonb_object_agg(g::text, to_jsonb(array[v_new_member]))
        from generate_series(0, 6) g
      )
    )
  );

  perform public.materialize_assignments('99999999-9999-9999-9999-999999999999',
                                         public.test_today(), public.test_today() + 5);

  if (select status from public.task_assignments where id = v_assignment) <> 'completed' then
    raise exception 'ASSERTION FAILED: editing a schedule wiped a completed assignment';
  end if;

  if (select count(*) from public.task_assignment_assignees
      where assignment_id = v_assignment
        and user_id = v_old_member) <> 1 then
    raise exception 'ASSERTION FAILED: editing a schedule rewrote historical assignees';
  end if;

  if (select count(*) from public.task_completions where task_id = v_task and status = 'completed') <> 1 then
    raise exception 'ASSERTION FAILED: completion history was destroyed by a schedule edit';
  end if;

  -- future pending rows follow the NEW roster
  if (select count(*)
      from public.task_assignment_assignees aa
      join public.task_assignments a on a.id = aa.assignment_id
      where a.task_id = v_task
        and a.assigned_date > public.test_today()
        and aa.user_id = v_old_member) > 0 then
    raise exception 'ASSERTION FAILED: future assignments still use the old roster';
  end if;

  raise notice 'ok - editing a schedule rewrites the future but never the past';
  perform public.assert_true(true, 'schedule edit test finished');
end
$$;

-- ── on demand tasks produce no dated rows ────────────────────────────────────
do $$
declare
  v_task uuid;
begin
  select (public.save_task(
    p_household_id => '99999999-9999-9999-9999-999999999999',
    p_title => 'Buy groceries',
    p_category => 'shopping',
    p_schedule_type => 'on_demand',
    p_config => '{}'::jsonb
  ) ->> 'id')::uuid into v_task;

  perform public.materialize_assignments('99999999-9999-9999-9999-999999999999',
                                         public.test_today(), public.test_today() + 5);

  if (select count(*) from public.task_assignments where task_id = v_task) > 0 then
    raise exception 'ASSERTION FAILED: on-demand tasks must not create assignments';
  end if;
  raise notice 'ok - on-demand tasks create no dated assignments';

  -- archiving a task removes its future pending work
  perform public.set_task_state(v_task, true);
  perform public.assert_true(
    (select state = 'archived'::public.task_state from public.tasks where id = v_task),
    'archived task state is persisted');
end
$$;

-- ── materialisation runs in the household timezone ──────────────────────────
do $$
declare
  v_result jsonb;
begin
  v_result := public.materialize_assignments('99999999-9999-9999-9999-999999999999');
  if (v_result ->> 'today')::date <> public.test_today() then
    raise exception 'ASSERTION FAILED: materialisation used the wrong timezone (got %, expected %)',
      v_result ->> 'today', public.test_today();
  end if;
  raise notice 'ok - materialisation uses the household timezone';
end
$$;

reset role;
