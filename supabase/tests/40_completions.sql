-- ============================================================================
-- TEST: completion system — assigned vs performed vs contributed, duplicates,
--       corrections, activity feed, "who did it last time?"
-- ============================================================================
select public.test_reset();
select public.test_seed();
select public.test_household('77770000-0000-0000-0000-000000000001', 'Completions Flat');

set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;

do $$
declare
  v_h        uuid := '77770000-0000-0000-0000-000000000001';
  v_ankit    uuid := '11111111-1111-1111-1111-111111111111';
  v_adarsh   uuid := '22222222-2222-2222-2222-222222222222';
  v_anmol    uuid := '33333333-3333-3333-3333-333333333333';
  v_lunch    uuid;
  v_grocery  uuid;
  v_assignment uuid;
  v_result   jsonb;
  v_completion_id uuid;
begin
  -- ── assigned ≠ performed ≠ contributed ─────────────────────────────────────
  select (public.save_task(
    p_household_id => v_h,
    p_title => 'Lunch',
    p_category => 'food',
    p_schedule_type => 'daily_shared',
    p_config => jsonb_build_object('memberIds', to_jsonb(array[v_adarsh, v_anmol]))
  ) ->> 'id')::uuid into v_lunch;

  perform public.materialize_assignments(v_h, public.test_today(), public.test_today());

  select id into v_assignment
  from public.task_assignments
  where task_id = v_lunch and assigned_date = public.test_today();

  if v_assignment is null then
    raise exception 'ASSERTION FAILED: today''s lunch assignment was not generated';
  end if;

  -- Adarsh is assigned, but Anmol actually cooked and Ashish helped.
  v_result := public.complete_task(v_lunch, v_assignment, null, v_anmol,
                                   array['44444444-4444-4444-4444-444444444444'::uuid],
                                   'team effort', 'lunch-1');

  if (v_result ->> 'duplicate')::boolean then
    raise exception 'ASSERTION FAILED: first lunch completion reported as duplicate';
  end if;
  v_completion_id := (v_result ->> 'completion_id')::uuid;

  perform public.assert_true(
    (select coalesce(array_position(assigned_to, v_adarsh), 0) > 0
       from public.task_completions where id = v_completion_id),
    'assigned_to keeps showing who was responsible (Adarsh)');

  perform public.assert_eq(
    (select performed_by from public.task_completions where id = v_completion_id),
    v_anmol,
    'performed_by records who actually did the work (Anmol)');

  perform public.assert_eq(
    (select completed_by from public.task_completions where id = v_completion_id),
    v_ankit,
    'completed_by records who pressed the button');

  perform public.assert_eq(
    (select count(*) from public.task_completion_contributors
      where completion_id = v_completion_id)::int,
    1,
    'the helper is stored as a contributor');

  perform public.assert_eq(
    (select user_id from public.task_completion_contributors where completion_id = v_completion_id),
    '44444444-4444-4444-4444-444444444444'::uuid,
    'the contributor is the household member who helped (Ashish)');

  perform public.assert_eq(
    (select status from public.task_assignments where id = v_assignment),
    'completed'::public.assignment_status,
    'the assignment is marked completed');

  -- ── the same assignment cannot be completed twice ───────────────────────────
  v_result := public.complete_task(v_lunch, v_assignment, null, v_adarsh, null, null, 'lunch-2');
  perform public.assert_true((v_result ->> 'duplicate')::boolean,
                             'a second completion of the same assignment is reported as duplicate');

  perform public.assert_eq(
    (select count(*) from public.task_completions
      where assignment_id = v_assignment and status = 'completed')::int,
    1,
    'exactly one live completion exists for the assignment');

  -- ── idempotency keys make queue replay harmless ─────────────────────────────
  v_result := public.complete_task(v_lunch, v_assignment, null, v_anmol, null, null, 'lunch-1');
  perform public.assert_true((v_result ->> 'duplicate')::boolean,
                             'replaying the same idempotency key is a no-op');

  -- ── on-demand tasks ────────────────────────────────────────────────────────
  select (public.save_task(
    p_household_id => v_h,
    p_title => 'Buy groceries',
    p_category => 'shopping',
    p_schedule_type => 'on_demand',
    p_config => '{}'::jsonb
  ) ->> 'id')::uuid into v_grocery;

  v_result := public.complete_task(v_grocery, null, null, v_adarsh, array[v_anmol], 'milk + eggs', 'grocery-1');
  perform public.assert_true((v_result ->> 'duplicate')::boolean = false,
                             'an on-demand task can be completed by anyone');

  perform public.assert_eq(
    (select count(*) from public.task_completions where task_id = v_grocery)::int, 1,
    'the on-demand completion is stored');

  -- The completion row is written before its contributors, so the activity
  -- trigger that runs on the completion insert initially names only the
  -- performer. The contributor trigger must rewrite it with everyone.
  perform public.assert_eq(
    (select summary from public.activity_logs
      where household_id = v_h and action = 'task_completed' and entity_id = v_grocery
      order by created_at desc limit 1),
    'Adarsh & Anmol completed "Buy groceries"',
    'the activity feed names every participant, not just the performer');

  -- ── past completions carry the exact time they happened ────────────────────
  v_result := public.complete_task(
    v_grocery,
    null,
    public.test_today() - 10,
    v_anmol,
    null,
    'backfilled',
    'grocery-past',
    ((public.test_today() - 10)::timestamp + time '18:30') at time zone 'Asia/Kolkata'
  );
  perform public.assert_true((v_result ->> 'duplicate')::boolean = false,
                             'a completion can be backfilled ten days');

  perform public.assert_true(
    (select completion_date = public.test_today() - 10
            and performed_at = ((public.test_today() - 10)::timestamp + time '18:30')
                              at time zone 'Asia/Kolkata'
       from public.task_completions
      where household_id = v_h and idempotency_key = 'grocery-past'),
    'the completion keeps both the day and the exact performed_at time');

  perform public.assert_eq(
    (select (a.payload ->> 'performed_at')::timestamptz
       from public.activity_logs a
       join public.task_completions c
         on c.id = (a.payload ->> 'completion_id')::uuid
      where a.household_id = v_h
        and c.idempotency_key = 'grocery-past'),
    ((public.test_today() - 10)::timestamp + time '18:30') at time zone 'Asia/Kolkata',
    'the activity payload records when it was actually done');

  begin
    perform public.complete_task(
      v_grocery,
      null,
      public.test_today(),
      v_anmol,
      null,
      null,
      'grocery-future',
      now() + interval '2 days'
    );
    perform public.assert_true(false, 'a future performed_at must be rejected');
  exception when others then
    perform public.assert_true(sqlerrm = 'completion_time_in_future',
                               'a future performed_at is rejected with a clear reason');
  end;

  -- ── corrections keep an audit trail ────────────────────────────────────────
  v_result := public.undo_completion(v_completion_id, 'wrong person');
  perform public.assert_true((v_result ->> 'void')::boolean, 'a completion can be corrected');

  perform public.assert_eq(
    (select status from public.task_completions where id = v_completion_id),
    'void'::public.completion_status,
    'the corrected row survives with status void');

  perform public.assert_true(
    (select corrected_by = v_ankit and corrected_at is not null
       from public.task_completions where id = v_completion_id),
    'the correction records who corrected it and when');

  perform public.assert_eq(
    (select status from public.task_assignments where id = v_assignment),
    'pending'::public.assignment_status,
    'the assignment becomes pending again after a correction');

  -- after the correction the assignment can be completed again
  v_result := public.complete_task(v_lunch, v_assignment, null, v_adarsh, null, null, 'lunch-3');
  perform public.assert_true((v_result ->> 'duplicate')::boolean = false,
                             'the assignment can be completed again after a correction');

  perform public.assert_eq(
    (select count(*) from public.task_completions where assignment_id = v_assignment)::int,
    2,
    'both the corrected and the replacement rows are preserved');

  -- ── activity feed ───────────────────────────────────────────────────────────
  perform public.assert_true(
    (select count(*) from public.activity_logs
      where household_id = v_h and action = 'task_completed' and entity_id = v_lunch) >= 2,
    'every completion appears in the household activity feed');

  perform public.assert_true(
    (select count(*) from public.activity_logs
      where household_id = v_h and action = 'completion_voided') >= 1,
    'corrections appear in the household activity feed');

  -- ── "who did this task last time?" ─────────────────────────────────────────
  perform public.assert_eq(
    (select performed_by from public.task_completions
      where task_id = v_lunch and status = 'completed'
      order by completion_date desc, created_at desc limit 1),
    v_adarsh,
    'the history answers "who did it last time?" in one query');

  perform public.assert_eq(
    (select max(completion_date) from public.task_completions
      where task_id = v_lunch and status = 'completed'),
    public.test_today(),
    'the last completed date is exposed');

  perform public.assert_eq(
    (select count(*) from public.task_completions
      where task_id = v_lunch and status = 'completed')::int, 1,
    'total live completions is counted correctly');

  raise notice 'ok - completion system behaves as specified';
end
$$;

reset role;
