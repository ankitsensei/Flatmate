-- ============================================================================
-- FlatMate — 00004_task_functions.sql
-- Scheduling engine (materialisation), task CRUD, completion engine,
-- rotation engine and statistics.
--
-- Concurrency: complete_task() takes a row lock on the task *before* it looks
-- for duplicate completions, so two simultaneous requests are serialised and
-- can never advance a rotation twice.
-- ============================================================================

-- ── schedule helpers (pure) ──────────────────────────────────────────────────

-- Does this calendar date belong to the schedule at all?
create or replace function public.date_matches_schedule(
  p_kind public.schedule_type,
  p_config jsonb,
  p_date date
)
returns boolean
language plpgsql
immutable
as $$
declare
  v_dow int := extract(dow from p_date)::int;          -- 0 = Sunday .. 6 = Saturday
  v_weekdays int[];
begin
  if p_kind = 'daily_shared' then
    return true;
  end if;
  if p_kind <> 'fixed_weekly' then
    return false;
  end if;

  select coalesce(array_agg(x.v::int), '{}')
  into v_weekdays
  from jsonb_array_elements_text(coalesce(p_config -> 'weekdays', '[]'::jsonb)) as x(v);

  if cardinality(v_weekdays) = 0 then
    return true;                                        -- no weekday filter => every day
  end if;

  return v_dow = any (v_weekdays);
end;
$$;

-- Who is responsible on this calendar date?
create or replace function public.assignment_assignees(
  p_kind public.schedule_type,
  p_config jsonb,
  p_date date
)
returns uuid[]
language plpgsql
immutable
as $$
declare
  v_dow int := extract(dow from p_date)::int;
  v_weekdays int[] := '{}';
  v_pool uuid[] := '{}';
  v_explicit jsonb;
  v_result uuid[] := '{}';
  v_pos int;
begin
  if p_kind = 'daily_shared' then
    select coalesce(array_agg(x.v::uuid order by x.ord), '{}')
    into v_result
    from jsonb_array_elements_text(coalesce(p_config -> 'memberIds', '[]'::jsonb))
         with ordinality as x(v, ord);
    return v_result;
  end if;

  if p_kind <> 'fixed_weekly' then
    return '{}';
  end if;

  -- Explicit "who does which weekday" mapping wins.
  v_explicit := p_config -> 'weekdayAssignees';
  if v_explicit is not null and jsonb_typeof(v_explicit) = 'object' then
    select coalesce(array_agg(x.v::uuid order by x.ord), '{}')
    into v_result
    from jsonb_array_elements_text(coalesce(v_explicit -> to_char(v_dow, 'FM9999'), '[]'::jsonb))
         with ordinality as x(v, ord);
    if cardinality(v_result) > 0 then
      return v_result;
    end if;
  end if;

  -- Otherwise cycle through the shared member pool by weekday position.
  select coalesce(array_agg(x.v::uuid order by x.ord), '{}')
  into v_pool
  from jsonb_array_elements_text(coalesce(p_config -> 'memberIds', '[]'::jsonb))
       with ordinality as x(v, ord);
  if cardinality(v_pool) = 0 then
    return '{}';
  end if;

  select coalesce(array_agg(x.v::int), '{}')
  into v_weekdays
  from jsonb_array_elements_text(coalesce(p_config -> 'weekdays', '[]'::jsonb)) as x(v);

  if cardinality(v_weekdays) = 0 then
    v_pos := (v_dow % cardinality(v_pool)) + 1;
  else
    v_pos := 1 + ((coalesce(array_position(v_weekdays, v_dow), v_dow) - 1) % cardinality(v_pool));
  end if;

  return array[v_pool[v_pos]];
end;
$$;

-- ── activity helper (shared by task functions) ──────────────────────────────
create or replace function public.log_activity(
  p_household_id uuid,
  p_actor_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_summary text
)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  insert into public.activity_logs (household_id, actor_id, action, entity_type, entity_id, summary)
  values (p_household_id, p_actor_id, p_action, p_entity_type, p_entity_id, left(p_summary, 200));
$$;

-- ── save_task (create or update) ─────────────────────────────────────────────
create or replace function public.save_task(
  p_task_id uuid default null,
  p_household_id uuid default null,
  p_title text default null,
  p_description text default null,
  p_category public.task_category default 'other',
  p_icon text default 'clipboard-list',
  p_color text default '#10b981',
  p_schedule_type public.schedule_type default 'on_demand',
  p_start_date date default null,
  p_end_date date default null,
  p_config jsonb default '{}'::jsonb,
  p_reminder_enabled boolean default false,
  p_reminder_time time default '09:00'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_task public.tasks;
  v_household_id uuid := p_household_id;
  v_member_ids uuid[] := '{}';
  v_schedule_id uuid;
  v_tz text;
  v_today date;
  v_action text := 'task_created';
  v_summary text;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if char_length(trim(coalesce(p_title, ''))) < 1 or char_length(trim(p_title)) > 80 then
    raise exception 'invalid_title';
  end if;
  if p_start_date is not null and p_end_date is not null and p_end_date < p_start_date then
    raise exception 'invalid_date_range';
  end if;

  if p_task_id is not null then
    select * into v_task from public.tasks where id = p_task_id;
    if not found then raise exception 'task_not_found'; end if;
    v_household_id := v_task.household_id;
    v_action := 'task_updated';
  end if;

  if v_household_id is null then raise exception 'household_required'; end if;
  if not public.is_household_member(v_household_id) then raise exception 'not_authorized'; end if;

  select timezone into v_tz from public.households where id = v_household_id;
  v_today := (now() at time zone v_tz)::date;

  -- Resolve + validate the responsible members.
  select coalesce(array_agg(x.v::uuid order by x.ord), '{}')
  into v_member_ids
  from jsonb_array_elements_text(coalesce(p_config -> 'memberIds', '[]'::jsonb))
       with ordinality as x(v, ord);

  if p_schedule_type in ('rotation', 'daily_shared') and cardinality(v_member_ids) = 0 then
    raise exception 'members_required';
  end if;
  if p_schedule_type = 'rotation' and cardinality(v_member_ids) < 2 then
    raise exception 'rotation_needs_two_members';
  end if;
  if cardinality(v_member_ids) > 0 and exists (
    select 1 from unnest(v_member_ids) m(uuid)
    where not public.is_member_of(m.uuid, v_household_id)
  ) then
    raise exception 'member_not_in_household';
  end if;

  -- Validate explicit weekday assignees too.
  if p_config -> 'weekdayAssignees' is not null and jsonb_typeof(p_config -> 'weekdayAssignees') = 'object' then
    if exists (
      select 1
      from jsonb_each_text(p_config -> 'weekdayAssignees') as kv(k, v)
      where kv.v ~ '^[0-9a-fA-F-]{36}$'
        and not public.is_member_of(kv.v::uuid, v_household_id)
    ) then
      raise exception 'member_not_in_household';
    end if;
  end if;

  if p_task_id is null then
    insert into public.tasks
      (household_id, title, description, category, icon, color, schedule_type, start_date, end_date, created_by)
    values
      (v_household_id, trim(p_title), nullif(trim(coalesce(p_description, '')), ''),
       p_category, p_icon, p_color, p_schedule_type,
       coalesce(p_start_date, v_today), p_end_date, v_uid)
    returning * into v_task;
  else
    update public.tasks
    set title = trim(p_title),
        description = nullif(trim(coalesce(p_description, '')), ''),
        category = p_category,
        icon = p_icon,
        color = p_color,
        schedule_type = p_schedule_type,
        start_date = coalesce(p_start_date, start_date),
        end_date = p_end_date
    where id = v_task.id
    returning * into v_task;
  end if;

  insert into public.task_schedules (task_id, household_id, kind, config, reminder_enabled, reminder_time, materialized_through)
  values (v_task.id, v_household_id, p_schedule_type, coalesce(p_config, '{}'::jsonb),
          coalesce(p_reminder_enabled, false), coalesce(p_reminder_time, time '09:00'), v_today)
  on conflict (task_id) do update set
    kind = excluded.kind,
    config = excluded.config,
    reminder_enabled = excluded.reminder_enabled,
    reminder_time = excluded.reminder_time,
    materialized_through = excluded.materialized_through
  returning id into v_schedule_id;

  -- Rotation bookkeeping (the roster may change over time; keep the turn).
  if p_schedule_type = 'rotation' then
    insert into public.rotation_states (task_id, household_id, member_ids, current_index, current_member_id)
    values (v_task.id, v_household_id, v_member_ids, 0, v_member_ids[1])
    on conflict (task_id) do update set
      member_ids = excluded.member_ids,
      current_index = case
        when rotation_states.current_member_id = any (excluded.member_ids)
          then coalesce(array_position(excluded.member_ids, rotation_states.current_member_id), 1) - 1
        else 0
      end,
      current_member_id = case
        when rotation_states.current_member_id = any (excluded.member_ids)
          then rotation_states.current_member_id
        else excluded.member_ids[1]
      end,
      version = rotation_states.version + 1;
  end if;

  if v_action = 'task_created' then
    v_summary := 'created the task "' || v_task.title || '"';
  else
    v_summary := 'updated the task "' || v_task.title || '"';
  end if;
  perform public.log_activity(v_household_id, v_uid, v_action, 'task', v_task.id, v_summary);

  return jsonb_build_object(
    'id', v_task.id,
    'household_id', v_household_id,
    'schedule_id', v_schedule_id,
    'schedule_type', v_task.schedule_type
  );
end;
$$;

-- ── archive / restore ────────────────────────────────────────────────────────
create or replace function public.set_task_state(p_task_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_task public.tasks;
  v_tz text;
  v_today date;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;

  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then raise exception 'task_not_found'; end if;
  if not public.is_household_member(v_task.household_id) then raise exception 'not_authorized'; end if;

  select timezone into v_tz from public.households where id = v_task.household_id;
  v_today := (now() at time zone v_tz)::date;

  update public.tasks
  set state = case when p_archived then 'archived'::public.task_state else 'active'::public.task_state end,
      archived_at = case when p_archived then now() else null end
  where id = p_task_id;

  if p_archived then
    delete from public.task_assignments
    where task_id = p_task_id
      and status = 'pending'
      and assigned_date >= v_today;
  end if;

  perform public.log_activity(
    v_task.household_id, v_uid,
    case when p_archived then 'task_archived' else 'task_restored' end,
    'task', p_task_id,
    (case when p_archived then 'archived' else 'restored' end) || ' the task "' || v_task.title || '"'
  );
end;
$$;

-- ── materialise dated assignments ────────────────────────────────────────────
-- Idempotent, windowed and never touches completed/skipped history.
create or replace function public.materialize_assignments(
  p_household_id uuid,
  p_from date default null,
  p_to date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_tz text;
  v_today date;
  v_from date;
  v_to date;
  v_backfill_from date;
  v_backfill_to date;
  v_future_from date;
  v_future_to date;
  v_row record;
  v_n int := 0;
  v_generated int := 0;
  v_removed int := 0;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if not public.is_household_member(p_household_id) then raise exception 'not_authorized'; end if;

  select timezone into v_tz from public.households where id = p_household_id;
  if v_tz is null then raise exception 'household_not_found'; end if;

  v_today := (now() at time zone v_tz)::date;
  v_from := coalesce(p_from, v_today);
  v_to := coalesce(p_to, v_today + 21);
  if v_to > v_today + 90 then
    v_to := v_today + 90;                  -- never generate an unbounded number of rows
  end if;
  if v_to < v_from then
    v_to := v_from;
  end if;

  -- 1. Archived tasks must stop producing future work.
  --    Occurrences somebody has already covered are kept: deleting them would
  --    cascade-delete the audit rows in assignment_covers.
  delete from public.task_assignments a
  using public.tasks t
  where t.id = a.task_id
    and t.household_id = p_household_id
    and t.state = 'archived'
    and a.status = 'pending'
    and a.assigned_date >= v_today
    and not exists (select 1 from public.assignment_covers c where c.assignment_id = a.id);
  get diagnostics v_removed = row_count;

  -- 2. Per active date-based task.
  for v_row in
    select t.id             as task_id,
           t.start_date,
           t.end_date,
           s.kind,
           s.config,
           s.materialized_through,
           s.version
    from public.tasks t
    join public.task_schedules s on s.task_id = t.id
    where t.household_id = p_household_id
      and t.state = 'active'
      and s.kind in ('fixed_weekly', 'daily_shared')
    order by t.id
  loop
    -- 2a. Backfill dates that were never generated (missed fixed tasks stay visible).
    v_backfill_to   := least(v_today - 1, coalesce(v_row.end_date, v_today - 1));
    v_backfill_from := greatest(
      coalesce(v_row.materialized_through + 1, v_row.start_date),
      v_row.start_date,
      v_today - 180                       -- sane lower bound
    );

    if v_backfill_from <= v_backfill_to then
      insert into public.task_assignments (household_id, task_id, assigned_date, schedule_version)
      select p_household_id, v_row.task_id, g.d::date, v_row.version
      from generate_series(v_backfill_from, v_backfill_to, '1 day') as g(d)
      where public.date_matches_schedule(v_row.kind, v_row.config, g.d::date)
      on conflict (task_id, assigned_date) do nothing;

      get diagnostics v_n = row_count;
      v_generated := v_generated + v_n;
    end if;

    -- 2b. Resync the future against the current schedule.
    --     Only 'pending' rows are replaced, so history is never rewritten —
    --     and occurrences with a recorded cover are never replaced, or a
    --     cover the flat agreed on would silently revert to the rota.
    v_future_from := greatest(v_today, v_row.start_date, v_from);
    -- never shrink coverage below what was already generated
    v_future_to   := least(
      greatest(v_to, coalesce(v_row.materialized_through, v_today)),
      coalesce(v_row.end_date, date '9999-12-31')
    );

    delete from public.task_assignments a
    where a.task_id = v_row.task_id
      and a.status = 'pending'
      and a.assigned_date >= v_future_from
      and (a.assigned_date <= v_future_to
           or (v_row.end_date is not null and a.assigned_date > v_row.end_date))
      and not exists (select 1 from public.assignment_covers c where c.assignment_id = a.id);
    get diagnostics v_n = row_count;
    v_removed := v_removed + v_n;

    if v_future_from <= v_future_to then
      insert into public.task_assignments (household_id, task_id, assigned_date, schedule_version)
      select p_household_id, v_row.task_id, g.d::date, v_row.version
      from generate_series(v_future_from, v_future_to, '1 day') as g(d)
      where public.date_matches_schedule(v_row.kind, v_row.config, g.d::date)
      on conflict (task_id, assigned_date) do nothing;

      get diagnostics v_n = row_count;
      v_generated := v_generated + v_n;
    end if;

    update public.task_schedules
    set materialized_through = greatest(coalesce(v_row.materialized_through, v_today), v_to)
    where task_id = v_row.task_id;
  end loop;

  -- 3. Make sure every dated assignment knows who is responsible.
  --    Rows that already carry assignees (i.e. historical rows) are untouched,
  --    so editing a schedule can never rewrite the past.
  insert into public.task_assignment_assignees (assignment_id, user_id)
  select a.id, u.uuid
  from public.task_assignments a
  join public.task_schedules s on s.task_id = a.task_id
  cross join lateral unnest(public.assignment_assignees(s.kind, s.config, a.assigned_date)) as u(uuid)
  where a.household_id = p_household_id
    and not exists (
      select 1 from public.task_assignment_assignees x
      where x.assignment_id = a.id
    )
    and public.is_member_of(u.uuid, p_household_id)
  on conflict do nothing;

  return jsonb_build_object(
    'generated', v_generated,
    'removed', v_removed,
    'from', v_from,
    'to', v_to,
    'today', v_today
  );
end;
$$;

grant execute on function public.date_matches_schedule(public.schedule_type, jsonb, date) to authenticated;
grant execute on function public.assignment_assignees(public.schedule_type, jsonb, date) to authenticated;
grant execute on function public.save_task(uuid, uuid, text, text, public.task_category, text, text, public.schedule_type, date, date, jsonb, boolean, time) to authenticated;
grant execute on function public.set_task_state(uuid, boolean) to authenticated;
grant execute on function public.materialize_assignments(uuid, date, date) to authenticated;
