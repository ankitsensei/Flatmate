-- ============================================================================
-- TEST FIXTURE for the concurrency suite (run by 90_concurrency.sh)
-- ============================================================================
select public.test_reset();
select public.test_household('77770000-0000-0000-0000-000000000003', 'Concurrency Flat');

-- clean slate so re-runs are deterministic
delete from public.task_completions
where household_id = '77770000-0000-0000-0000-000000000003';
delete from public.tasks
where household_id = '77770000-0000-0000-0000-000000000003';

set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;

do $$
declare
  v_h  uuid := '77770000-0000-0000-0000-000000000003';
  v_id uuid;
begin
  select (public.save_task(
    p_household_id => v_h,
    p_title => 'Race daily',
    p_category => 'cleaning',
    p_schedule_type => 'daily_shared',
    p_config => jsonb_build_object('memberIds', to_jsonb(array[
      '11111111-1111-1111-1111-111111111111'::uuid,
      '22222222-2222-2222-2222-222222222222'::uuid
    ]))
  ) ->> 'id')::uuid into v_id;

  perform public.materialize_assignments(v_h, public.test_today(), public.test_today());

  select (public.save_task(
    p_household_id => v_h,
    p_title => 'Race trash',
    p_category => 'garbage',
    p_schedule_type => 'rotation',
    p_config => jsonb_build_object('memberIds', to_jsonb(array[
      '11111111-1111-1111-1111-111111111111'::uuid,
      '22222222-2222-2222-2222-222222222222'::uuid,
      '33333333-3333-3333-3333-333333333333'::uuid,
      '44444444-4444-4444-4444-444444444444'::uuid
    ]))
  ) ->> 'id')::uuid into v_id;
end
$$;

reset role;
