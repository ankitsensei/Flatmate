-- ============================================================================
-- TEST: rotation engine — complete, skip, swap, reassign, undo, audit trail
-- ============================================================================
select public.test_reset();
select public.test_seed();

set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;

do $$
declare
  v_ankit  uuid := '11111111-1111-1111-1111-111111111111';
  v_adarsh uuid := '22222222-2222-2222-2222-222222222222';
  v_anmol  uuid := '33333333-3333-3333-3333-333333333333';
  v_ashish uuid := '44444444-4444-4444-4444-444444444444';
  v_task uuid;
  v_result jsonb;
  v_completion_id uuid;
  v_member uuid;
  v_index int;
  v_version bigint;
begin
  select (public.save_task(
    p_household_id => '99999999-9999-9999-9999-999999999999',
    p_title => 'Take out the trash',
    p_category => 'garbage',
    p_schedule_type => 'rotation',
    p_config => jsonb_build_object('memberIds', to_jsonb(array[v_ankit, v_adarsh, v_anmol, v_ashish]))
  ) ->> 'id')::uuid into v_task;

  select current_member_id, current_index, version
  into v_member, v_index, v_version
  from public.rotation_states where task_id = v_task;

  perform public.assert_true(v_member = v_ankit and v_index = 0 and v_version = 1,
                             'a new rotation starts with the first member of the order');

  -- rotation needs at least two people
  begin
    perform public.save_task(
      p_household_id => '99999999-9999-9999-9999-999999999999',
      p_title => 'Solo rotation',
      p_category => 'other',
      p_schedule_type => 'rotation',
      p_config => jsonb_build_object('memberIds', to_jsonb(array[v_ankit]))
    );
    raise exception 'ASSERTION FAILED: a rotation with one member must be rejected';
  exception when others then
    if sqlerrm like '%ASSERTION FAILED%' then raise; end if;
    perform public.assert_true(true, 'a rotation needs at least two members');
  end;

  -- ── complete ───────────────────────────────────────────────────────────────
  v_result := public.complete_task(v_task, null, null, v_ankit, null, 'full again', 'rot-an-1');
  perform public.assert_true((v_result ->> 'duplicate')::boolean = false, 'first completion is recorded');
  perform public.assert_true((v_result ->> 'next_rotation_member')::uuid = v_adarsh,
                             'the turn advances to the next member after a completion');

  v_completion_id := (v_result ->> 'completion_id')::uuid;

  select current_member_id, current_index, version
  into v_member, v_index, v_version
  from public.rotation_states where task_id = v_task;

  perform public.assert_true(v_member = v_adarsh and v_index = 1,
                             'rotation state stored the advanced turn');
  perform public.assert_true(v_version = 2, 'rotation version increments once per advance');

  -- ── double tap protection ───────────────────────────────────────────────────
  v_result := public.complete_task(v_task, null, null, v_ankit, null, 'again?', 'rot-an-2');
  perform public.assert_true((v_result ->> 'duplicate')::boolean = true,
                             'the same member cannot complete the same rotation task twice in one day');

  select count(*) into v_index from public.task_completions
  where task_id = v_task and status = 'completed';
  perform public.assert_eq(v_index::int, 1, 'a duplicate attempt creates no extra history row');

  -- ── undo (correct an accidental completion) ────────────────────────────────
  v_result := public.undo_completion(v_completion_id, 'wrong day');
  perform public.assert_true((v_result ->> 'void')::boolean, 'a completion can be corrected');

  select current_member_id, current_index
  into v_member, v_index
  from public.rotation_states where task_id = v_task;
  perform public.assert_true(v_member = v_ankit and v_index = 0,
                             'undoing a completion puts the turn back where it was');

  if (select status from public.task_completions where id = v_completion_id) <> 'completed'
     and (select status from public.task_completions where id = v_completion_id) <> 'void' then
    raise exception 'ASSERTION FAILED: the corrected row must still exist';
  end if;
  perform public.assert_true(
    (select status = 'void'::public.completion_status from public.task_completions where id = v_completion_id),
    'a correction keeps the original row as an audit entry');

  -- the same member may now do it again
  v_result := public.complete_task(v_task, null, null, v_ankit, null, null, 'rot-an-3');
  perform public.assert_true((v_result ->> 'duplicate')::boolean = false,
                             'after a correction the turn can be completed again');

  -- ── skip ───────────────────────────────────────────────────────────────────
  v_result := public.manage_rotation(v_task, 'skip', null, 'away this week');
  perform public.assert_true((v_result ->> 'current_member_id')::uuid = v_anmol,
                             'skipping a turn moves to the next member');

  -- ── swap (current = Anmol) ────────────────────────────────────────────────
  v_result := public.manage_rotation(v_task, 'swap', v_ankit, null);
  perform public.assert_true((v_result ->> 'current_member_id')::uuid = v_ankit,
                             'swapping gives the turn to the chosen member');
  perform public.assert_true(
    (v_result -> 'member_ids') #>> '{0}' = v_anmol::text,
    'swapping exchanges the two positions instead of just jumping ahead');

  -- ── reassign ───────────────────────────────────────────────────────────────
  v_result := public.manage_rotation(v_task, 'reassign', v_ashish, null);
  perform public.assert_true((v_result ->> 'current_member_id')::uuid = v_ashish,
                             'reassigning sets the turn without changing the order');

  select version into v_version from public.rotation_states where task_id = v_task;
  perform public.assert_eq(v_version::int, 7,
    'version advanced exactly once per action (create, 2 completions, undo, skip, swap, reassign)');

  -- ── audit trail ─────────────────────────────────────────────────────────────
  perform public.assert_eq(
    (select count(*) from public.rotation_history where task_id = v_task)::int, 6,
    'every rotation action is written to the rotation history');

  perform public.assert_true(
    (select count(*) from public.rotation_history
      where task_id = v_task and action = 'undo') = 1,
    'an undo is recorded as its own rotation action');

  -- a voided completion is excluded from history but stays visible
  perform public.assert_eq(
    (select count(*) from public.task_completions where task_id = v_task)::int, 2,
    'completed + corrected rows are all preserved');

  perform public.assert_eq(
    (select count(*) from public.task_completions
      where task_id = v_task and status = 'completed')::int, 1,
    'only live completions are counted as completed');

  raise notice 'ok - rotation engine behaves as specified';
end
$$;

reset role;
