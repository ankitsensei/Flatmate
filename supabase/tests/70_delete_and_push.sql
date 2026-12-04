-- ============================================================================
-- TEST: permanent task deletion + completion push recipients
-- ============================================================================
select public.test_reset();
select public.test_seed();
select public.test_household('77770000-0000-0000-0000-000000000007', 'Notifications Flat');

-- ── only admins can create tasks ────────────────────────────────────────────
-- save_task is SECURITY DEFINER, so it bypasses RLS. The insert trigger is
-- what stops a normal member from creating a task.
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
set role authenticated;

do $$
declare
  v_h uuid := '77770000-0000-0000-0000-000000000007';
begin
  begin
    perform public.save_task(
      p_household_id => v_h,
      p_title => 'Anmol tries to create',
      p_category => 'other',
      p_schedule_type => 'on_demand',
      p_config => '{}'::jsonb
    );
    raise exception 'ASSERTION FAILED: a normal member created a task';
  exception
    when others then
      if sqlerrm not like '%not_authorized%' then
        raise;
      end if;
  end;
end
$$;

-- ── create a completion that should notify the other flatmates ───────────────
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;

do $$
declare
  v_h      uuid := '77770000-0000-0000-0000-000000000007';
  v_ankit  uuid := '11111111-1111-1111-1111-111111111111';
  v_adarsh uuid := '22222222-2222-2222-2222-222222222222';
  v_anmol  uuid := '33333333-3333-3333-3333-333333333333';
  v_ashish uuid := '44444444-4444-4444-4444-444444444444';
  v_lunch  uuid;
  v_result jsonb;
begin
  select (public.save_task(
    p_household_id => v_h,
    p_title => 'Lunch',
    p_category => 'food',
    p_schedule_type => 'on_demand',
    p_config => '{}'::jsonb
  ) ->> 'id')::uuid into v_lunch;

  v_result := public.complete_task(v_lunch, null, null, v_ankit, null, null, 'push-1');

  if (v_result ->> 'duplicate')::boolean then
    raise exception 'ASSERTION FAILED: first completion was reported as duplicate';
  end if;

  -- Store the id for the checks below.
  perform set_config('test.push_completion', v_result ->> 'completion_id', false);
  perform set_config('test.push_task', v_lunch::text, false);

  -- The trigger must not stop the completion when pg_net is absent locally.
  perform public.assert_eq(
    (select count(*) from public.task_completions
      where household_id = v_h and idempotency_key = 'push-1')::int,
    1,
    'completion is stored even when the push dispatcher has no pg_net'
  );

  -- A second tap is a duplicate and must not create another completion.
  v_result := public.complete_task(v_lunch, null, null, v_ankit, null, null, 'push-1');
  perform public.assert_true((v_result ->> 'duplicate')::boolean,
                             'replaying the completion does not create a second notification source');
end
$$;

-- ── tokens + preferences (as the table owner, as RLS intends) ────────────────
reset role;

insert into public.device_push_tokens (user_id, token, platform)
values
  ('11111111-1111-1111-1111-111111111111', 'ExponentPushToken[ankit]', 'android'),
  ('22222222-2222-2222-2222-222222222222', 'ExponentPushToken[adarsh-1]', 'android'),
  ('22222222-2222-2222-2222-222222222222', 'ExponentPushToken[adarsh-2]', 'ios'),
  ('33333333-3333-3333-3333-333333333333', 'ExponentPushToken[anmol]', 'android'),
  ('44444444-4444-4444-4444-444444444444', 'ExponentPushToken[ashish]', 'ios')
on conflict (token) do nothing;

insert into public.notification_preferences
  (user_id, household_id, completion_notifications, quiet_hours_start, quiet_hours_end)
values
  ('11111111-1111-1111-1111-111111111111', '77770000-0000-0000-0000-000000000007', true, null, null),
  ('22222222-2222-2222-2222-222222222222', '77770000-0000-0000-0000-000000000007', true, null, null),
  ('33333333-3333-3333-3333-333333333333', '77770000-0000-0000-0000-000000000007', false, null, null),
  ('44444444-4444-4444-4444-444444444444', '77770000-0000-0000-0000-000000000007', true, '17:00', '18:00')
on conflict (user_id, household_id) do update
set completion_notifications = excluded.completion_notifications,
    quiet_hours_start = excluded.quiet_hours_start,
    quiet_hours_end = excluded.quiet_hours_end;

-- ── who receives the push? ───────────────────────────────────────────────────
do $$
declare
  v_completion uuid := current_setting('test.push_completion')::uuid;
  v_fixed_now  timestamptz := '2026-06-15 12:00:00+00'; -- 17:30 in Asia/Kolkata
begin
  -- Ankit pressed the button → excluded. Anmol opted out. Ashish is in quiet
  -- hours. Only Adarsh's two devices remain.
  perform public.assert_eq(
    (select count(*) from public.completion_push_recipients(v_completion, v_fixed_now))::int,
    2,
    'the actor is excluded, opted-out and quiet members are skipped, and every device is included'
  );

  perform public.assert_true(
    (select bool_and(user_id = '22222222-2222-2222-2222-222222222222')
       from public.completion_push_recipients(v_completion, v_fixed_now)),
    'only the flatmate who wants completion notifications is a recipient'
  );

  perform public.assert_eq(
    (select distinct title from public.completion_push_recipients(v_completion, v_fixed_now)),
    'Ankit completed "Lunch"'::text,
    'the push names the actor and the task'
  );

  perform public.assert_true(
    (select bool_and(body like 'Done % · Notifications Flat')
       from public.completion_push_recipients(v_completion, v_fixed_now)),
    'the push body carries the completion time and the flat name'
  );

  perform public.assert_eq(
    (select distinct data ->> 'taskId' from public.completion_push_recipients(v_completion, v_fixed_now)),
    current_setting('test.push_task'),
    'the push data carries the task id for deep linking'
  );

  -- Turning notifications back on and stepping out of quiet hours lets the
  -- remaining two members through.
  update public.notification_preferences
  set completion_notifications = true, quiet_hours_start = null, quiet_hours_end = null
  where household_id = '77770000-0000-0000-0000-000000000007'
    and user_id in ('33333333-3333-3333-3333-333333333333',
                    '44444444-4444-4444-4444-444444444444');

  perform public.assert_eq(
    (select count(*) from public.completion_push_recipients(v_completion, v_fixed_now))::int,
    4,
    'all three other members and both of Adarsh''s devices are included once preferences allow it'
  );

  -- Overnight quiet hours (23:00 → 07:00) must work too.
  update public.notification_preferences
  set quiet_hours_start = '23:00', quiet_hours_end = '07:00'
  where household_id = '77770000-0000-0000-0000-000000000007'
    and user_id = '44444444-4444-4444-4444-444444444444';

  perform public.assert_eq(
    (select count(*) from public.completion_push_recipients(
       v_completion, '2026-06-15 20:30:00+00'::timestamptz))::int, -- 02:00 IST
    3,
    'overnight quiet hours suppress the member asleep at 2am'
  );
  perform public.assert_eq(
    (select count(*) from public.completion_push_recipients(
       v_completion, '2026-06-15 12:00:00+00'::timestamptz))::int, -- 17:30 IST
    4,
    'the same member receives pushes outside the overnight window'
  );
end
$$;

-- ── a completion on behalf of someone else names both people ────────────────
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;

do $$
declare
  v_h       uuid := '77770000-0000-0000-0000-000000000007';
  v_adarsh  uuid := '22222222-2222-2222-2222-222222222222';
  v_grocery uuid;
  v_result  jsonb;
begin
  select (public.save_task(
    p_household_id => v_h,
    p_title => 'Groceries',
    p_category => 'shopping',
    p_schedule_type => 'on_demand',
    p_config => '{}'::jsonb
  ) ->> 'id')::uuid into v_grocery;

  v_result := public.complete_task(v_grocery, null, null, v_adarsh, null, null, 'push-2');
  perform set_config('test.grocery_completion', v_result ->> 'completion_id', false);
end
$$;

reset role;

do $$
declare
  v_completion uuid := current_setting('test.grocery_completion')::uuid;
begin
  perform public.assert_eq(
    (select distinct title from public.completion_push_recipients(
       v_completion, '2026-06-15 12:00:00+00'::timestamptz)),
    'Ankit marked "Groceries" done for Adarsh'::text,
    'marking a chore done for someone else names both the actor and the performer'
  );
end
$$;

-- ── delete rules ────────────────────────────────────────────────────────────
-- Adarsh is a normal member and did not create this task, so he cannot delete
-- it. An admin can.
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
set role authenticated;

do $$
declare
  v_task uuid := current_setting('test.push_task')::uuid;
begin
  begin
    perform public.delete_task(v_task);
    raise exception 'ASSERTION FAILED: a normal member deleted someone else''s task';
  exception
    when others then
      if sqlerrm not like '%not_authorized%' then
        raise;
      end if;
  end;
end
$$;

set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';

do $$
declare
  v_h    uuid := '77770000-0000-0000-0000-000000000007';
  v_task uuid := current_setting('test.push_task')::uuid;
begin
  perform public.delete_task(v_task);

  perform public.assert_eq(
    (select count(*) from public.tasks where id = v_task)::int, 0,
    'an admin can permanently delete a task'
  );
  perform public.assert_eq(
    (select count(*) from public.task_schedules where task_id = v_task)::int, 0,
    'the task schedule cascades with the task'
  );
  perform public.assert_eq(
    (select count(*) from public.task_completions where task_id = v_task)::int, 0,
    'completion history cascades with the task'
  );
  perform public.assert_true(
    exists (
      select 1 from public.activity_logs
      where household_id = v_h
        and action = 'task_deleted'
        and entity_id = v_task
        and summary = 'deleted the task "Lunch"'
    ),
    'the activity feed keeps a deletion entry after the task is gone'
  );
end
$$;

-- A non-admin cannot delete even a task they created before the rule changed.
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';

do $$
declare
  v_h    uuid := '77770000-0000-0000-0000-000000000007';
  v_task uuid;
begin
  select (public.save_task(
    p_household_id => v_h,
    p_title => 'Anmol''s old task',
    p_category => 'other',
    p_schedule_type => 'on_demand',
    p_config => '{}'::jsonb
  ) ->> 'id')::uuid into v_task;

  perform set_config('test.creator_task', v_task::text, false);
end
$$;

-- Simulate a task created before creation became admin-only.
reset role;
update public.tasks
set created_by = '33333333-3333-3333-3333-333333333333'
where id = current_setting('test.creator_task')::uuid;

set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
set role authenticated;

do $$
declare
  v_task uuid := current_setting('test.creator_task')::uuid;
begin
  begin
    perform public.delete_task(v_task);
    raise exception 'ASSERTION FAILED: a non-admin creator deleted their own task';
  exception
    when others then
      if sqlerrm not like '%not_authorized%' then
        raise;
      end if;
  end;
end
$$;

-- The admin can still remove it.
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';

do $$
declare
  v_task   uuid := current_setting('test.creator_task')::uuid;
  v_result jsonb;
begin
  v_result := public.delete_task(v_task);
  perform public.assert_eq((v_result ->> 'id')::uuid, v_task,
                           'an admin can delete a task created by a member');
end
$$;
