-- ============================================================================
-- FlatMate — 00008_cover_and_swap.sql
-- Responsibility changes on a single dated occurrence:
--   * cover: "Adarsh is out today — Ankit does breakfast in his place."
--   * swap:  "Ankit takes Adarsh's breakfast and Adarsh takes Ankit's dinner."
--
-- Multi-person tasks already exist (task_assignment_assignees holds N people
-- per occurrence); this adds the ability to change WHO is responsible for one
-- occurrence, with an append-only audit trail, without touching completions.
--
-- Run with:  supabase db push   (or see DEVELOPMENT.md — existing projects can
--            run supabase/REPAIR_coverage.sql, which is the same content and
--            safe to re-run)
-- ============================================================================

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
