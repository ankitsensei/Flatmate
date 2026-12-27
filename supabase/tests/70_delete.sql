-- ============================================================================
-- TEST: permanent task deletion + admin-only task management
-- ============================================================================
select public.test_reset();
select public.test_seed();
select public.test_household('77770000-0000-0000-0000-000000000007', 'Delete Rules Flat');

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

-- ── a task with one completion, so the cascade check below is meaningful ────
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;

do $$
declare
  v_h     uuid := '77770000-0000-0000-0000-000000000007';
  v_ankit uuid := '11111111-1111-1111-1111-111111111111';
  v_lunch uuid;
  v_result jsonb;
begin
  select (public.save_task(
    p_household_id => v_h,
    p_title => 'Lunch',
    p_category => 'food',
    p_schedule_type => 'on_demand',
    p_config => '{}'::jsonb
  ) ->> 'id')::uuid into v_lunch;

  v_result := public.complete_task(v_lunch, null, null, v_ankit, null, null, 'delete-1');

  if (v_result ->> 'duplicate')::boolean then
    raise exception 'ASSERTION FAILED: first completion was reported as duplicate';
  end if;

  perform public.assert_eq(
    (select count(*) from public.task_completions
      where household_id = v_h and idempotency_key = 'delete-1')::int,
    1,
    'the completion used by the delete cascade test is stored'
  );

  perform set_config('test.lunch_task', v_lunch::text, false);
end
$$;

-- ── delete rules ────────────────────────────────────────────────────────────
-- Adarsh is a normal member and did not create this task, so he cannot delete
-- it. An admin can.
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
set role authenticated;

do $$
declare
  v_task uuid := current_setting('test.lunch_task')::uuid;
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
  v_task uuid := current_setting('test.lunch_task')::uuid;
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
