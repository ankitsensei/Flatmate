-- ============================================================================
-- FlatMate — 00010_performed_at.sql
-- Record when a chore was actually done, not just when it was logged.
--
-- The app can log a completion for a past date (up to 365 days back), so the
-- row needs both:
--   completion_date → which day it counts against (stats, schedules)
--   performed_at    → the exact date + time the flatmate says they did it
-- ============================================================================

alter table public.task_completions
  add column if not exists performed_at timestamptz;

-- Existing rows predate the feature. Their best available estimate is the
-- moment the completion was recorded.
update public.task_completions
set performed_at = created_at
where performed_at is null;

alter table public.task_completions
  alter column performed_at set default now(),
  alter column performed_at set not null;

create index if not exists task_completions_household_performed_idx
  on public.task_completions (household_id, performed_at desc);

-- ── complete_task ───────────────────────────────────────────────────────────
-- Same engine as 00005, plus an explicit performed-at timestamp. The old
-- 7-argument signature is dropped first: PostgreSQL treats a new argument as
-- an overload, and two defaults would make every call ambiguous.
drop function if exists public.complete_task(uuid, uuid, date, uuid, uuid[], text, text);

create or replace function public.complete_task(
  p_task_id uuid,
  p_assignment_id uuid default null,
  p_completion_date date default null,
  p_performed_by uuid default null,
  p_contributed_by uuid[] default null,
  p_notes text default null,
  p_idempotency_key text default null,
  p_performed_at timestamptz default null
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
  v_performed_at timestamptz;
  v_performed uuid;
  v_assignment_id uuid := p_assignment_id;
  v_assignment_status public.assignment_status;
  v_assigned_to uuid[] := '{}';
  v_rotation public.rotation_states;
  v_index_before int;
  v_index_after int;
  v_next_member uuid;
  v_completion_id uuid := null;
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

  -- Older clients (and queued offline items) may send only a date. Use noon
  -- in the flat's timezone as the best estimate for a past date; "today"
  -- still means "right now".
  v_performed_at := coalesce(
    p_performed_at,
    case
      when p_completion_date is not null and p_completion_date <> v_today
        then (p_completion_date::timestamp + time '12:00') at time zone v_tz
      else now()
    end
  );
  v_effective_date := coalesce(
    p_completion_date,
    (v_performed_at at time zone v_tz)::date
  );

  if v_effective_date > v_today then
    raise exception 'completion_date_in_future';
  end if;
  if v_effective_date < v_today - 365 then
    raise exception 'completion_date_too_old';
  end if;
  if v_performed_at > now() + interval '5 minutes' then
    raise exception 'completion_time_in_future';
  end if;
  if v_performed_at < now() - interval '366 days' then
    raise exception 'completion_time_too_old';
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
    (household_id, task_id, assignment_id, completion_date, performed_at, assigned_to,
     completed_by, performed_by, notes, idempotency_key)
  values
    (v_task.household_id, v_task.id, v_assignment_id, v_effective_date, v_performed_at,
     v_assigned_to, v_uid, v_performed, nullif(trim(coalesce(p_notes, '')), ''),
     nullif(p_idempotency_key, ''))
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
    set status = 'completed', completed_at = v_performed_at, completed_by = v_uid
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
        last_completed_at = v_performed_at,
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
    'performed_at', v_performed_at,
    'next_rotation_member', v_next_member
  );
end;
$$;

grant execute on function public.complete_task(uuid, uuid, date, uuid, uuid[], text, text, timestamptz)
  to authenticated;

-- ── activity payload ────────────────────────────────────────────────────────
-- Keep the activity feed's clock honest: a completion logged for last Friday
-- should read as last Friday, not "just now".
create or replace function public.on_completion_inserted()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_title text;
  v_performer text;
  v_actor text;
begin
  if new.status <> 'completed' then
    return new;
  end if;

  select t.title into v_title from public.tasks t where t.id = new.task_id;
  select coalesce(nullif(p.full_name, ''), 'Someone')
    into v_performer
  from public.profiles p where p.id = new.performed_by;
  select coalesce(nullif(p.full_name, ''), v_performer)
    into v_actor
  from public.profiles p where p.id = new.completed_by;

  insert into public.activity_logs (household_id, actor_id, action, entity_type, entity_id, summary, payload)
  values (
    new.household_id,
    new.completed_by,
    'task_completed',
    'task',
    new.task_id,
    v_performer || ' completed "' || coalesce(v_title, 'a task') || '"',
    jsonb_build_object(
      'completion_id', new.id,
      'task_title', v_title,
      'performed_by', new.performed_by,
      'completed_by', new.completed_by,
      'assigned_to', to_jsonb(new.assigned_to),
      'completion_date', new.completion_date,
      'performed_at', new.performed_at
    )
  );

  return new;
end;
$$;
