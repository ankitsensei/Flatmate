-- ============================================================================
-- FlatMate — 00005_completion_rotation.sql
-- The completion engine, the rotation engine and the statistics engine.
-- ============================================================================

-- ── complete_task ───────────────────────────────────────────────────────────
-- Atomic + concurrency-safe:
--   * it locks the task row BEFORE looking for duplicates, so two simultaneous
--     requests are serialised and the rotation can only advance once;
--   * it writes an idempotency key, so a replayed offline queue is harmless.
create or replace function public.complete_task(
  p_task_id uuid,
  p_assignment_id uuid default null,
  p_completion_date date default null,
  p_performed_by uuid default null,
  p_contributed_by uuid[] default null,
  p_notes text default null,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_task public.tasks;
  v_tz text;
  v_today date;
  v_effective_date date;
  v_performed uuid;
  v_assignment_id uuid := p_assignment_id;
  v_assignment_status public.assignment_status;
  v_assigned_to uuid[] := '{}';
  v_rotation public.rotation_states;
  v_index_before int;
  v_index_after int;
  v_next_member uuid;
  v_completion_id uuid := null;
  v_contrib uuid;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if p_task_id is null then raise exception 'task_required'; end if;

  select * into v_task from public.tasks where id = p_task_id;
  if not found then raise exception 'task_not_found'; end if;
  if not public.is_household_member(v_task.household_id) then raise exception 'not_authorized'; end if;
  if v_task.state = 'archived' then raise exception 'task_archived'; end if;

  -- Serialise every completion of this task: the concurrency guard.
  perform 1 from public.tasks where id = p_task_id for update;

  select timezone into v_tz from public.households where id = v_task.household_id;
  v_today := (now() at time zone v_tz)::date;
  v_effective_date := coalesce(p_completion_date, v_today);

  if v_effective_date > v_today then
    raise exception 'completion_date_in_future';
  end if;
  if v_effective_date < v_today - 365 then
    raise exception 'completion_date_too_old';
  end if;

  v_performed := coalesce(p_performed_by, v_uid);
  if not public.is_member_of(v_performed, v_task.household_id) then
    raise exception 'performer_not_member';
  end if;

  -- Replayed offline queue entry → report the original record, do nothing.
  if p_idempotency_key is not null then
    select id into v_completion_id
    from public.task_completions
    where household_id = v_task.household_id and idempotency_key = p_idempotency_key;

    if v_completion_id is not null then
      return jsonb_build_object('completion_id', v_completion_id, 'duplicate', true);
    end if;
  end if;

  if v_task.schedule_type in ('fixed_weekly', 'daily_shared') then
    -- ── dated assignment ────────────────────────────────────────────────────
    if v_assignment_id is null then
      select id, status into v_assignment_id, v_assignment_status
      from public.task_assignments
      where task_id = v_task.id and assigned_date = v_effective_date;
    else
      select status into v_assignment_status
      from public.task_assignments
      where id = v_assignment_id and task_id = v_task.id;
      if v_assignment_status is null then raise exception 'assignment_not_found'; end if;
    end if;

    if v_assignment_id is null then
      -- Assignment was never materialised (offline/manual completion): create it now.
      insert into public.task_assignments (household_id, task_id, assigned_date, schedule_version)
      select v_task.household_id, v_task.id, v_effective_date, coalesce(s.version, 1)
      from public.task_schedules s
      where s.task_id = v_task.id
      on conflict (task_id, assigned_date) do nothing;

      select id, status into v_assignment_id, v_assignment_status
      from public.task_assignments
      where task_id = v_task.id and assigned_date = v_effective_date;
    end if;

    select coalesce(array_agg(a.user_id order by a.created_at), '{}')
    into v_assigned_to
    from public.task_assignment_assignees a
    where a.assignment_id = v_assignment_id;

    if cardinality(v_assigned_to) = 0 then
      select public.assignment_assignees(s.kind, s.config, v_effective_date)
      into v_assigned_to
      from public.task_schedules s
      where s.task_id = v_task.id;

      insert into public.task_assignment_assignees (assignment_id, user_id)
      select v_assignment_id, u
      from unnest(v_assigned_to) as u
      where public.is_member_of(u, v_task.household_id)
      on conflict do nothing;

      select coalesce(array_agg(a.user_id order by a.created_at), '{}')
      into v_assigned_to
      from public.task_assignment_assignees a
      where a.assignment_id = v_assignment_id;
    end if;

    if v_assignment_status = 'completed' then
      select id into v_completion_id
      from public.task_completions
      where assignment_id = v_assignment_id and status = 'completed'
      limit 1;
      return jsonb_build_object('completion_id', v_completion_id, 'duplicate', true);
    end if;

    if v_assignment_status = 'skipped' then
      raise exception 'assignment_skipped';
    end if;

  elsif v_task.schedule_type = 'rotation' then
    -- ── rotation turn ────────────────────────────────────────────────────────
    select * into v_rotation
    from public.rotation_states
    where task_id = v_task.id
    for update;

    if not found then raise exception 'rotation_not_initialised'; end if;

    v_index_before := v_rotation.current_index;
    v_assigned_to := array[v_rotation.current_member_id];

    select id into v_completion_id
    from public.task_completions
    where task_id = v_task.id
      and status = 'completed'
      and completion_date = v_effective_date
      and performed_by = v_performed
    limit 1;

    if v_completion_id is not null then
      return jsonb_build_object('completion_id', v_completion_id, 'duplicate', true);
    end if;

  else
    -- ── on demand ────────────────────────────────────────────────────────────
    select coalesce(
             (select array_agg(x.v::uuid order by x.ord)
              from jsonb_array_elements_text(coalesce(s.config -> 'memberIds', '[]'::jsonb))
                   with ordinality as x(v, ord)),
             '{}')
    into v_assigned_to
    from public.task_schedules s
    where s.task_id = v_task.id;

    if cardinality(v_assigned_to) = 0 then
      select coalesce(array_agg(m.user_id), '{}')
      into v_assigned_to
      from public.household_members m
      where m.household_id = v_task.household_id;
    end if;
  end if;

  -- ── write the completion (unique indexes are the last line of defence) ────
  insert into public.task_completions
    (household_id, task_id, assignment_id, completion_date, assigned_to,
     completed_by, performed_by, notes, idempotency_key)
  values
    (v_task.household_id, v_task.id, v_assignment_id, v_effective_date, v_assigned_to,
     v_uid, v_performed, nullif(trim(coalesce(p_notes, '')), ''), nullif(p_idempotency_key, ''))
  on conflict do nothing
  returning id into v_completion_id;

  if v_completion_id is null then
    select id into v_completion_id
    from public.task_completions
    where task_id = v_task.id
      and status = 'completed'
      and ((v_assignment_id is not null and assignment_id = v_assignment_id)
           or (v_assignment_id is null
               and completion_date = v_effective_date
               and v_performed = any (assigned_to)))
    order by created_at desc
    limit 1;

    return jsonb_build_object('completion_id', v_completion_id, 'duplicate', true);
  end if;

  if p_contributed_by is not null then
    insert into public.task_completion_contributors (completion_id, user_id)
    select v_completion_id, c.uuid
    from unnest(p_contributed_by) as c(uuid)
    where c.uuid <> v_performed
      and public.is_member_of(c.uuid, v_task.household_id)
    on conflict do nothing;
  end if;

  if v_assignment_id is not null then
    update public.task_assignments
    set status = 'completed', completed_at = now(), completed_by = v_uid
    where id = v_assignment_id;
  end if;

  -- ── advance the rotation exactly once ──────────────────────────────────────
  if v_task.schedule_type = 'rotation' then
    v_index_after := (v_index_before + 1) % cardinality(v_rotation.member_ids);
    v_next_member := v_rotation.member_ids[v_index_after + 1];

    update public.rotation_states
    set current_index = v_index_after,
        current_member_id = v_next_member,
        version = version + 1,
        last_completed_at = now(),
        last_completed_by = v_performed
    where task_id = v_task.id;

    insert into public.rotation_history
      (household_id, task_id, action, from_index, to_index,
       from_member_id, to_member_id, actor_id, completion_id, notes)
    values
      (v_task.household_id, v_task.id, 'complete', v_index_before, v_index_after,
       v_rotation.member_ids[v_index_before + 1], v_next_member,
       v_uid, v_completion_id, nullif(trim(coalesce(p_notes, '')), ''));
  end if;

  return jsonb_build_object(
    'completion_id', v_completion_id,
    'duplicate', false,
    'assigned_to', to_jsonb(v_assigned_to),
    'performed_by', v_performed,
    'completion_date', v_effective_date,
    'next_rotation_member', v_next_member
  );
end;
$$;

-- ── undo_completion ────────────────────────────────────────────────────────
-- Corrections append an audit trail; they never delete history.
create or replace function public.undo_completion(p_completion_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  c public.task_completions;
  h public.rotation_history;
  v_title text;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;

  -- Lock order matches complete_task(): task row first, then completion row.
  perform 1 from public.tasks where id = (select task_id from public.task_completions where id = p_completion_id) for update;

  select * into c from public.task_completions where id = p_completion_id for update;
  if not found then raise exception 'completion_not_found'; end if;
  if not public.is_household_member(c.household_id) then raise exception 'not_authorized'; end if;
  if c.status = 'void' then
    return jsonb_build_object('completion_id', c.id, 'already_void', true);
  end if;

  perform 1 from public.tasks where id = c.task_id for update;

  select title into v_title from public.tasks where id = c.task_id;

  update public.task_completions
  set status = 'void',
      corrected_by = v_uid,
      corrected_at = now()
  where id = c.id;

  if c.assignment_id is not null then
    update public.task_assignments
    set status = 'pending', completed_at = null, completed_by = null
    where id = c.assignment_id and task_id = c.task_id;
  end if;

  select * into h
  from public.rotation_history
  where completion_id = c.id and action = 'complete'
  order by created_at desc
  limit 1;

  if found then
    update public.rotation_states
    set current_index = h.from_index,
        current_member_id = h.from_member_id,
        version = version + 1
    where task_id = c.task_id;

    insert into public.rotation_history
      (household_id, task_id, action, from_index, to_index,
       from_member_id, to_member_id, actor_id, completion_id, notes)
    values
      (c.household_id, c.task_id, 'undo', h.to_index, h.from_index,
       h.to_member_id, h.from_member_id, v_uid, c.id, nullif(trim(coalesce(p_reason, '')), ''));
  end if;

  perform public.log_activity(
    c.household_id, v_uid, 'completion_voided', 'task', c.task_id,
    'corrected a completion of "' || coalesce(v_title, 'a task') || '"'
  );

  return jsonb_build_object('completion_id', c.id, 'void', true);
end;
$$;

-- ── manage_rotation (skip / swap / reassign / manual correction) ─────────────
create or replace function public.manage_rotation(
  p_task_id uuid,
  p_action public.rotation_action,
  p_target uuid default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_rot public.rotation_states;
  v_tz text;
  v_today date;
  v_from_index int;
  v_from_member uuid;
  v_to_index int;
  v_to_member uuid;
  v_order uuid[];
  v_title text;
  v_summary text;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if p_action = 'complete' then raise exception 'use_complete_task'; end if;

  select t.title
  into v_title
  from public.tasks t
  where t.id = p_task_id;
  if v_title is null then raise exception 'task_not_found'; end if;
  if not public.is_household_member((select household_id from public.tasks where id = p_task_id)) then
    raise exception 'not_authorized';
  end if;

  select * into v_rot from public.rotation_states where task_id = p_task_id for update;
  if not found then raise exception 'rotation_not_initialised'; end if;

  v_from_index := v_rot.current_index;
  v_from_member := v_rot.current_member_id;
  v_order := v_rot.member_ids;
  v_tz := (select timezone from public.households where id = v_rot.household_id);
  v_today := (now() at time zone v_tz)::date;

  if p_action = 'skip' then
    v_to_index := (v_from_index + 1) % cardinality(v_order);
    v_to_member := v_order[v_to_index + 1];
    v_summary := 'skipped their turn — now ' || coalesce((select full_name from public.profiles where id = v_to_member), 'unknown');
  elsif p_action = 'swap' then
    if p_target is null or p_target = v_from_member then
      raise exception 'swap_target_required';
    end if;
    if not (p_target = any (v_order)) then
      raise exception 'target_not_in_rotation';
    end if;
    -- exchange the two positions so the rotation order stays fair
    v_order[array_position(v_order, p_target)] := v_from_member;
    v_order[v_from_index + 1] := p_target;
    v_to_index := v_from_index;
    v_to_member := p_target;
    v_summary := 'swapped turns with ' || coalesce((select full_name from public.profiles where id = p_target), 'unknown');
  elsif p_action in ('reassign', 'manual') then
    if p_target is null or not (p_target = any (v_order)) then
      raise exception 'target_not_in_rotation';
    end if;
    v_to_index := array_position(v_order, p_target) - 1;
    v_to_member := p_target;
    v_summary := case when p_action = 'manual'
                      then 'set the next turn to ' || coalesce((select full_name from public.profiles where id = p_target), 'unknown')
                      else 'reassigned the turn to ' || coalesce((select full_name from public.profiles where id = p_target), 'unknown') end;
  else
    raise exception 'invalid_action';
  end if;

  update public.rotation_states
  set member_ids = v_order,
      current_index = v_to_index,
      current_member_id = v_to_member,
      version = version + 1
  where task_id = p_task_id;

  insert into public.rotation_history
    (household_id, task_id, action, from_index, to_index,
     from_member_id, to_member_id, actor_id, notes)
  values
    ((select household_id from public.tasks where id = p_task_id), p_task_id, p_action,
     v_from_index, v_to_index, v_from_member, v_to_member, v_uid,
     nullif(trim(coalesce(p_notes, '')), ''));

  perform public.log_activity(
    (select household_id from public.tasks where id = p_task_id), v_uid,
    'rotation_' || p_action::text, 'task', p_task_id,
    v_summary || ' (turn for "' || v_title || '")'
  );

  return jsonb_build_object(
    'current_index', v_to_index,
    'current_member_id', v_to_member,
    'previous_member_id', v_from_member,
    'member_ids', to_jsonb(v_order)
  );
end;
$$;

-- ── household_stats ─────────────────────────────────────────────────────────
-- Transparent by construction: a completion split between several people
-- contributes 1 / participants to each of them instead of 1 full point each.
create or replace function public.household_stats(
  p_household_id uuid,
  p_from date default null,
  p_to date default null
)
returns jsonb
language plpgsql
security definer
stable
set search_path = public, pg_temp
as $$
declare
  v_tz text;
  v_today date;
  v_from date;
  v_to date;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not public.is_household_member(p_household_id) then raise exception 'not_authorized'; end if;

  select timezone into v_tz from public.households where id = p_household_id;
  v_today := (now() at time zone v_tz)::date;
  v_from := coalesce(p_from, v_today - 29);
  v_to   := coalesce(p_to, v_today);
  if v_to < v_from then
    v_from := v_to - 1;
  end if;

  return (
    with base as (
      select c.id,
             c.performed_by,
             1.0 / (1 + coalesce(ct.n, 0)) as points
      from public.task_completions c
      left join (
        select completion_id, count(*)::int as n
        from public.task_completion_contributors
        group by 1
      ) ct on ct.completion_id = c.id
      where c.household_id = p_household_id
        and c.status = 'completed'
        and c.completion_date between v_from and v_to
    ),
    people as (
      select b.performed_by as user_id, b.points from base b
      union all
      select tc.user_id, b.points
      from base b
      join public.task_completion_contributors tc on tc.completion_id = b.id
    ),
    led as (
      select performed_by as user_id, count(*)::int as n from base group by 1
    ),
    fair as (
      select user_id, sum(points)::numeric as pts, count(*)::int as participations
      from people group by user_id
    ),
    fair_total as (
      select coalesce(sum(pts), 0)::numeric as total from fair
    ),
    by_member as (
      select m.user_id,
             coalesce(nullif(p.full_name, ''), 'Member') as name,
             coalesce(led.n, 0)                            as led,
             round(coalesce(fair.pts, 0), 2)               as fair_share,
             case when fair_total.total > 0
                  then round((100 * coalesce(fair.pts, 0) / fair_total.total)::numeric, 1)
                  else 0 end                               as share_pct
      from public.household_members m
      join public.profiles p on p.id = m.user_id
      left join led  on led.user_id = m.user_id
      left join fair on fair.user_id = m.user_id
      cross join fair_total
      where m.household_id = p_household_id
      order by fair_share desc, name asc
    ),
    by_task as (
      select t.id as task_id,
             t.title,
             t.category,
             t.schedule_type,
             count(*)::int as completions,
             max(c.completion_date) as last_date,
             (
               select coalesce(pr.full_name, 'Member')
               from public.task_completions c2
               left join public.profiles pr on pr.id = c2.performed_by
               where c2.task_id = t.id and c2.status = 'completed'
               order by c2.completion_date desc, c2.created_at desc
               limit 1
             ) as last_by
      from public.task_completions c
      join public.tasks t on t.id = c.task_id
      where c.household_id = p_household_id
        and c.status = 'completed'
        and c.completion_date between v_from and v_to
      group by t.id, t.title, t.category, t.schedule_type
      order by count(*) desc, t.title asc
    ),
    trend as (
      select g.d::date as day,
             coalesce(x.cnt, 0)::int as completions
      from generate_series(v_from, v_to, '1 day') as g(d)
      left join (
        select completion_date, count(*)::int as cnt
        from public.task_completions
        where household_id = p_household_id
          and status = 'completed'
          and completion_date between v_from and v_to
        group by 1
      ) x on x.completion_date = g.d::date
      order by 1
    ),
    counts as (
      select
        (select count(*) from public.task_completions
          where household_id = p_household_id and status = 'completed'
            and completion_date between v_from and v_to)::int as completions,
        (select count(*) from public.task_completions
          where household_id = p_household_id and status = 'completed'
            and completion_date between v_today - 6 and v_today)::int as this_week,
        (select count(*) from public.task_completions
          where household_id = p_household_id and status = 'completed'
            and completion_date between v_today - 29 and v_today)::int as this_month,
        (select count(*) from public.task_completions
          where household_id = p_household_id and status = 'completed'
            and completion_date = v_today)::int as today,
        (select count(*) from public.task_assignments
          where household_id = p_household_id and status = 'pending'
            and assigned_date < v_today)::int as overdue,
        (select count(*) from public.task_assignments
          where household_id = p_household_id and status = 'pending'
            and assigned_date = v_today)::int as due_today
    )
    select jsonb_build_object(
      'range', jsonb_build_object('from', v_from, 'to', v_to, 'today', v_today),
      'totals', to_jsonb(counts),
      'by_member', coalesce((select jsonb_agg(to_jsonb(bm)) from by_member bm), '[]'::jsonb),
      'by_task',   coalesce((select jsonb_agg(to_jsonb(bt)) from by_task bt), '[]'::jsonb),
      'trend',     coalesce((select jsonb_agg(to_jsonb(tr)) from trend tr), '[]'::jsonb)
    )
    from counts
  );
end;
$$;

grant execute on function public.complete_task(uuid, uuid, date, uuid, uuid[], text, text) to authenticated;
grant execute on function public.undo_completion(uuid, text) to authenticated;
grant execute on function public.manage_rotation(uuid, public.rotation_action, uuid, text) to authenticated;
grant execute on function public.household_stats(uuid, date, date) to authenticated;
