-- ============================================================================
-- FlatMate — REPAIR: covering / swapping who does a chore
--          (relation public.assignment_covers does not exist,
--           or function public.cover_assignment does not exist)
-- ============================================================================
--
-- Symptom: the task detail sheet shows "Reassign an occurrence", but
--          confirming it fails — or the button never appears because the
--          database does not know about the feature yet.
--          Cause: migration 00008_cover_and_swap.sql has not been applied to
--          this project (or an older copy of materialize_assignments is
--          installed, which would delete the audit rows again).
--
-- Fix: install the cover/swap table, the two SECURITY DEFINER functions and
--      the updated materialise function that never wipes a recorded cover.
--
-- How: Supabase Dashboard -> SQL Editor -> paste this file -> Run.
--      Safe to run more than once (CREATE OR REPLACE / IF NOT EXISTS only).
--
-- After running you must see five rows, every one with ok = t:
--                  object                  | ok
--   ---------------------------------------+----
--    assignment_covers                     | t
--    covers_select_policy                  | t
--    cover_assignment()                    | t
--    swap_assignment_members()             | t
--    anon_blocked_from_cover_and_swap      | t
-- ============================================================================

-- ── 1. The audit table and the two functions (migration 00008) ─────────────
-- ── assignment_covers: append-only audit of every responsibility change ─────
create table if not exists public.assignment_covers (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null references public.households (id) on delete cascade,
  assignment_id   uuid not null references public.task_assignments (id) on delete cascade,
  task_id         uuid not null references public.tasks (id) on delete cascade,
  assigned_date   date not null,
  covered_user_id uuid not null references public.profiles (id) on delete cascade,
  cover_user_id   uuid not null references public.profiles (id) on delete cascade,
  kind            text not null default 'cover' check (kind in ('cover', 'swap')),
  actor_id        uuid not null references public.profiles (id) on delete cascade,
  created_at      timestamptz not null default now(),
  constraint covers_people_differ check (covered_user_id <> cover_user_id)
);

create index if not exists assignment_covers_household_date_idx
  on public.assignment_covers (household_id, assigned_date);
create index if not exists assignment_covers_assignment_idx
  on public.assignment_covers (assignment_id);

alter table public.assignment_covers enable row level security;

drop policy if exists covers_select on public.assignment_covers;
create policy covers_select on public.assignment_covers
  for select to authenticated
  using (public.is_household_member(household_id));

-- Every write goes through the SECURITY DEFINER functions below.
revoke insert, update, delete, truncate on public.assignment_covers
  from authenticated, anon;

-- ── cover_assignment ────────────────────────────────────────────────────────
-- Replaces one responsible person with another on ONE pending occurrence.
create or replace function public.cover_assignment(
  p_assignment_id uuid,
  p_covered_user_id uuid,
  p_cover_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_assignment record;
  v_covered_name text;
  v_cover_name text;
  v_actor_name text;
  v_summary text;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select a.id, a.household_id, a.task_id, a.assigned_date, a.status, t.title
    into v_assignment
  from public.task_assignments a
  join public.tasks t on t.id = a.task_id
  where a.id = p_assignment_id;

  if v_assignment.id is null then
    raise exception 'assignment_not_found';
  end if;
  if not public.is_household_member(v_assignment.household_id) then
    raise exception 'not_authorized';
  end if;
  if v_assignment.status <> 'pending' then
    -- history is immutable: fix a recorded occurrence by undoing it first.
    raise exception 'assignment_not_pending';
  end if;
  if p_covered_user_id = p_cover_user_id then
    raise exception 'cannot_cover_self';
  end if;
  if not public.is_member_of(p_covered_user_id, v_assignment.household_id)
     or not public.is_member_of(p_cover_user_id, v_assignment.household_id) then
    raise exception 'cover_user_not_member';
  end if;

  if not exists (
    select 1 from public.task_assignment_assignees
    where assignment_id = p_assignment_id and user_id = p_covered_user_id
  ) then
    raise exception 'covered_user_not_assigned';
  end if;
  if exists (
    select 1 from public.task_assignment_assignees
    where assignment_id = p_assignment_id and user_id = p_cover_user_id
  ) then
    raise exception 'already_assigned';
  end if;

  delete from public.task_assignment_assignees
  where assignment_id = p_assignment_id and user_id = p_covered_user_id;

  insert into public.task_assignment_assignees (assignment_id, user_id)
  values (p_assignment_id, p_cover_user_id);

  insert into public.assignment_covers
    (household_id, assignment_id, task_id, assigned_date,
     covered_user_id, cover_user_id, kind, actor_id)
  values
    (v_assignment.household_id, p_assignment_id, v_assignment.task_id, v_assignment.assigned_date,
     p_covered_user_id, p_cover_user_id, 'cover', v_uid);

  select coalesce(nullif(trim(p.full_name), ''), 'Someone')
    into v_covered_name from public.profiles p where p.id = p_covered_user_id;
  select coalesce(nullif(trim(p.full_name), ''), 'Someone')
    into v_cover_name from public.profiles p where p.id = p_cover_user_id;
  select coalesce(nullif(trim(p.full_name), ''), 'Someone')
    into v_actor_name from public.profiles p where p.id = v_uid;

  v_summary := v_cover_name || ' is covering ' || v_covered_name
               || ' on "' || v_assignment.title || '"';
  -- The activity feed prepends the actor's name only when the sentence does
  -- not already contain it. When a third flatmate arranges the cover their
  -- name is missing, so add it here and the line always reads as one.
  if v_actor_name is distinct from v_cover_name
     and v_actor_name is distinct from v_covered_name then
    v_summary := v_actor_name || ' arranged — ' || v_summary;
  end if;

  perform public.log_activity(
    v_assignment.household_id, v_uid, 'assignment_covered', 'task', v_assignment.task_id, v_summary
  );

  return jsonb_build_object(
    'assignment_id', v_assignment.id,
    'covered_user_id', p_covered_user_id,
    'cover_user_id', p_cover_user_id
  );
end;
$$;

-- ── swap_assignment_members ──────────────────────────────────────────────────
-- Exchanges one responsible person between two pending occurrences, which is
-- how a fair trade is expressed: "I take yours, you take mine."
create or replace function public.swap_assignment_members(
  p_assignment_a uuid,
  p_user_a uuid,
  p_assignment_b uuid,
  p_user_b uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_household uuid;
  va record;
  vb record;
  v_name_a text;
  v_name_b text;
  v_actor_name text;
  v_summary text;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if p_assignment_a = p_assignment_b then
    raise exception 'cannot_swap_same_task';
  end if;
  if p_user_a = p_user_b then
    raise exception 'cannot_cover_self';
  end if;

  select a.id, a.household_id, a.task_id, a.assigned_date, a.status, t.title
    into va
  from public.task_assignments a
  join public.tasks t on t.id = a.task_id
  where a.id = p_assignment_a;
  select a.id, a.household_id, a.task_id, a.assigned_date, a.status, t.title
    into vb
  from public.task_assignments a
  join public.tasks t on t.id = a.task_id
  where a.id = p_assignment_b;

  if va.id is null or vb.id is null then
    raise exception 'assignment_not_found';
  end if;
  if va.household_id <> vb.household_id then
    raise exception 'not_authorized';
  end if;
  v_household := va.household_id;
  if not public.is_household_member(v_household) then
    raise exception 'not_authorized';
  end if;
  if va.status <> 'pending' or vb.status <> 'pending' then
    raise exception 'assignment_not_pending';
  end if;

  if not public.is_member_of(p_user_a, v_household)
     or not public.is_member_of(p_user_b, v_household) then
    raise exception 'cover_user_not_member';
  end if;

  if not exists (select 1 from public.task_assignment_assignees
                 where assignment_id = p_assignment_a and user_id = p_user_a) then
    raise exception 'covered_user_not_assigned';
  end if;
  if not exists (select 1 from public.task_assignment_assignees
                 where assignment_id = p_assignment_b and user_id = p_user_b) then
    raise exception 'covered_user_not_assigned';
  end if;
  if exists (select 1 from public.task_assignment_assignees
             where assignment_id = p_assignment_a and user_id = p_user_b)
     or exists (select 1 from public.task_assignment_assignees
                where assignment_id = p_assignment_b and user_id = p_user_a) then
    raise exception 'already_assigned';
  end if;

  -- The two deletes/inserts happen in one statement set inside this
  -- transaction, so a swap can never half-apply.
  delete from public.task_assignment_assignees
  where (assignment_id = p_assignment_a and user_id = p_user_a)
     or (assignment_id = p_assignment_b and user_id = p_user_b);

  insert into public.task_assignment_assignees (assignment_id, user_id)
  values (p_assignment_a, p_user_b), (p_assignment_b, p_user_a);

  insert into public.assignment_covers
    (household_id, assignment_id, task_id, assigned_date,
     covered_user_id, cover_user_id, kind, actor_id)
  values
    (v_household, p_assignment_a, va.task_id, va.assigned_date, p_user_a, p_user_b, 'swap', v_uid),
    (v_household, p_assignment_b, vb.task_id, vb.assigned_date, p_user_b, p_user_a, 'swap', v_uid);

  select coalesce(nullif(trim(p.full_name), ''), 'Someone')
    into v_name_a from public.profiles p where p.id = p_user_a;
  select coalesce(nullif(trim(p.full_name), ''), 'Someone')
    into v_name_b from public.profiles p where p.id = p_user_b;
  select coalesce(nullif(trim(p.full_name), ''), 'Someone')
    into v_actor_name from public.profiles p where p.id = v_uid;

  v_summary := v_name_b || ' swapped with ' || v_name_a
               || ' between "' || va.title || '" and "' || vb.title || '"';
  if v_actor_name is distinct from v_name_a and v_actor_name is distinct from v_name_b then
    v_summary := v_actor_name || ' arranged — ' || v_summary;
  end if;

  perform public.log_activity(
    v_household, v_uid, 'assignment_swapped', 'task', va.task_id, v_summary
  );

  return jsonb_build_object(
    'assignment_a', p_assignment_a,
    'assignment_b', p_assignment_b,
    'user_a_now_on_b', p_user_b,
    'user_b_now_on_a', p_user_a
  );
end;
$$;

-- ── grants ──────────────────────────────────────────────────────────────────
grant execute on function public.cover_assignment(uuid, uuid, uuid) to authenticated;
grant execute on function public.swap_assignment_members(uuid, uuid, uuid, uuid) to authenticated;
-- PUBLIC would otherwise grant execute to every key, including the anon key.
revoke execute on function public.cover_assignment(uuid, uuid, uuid) from public, anon;
revoke execute on function public.swap_assignment_members(uuid, uuid, uuid, uuid) from public, anon;

-- ── 2. materialize_assignments — must skip covered occurrences ────────────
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

-- Verification — every row must be ok = t.
select 'assignment_covers' as object,
       to_regclass('public.assignment_covers') is not null as ok
union all
select 'covers_select_policy',
       exists (
         select 1 from pg_policies
         where schemaname = 'public'
           and tablename  = 'assignment_covers'
           and policyname = 'covers_select'
       )
union all
select 'cover_assignment()',
       has_function_privilege('authenticated', 'public.cover_assignment(uuid,uuid,uuid)', 'EXECUTE')
union all
select 'swap_assignment_members()',
       has_function_privilege('authenticated', 'public.swap_assignment_members(uuid,uuid,uuid,uuid)', 'EXECUTE')
union all
select 'anon_blocked_from_cover_and_swap',
       (not has_function_privilege('anon', 'public.cover_assignment(uuid,uuid,uuid)', 'EXECUTE'))
   and (not has_function_privilege('anon', 'public.swap_assignment_members(uuid,uuid,uuid,uuid)', 'EXECUTE'));
