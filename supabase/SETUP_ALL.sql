-- ============================================================================
-- FlatMate — COMPLETE DATABASE SETUP (run this ONE file, EXACTLY ONCE)
-- ============================================================================
--
-- How: Supabase Dashboard -> your project -> SQL Editor -> paste this whole
--       file -> Run.  Wait for "Success. No rows returned".
--
-- After running you must see this result row:
--
--     tables_created | 14
--
-- Do NOT run this file a second time. A guard statement at the top stops the
-- second run before it can damage anything.
--
-- This file is simply the fourteen files in supabase/migrations/ concatenated in
-- order (00001 -> 00014), exactly as they are tested locally.
-- ============================================================================

do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'households'
  ) then
    raise exception using
      message = 'FlatMate setup was already applied - do not run SETUP_ALL.sql a second time.',
      hint = 'Verify instead: select count(*) from information_schema.tables where table_schema = public (expect 14).';
  end if;
end $$;


-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 00001_schema.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- ============================================================================
-- FlatMate — 00001_schema.sql
-- Core tables: profiles, households, memberships, invitations, tasks,
-- schedules, assignments, completions, rotation, activity, notifications.
--
-- Run with:  supabase db push   (or see DEVELOPMENT.md for local testing)
-- ============================================================================

create extension if not exists pgcrypto;

-- ── Enumerations ────────────────────────────────────────────────────────────
create type public.household_role  as enum ('admin', 'member');
create type public.task_category   as enum ('food', 'cleaning', 'garbage', 'shopping', 'maintenance', 'other');
create type public.schedule_type   as enum ('fixed_weekly', 'daily_shared', 'rotation', 'on_demand');
create type public.task_state      as enum ('active', 'archived');
create type public.assignment_status as enum ('pending', 'completed', 'skipped');
create type public.completion_status  as enum ('completed', 'void');
create type public.rotation_action    as enum ('complete', 'skip', 'swap', 'reassign', 'manual', 'undo');

-- ── Shared triggers ──────────────────────────────────────────────────────────
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ── profiles ────────────────────────────────────────────────────────────────
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  full_name   text not null default '' check (char_length(full_name) <= 80),
  avatar_url  text,
  timezone    text not null default 'Asia/Kolkata',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index profiles_lower_email_idx on public.profiles (lower(email));

-- Create a profile row automatically when an auth user signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(coalesce(new.email, ''), '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ── households ──────────────────────────────────────────────────────────────
create table public.households (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(trim(name)) between 1 and 60),
  timezone    text not null default 'Asia/Kolkata',
  created_by  uuid not null references public.profiles (id) on delete restrict,
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index households_created_by_idx on public.households (created_by);

-- The creator always becomes an admin member.
create or replace function public.add_creator_as_member()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.household_members (household_id, user_id, role)
  values (new.id, new.created_by, 'admin')
  on conflict (household_id, user_id) do nothing;
  return new;
end;
$$;

create trigger households_after_insert
  after insert on public.households
  for each row execute function public.add_creator_as_member();

-- ── household_members ───────────────────────────────────────────────────────
create table public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  role         public.household_role not null default 'member',
  nickname     text check (nickname is null or char_length(nickname) <= 40),
  joined_at    timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (household_id, user_id)
);

create index household_members_user_idx on public.household_members (user_id);

-- A household must keep at least one admin.
create or replace function public.ensure_one_admin()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_remaining int;
begin
  if old.role = 'admin' and (tg_op = 'DELETE' or new.role <> 'admin') then
    -- count the *other* admins: the row being changed still exists at this point
    select count(*) into v_remaining
    from public.household_members
    where household_id = old.household_id
      and role = 'admin'
      and user_id <> old.user_id;

    if v_remaining = 0 then
      raise exception 'A household must keep at least one admin';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger household_members_guard
  before update or delete on public.household_members
  for each row execute function public.ensure_one_admin();

-- ── household_invitations ───────────────────────────────────────────────────
create table public.household_invitations (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  code         text not null unique check (char_length(code) between 6 and 16),
  role         public.household_role not null default 'member',
  email        text,
  invited_by   uuid not null references public.profiles (id) on delete cascade,
  max_uses     int not null default 20 check (max_uses between 1 and 1000),
  uses         int not null default 0 check (uses >= 0),
  expires_at   timestamptz not null,
  revoked_at   timestamptz,
  created_at   timestamptz not null default now()
);

create index household_invitations_household_idx on public.household_invitations (household_id, created_at desc);

-- ── notification_preferences + push tokens ──────────────────────────────────
create table public.notification_preferences (
  user_id       uuid not null references public.profiles (id) on delete cascade,
  household_id  uuid not null references public.households (id) on delete cascade,
  daily_reminder          boolean not null default true,
  daily_reminder_time     time not null default '09:00',
  upcoming_reminders      boolean not null default true,
  overdue_reminders       boolean not null default true,
  completion_notifications boolean not null default true,
  rotation_turn_notifications boolean not null default true,
  invitation_notifications boolean not null default true,
  quiet_hours_start time,
  quiet_hours_end   time,
  updated_at timestamptz not null default now(),
  primary key (user_id, household_id)
);

create table public.device_push_tokens (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  token      text not null unique,
  platform   text not null check (platform in ('ios', 'android', 'web')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index device_push_tokens_user_idx on public.device_push_tokens (user_id);

-- ── tasks ───────────────────────────────────────────────────────────────────
create table public.tasks (
  id             uuid primary key default gen_random_uuid(),
  household_id   uuid not null references public.households (id) on delete cascade,
  title          text not null check (char_length(trim(title)) between 1 and 80),
  description    text check (description is null or char_length(description) <= 500),
  category       public.task_category not null default 'other',
  icon           text not null default 'clipboard-list' check (char_length(icon) <= 40),
  color          text not null default '#10b981' check (color ~ '^#[0-9a-fA-F]{6}$'),
  schedule_type  public.schedule_type not null,
  state          public.task_state not null default 'active',
  start_date     date not null default (now() at time zone 'UTC')::date,
  end_date       date,
  archived_at    timestamptz,
  created_by     uuid not null references public.profiles (id) on delete restrict,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint task_dates_valid check (end_date is null or end_date >= start_date)
);

create index tasks_household_state_idx on public.tasks (household_id, state);
create index tasks_household_type_idx  on public.tasks (household_id, schedule_type);

-- ── task_schedules (one config row per task) ────────────────────────────────
-- config examples:
--   fixed_weekly: {"weekdays":[1,2,3], "mode":"explicit"|"cycled",
--                  "weekdayAssignees":{"1":"<uuid>","2":"<uuid>"},
--                  "memberIds":["<uuid>", ...]}
--   daily_shared: {"memberIds":["<uuid>", ...]}
--   rotation:     {"memberIds":["<uuid>", ...]}
--   on_demand:    {"allowAnyMember": true}
create table public.task_schedules (
  id                 uuid primary key default gen_random_uuid(),
  task_id            uuid not null unique references public.tasks (id) on delete cascade,
  household_id       uuid not null references public.households (id) on delete cascade,
  kind               public.schedule_type not null,
  config             jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
  reminder_enabled   boolean not null default false,
  reminder_time      time not null default '09:00',
  materialized_through date,
  version            int not null default 1 check (version >= 1),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index task_schedules_household_idx on public.task_schedules (household_id);

-- ── task_assignments (a dated row for date-based schedules) ─────────────────
create table public.task_assignments (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null references public.households (id) on delete cascade,
  task_id          uuid not null references public.tasks (id) on delete cascade,
  assigned_date    date not null,
  status           public.assignment_status not null default 'pending',
  due_time         time,
  completed_at     timestamptz,
  completed_by     uuid references public.profiles (id) on delete set null,
  schedule_version int not null default 1,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (task_id, assigned_date)
);

create index task_assignments_household_date_idx on public.task_assignments (household_id, assigned_date);
create index task_assignments_task_date_idx      on public.task_assignments (task_id, assigned_date desc);
create index task_assignments_pending_idx        on public.task_assignments (household_id, assigned_date) where status = 'pending';

create table public.task_assignment_assignees (
  assignment_id uuid not null references public.task_assignments (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (assignment_id, user_id)
);

create index task_assignment_assignees_user_idx on public.task_assignment_assignees (user_id);

-- ── task_completions (immutable history; corrections append, never erase) ───
create table public.task_completions (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null references public.households (id) on delete cascade,
  task_id          uuid not null references public.tasks (id) on delete cascade,
  assignment_id    uuid references public.task_assignments (id) on delete set null,
  completion_date  date not null default (now() at time zone 'UTC')::date,
  -- Snapshot of who was responsible at the moment of completion.
  assigned_to      uuid[] not null default '{}',
  completed_by     uuid not null references public.profiles (id) on delete restrict,
  performed_by     uuid not null references public.profiles (id) on delete restrict,
  status           public.completion_status not null default 'completed',
  notes            text check (notes is null or char_length(notes) <= 300),
  idempotency_key  text,
  corrects         uuid references public.task_completions (id) on delete set null,
  corrected_by     uuid references public.profiles (id) on delete set null,
  corrected_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- One live completion per assignment (prevents accidental double counting).
create unique index task_completions_assignment_uk
  on public.task_completions (task_id, assignment_id)
  where assignment_id is not null and status = 'completed';

-- Idempotency: replaying an offline queue must never duplicate a record.
create unique index task_completions_idempotency_uk
  on public.task_completions (household_id, idempotency_key)
  where idempotency_key is not null;

create index task_completions_task_date_idx     on public.task_completions (task_id, completion_date desc);
create index task_completions_household_date_idx on public.task_completions (household_id, completion_date desc);
create index task_completions_performer_idx     on public.task_completions (performed_by, completion_date desc);

create table public.task_completion_contributors (
  completion_id uuid not null references public.task_completions (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (completion_id, user_id)
);

create index task_completion_contributors_user_idx on task_completion_contributors (user_id);

-- ── rotation ────────────────────────────────────────────────────────────────
create table public.rotation_states (
  task_id           uuid primary key references public.tasks (id) on delete cascade,
  household_id      uuid not null references public.households (id) on delete cascade,
  member_ids        uuid[] not null,
  current_index     int not null default 0,
  current_member_id uuid not null,
  version           bigint not null default 1,
  last_completed_at timestamptz,
  last_completed_by uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint rotation_needs_two_members check (cardinality(member_ids) >= 2),
  constraint rotation_index_in_range    check (current_index >= 0 and current_index < cardinality(member_ids)),
  constraint rotation_member_in_order   check (current_member_id = any (member_ids))
);

create index rotation_states_household_idx on public.rotation_states (household_id);

create table public.rotation_history (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households (id) on delete cascade,
  task_id       uuid not null references public.tasks (id) on delete cascade,
  action        public.rotation_action not null,
  from_index    int not null,
  to_index      int not null,
  from_member_id uuid not null,
  to_member_id   uuid not null,
  actor_id      uuid references public.profiles (id) on delete set null,
  completion_id uuid references public.task_completions (id) on delete set null,
  notes         text check (notes is null or char_length(notes) <= 300),
  created_at    timestamptz not null default now()
);

create index rotation_history_task_idx     on public.rotation_history (task_id, created_at desc);
create index rotation_history_household_idx on public.rotation_history (household_id, created_at desc);

-- ── activity_logs ───────────────────────────────────────────────────────────
create table public.activity_logs (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  actor_id     uuid references public.profiles (id) on delete set null,
  action       text not null,
  entity_type  text not null default 'task',
  entity_id    uuid,
  summary      text not null check (char_length(summary) <= 200),
  payload      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);

create index activity_logs_household_created_idx on public.activity_logs (household_id, created_at desc);

-- ── updated_at triggers ─────────────────────────────────────────────────────
create trigger t_profiles_updated_at      before update on public.profiles               for each row execute function public.set_updated_at();
create trigger t_households_updated_at   before update on public.households            for each row execute function public.set_updated_at();
create trigger t_members_updated_at      before update on public.household_members      for each row execute function public.set_updated_at();
create trigger t_tasks_updated_at         before update on public.tasks                  for each row execute function public.set_updated_at();
create trigger t_schedules_updated_at    before update on public.task_schedules         for each row execute function public.set_updated_at();
create trigger t_assignments_updated_at  before update on public.task_assignments       for each row execute function public.set_updated_at();
create trigger t_completions_updated_at  before update on public.task_completions       for each row execute function public.set_updated_at();
create trigger t_rotation_updated_at      before update on public.rotation_states         for each row execute function public.set_updated_at();
create trigger t_notif_prefs_updated_at  before update on public.notification_preferences for each row execute function public.set_updated_at();

-- Bump the schedule version whenever its configuration changes so that
-- the client can tell future assignments need regeneration.
create or replace function public.bump_schedule_version()
returns trigger
language plpgsql
as $$
begin
  if new.config is distinct from old.config or new.kind is distinct from old.kind then
    new.version := old.version + 1;
  end if;
  return new;
end;
$$;

create trigger t_schedule_version
  before update on public.task_schedules
  for each row execute function public.bump_schedule_version();


-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 00002_security_helpers.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- ============================================================================
-- FlatMate — 00002_security_helpers.sql
-- SECURITY DEFINER helpers used by Row Level Security policies.
-- They must be SECURITY DEFINER so that reading household_members does not
-- recurse through its own RLS policies.
-- ============================================================================

create or replace function public.is_household_member(p_household_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.household_members m
    where m.household_id = p_household_id
      and m.user_id = auth.uid()
  );
$$;

create or replace function public.is_household_admin(p_household_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.household_members m
    where m.household_id = p_household_id
      and m.user_id = auth.uid()
      and m.role = 'admin'
  );
$$;

-- True when the caller can see the other profile because they live together.
create or replace function public.shares_household_with(p_other_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.household_members mine
    join public.household_members theirs
      on theirs.household_id = mine.household_id
     and theirs.user_id = p_other_id
    where mine.user_id = auth.uid()
  ) or auth.uid() = p_other_id;
$$;

-- Is a given user a member of the given household? (used by server logic)
create or replace function public.is_member_of(p_user_id uuid, p_household_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.household_members
    where household_id = p_household_id and user_id = p_user_id
  );
$$;

grant execute on function public.is_household_member(uuid) to authenticated, anon;
grant execute on function public.is_household_admin(uuid) to authenticated, anon;
grant execute on function public.shares_household_with(uuid) to authenticated, anon;
grant execute on function public.is_member_of(uuid, uuid) to authenticated, anon;


-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 00003_household_functions.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- ============================================================================
-- FlatMate — 00003_household_functions.sql
-- Household creation, invitations, joining, membership management.
-- All write paths go through SECURITY DEFINER functions so that authorization
-- is enforced by the database, never only by the mobile client.
-- ============================================================================

-- Secure invitation code generator: 10 characters, ~50 bits of entropy,
-- alphabet without ambiguous characters (0/O/1/I/L excluded).
create or replace function public.gen_invite_code(p_length int default 10)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  -- alphabet without ambiguous characters (0/O/1/I/L excluded) — 31 symbols
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_len      constant int  := length(v_alphabet);
  v_hex  text := '';
  v_code text := '';
  v_i    int;
  v_hi   int;
  v_lo   int;
begin
  -- Core PostgreSQL only (md5 / random / clock_timestamp / gen_random_uuid).
  -- This function is `security definer` with a locked search_path, so it can
  -- ONLY see pg_catalog + public: pgcrypto's gen_random_bytes lives in
  -- Supabase's `extensions` schema and is invisible here — that is exactly
  -- what made "Create invite code" fail with 42883 on a hosted project.
  while length(v_hex) < p_length * 2 loop
    v_hex := v_hex || md5(random()::text || clock_timestamp()::text || gen_random_uuid()::text);
  end loop;

  for v_i in 1..greatest(p_length, 0) loop
    v_hi := strpos('0123456789abcdef', substr(v_hex, 2 * v_i - 1, 1)) - 1;
    v_lo := strpos('0123456789abcdef', substr(v_hex, 2 * v_i, 1)) - 1;
    v_code := v_code || substr(v_alphabet, 1 + ((v_hi * 16 + v_lo) % v_len), 1);
  end loop;

  return v_code;
end;
$$;

-- ── create_household ─────────────────────────────────────────────────────────
create or replace function public.create_household(
  p_name text,
  p_timezone text default 'Asia/Kolkata'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_household public.households;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if char_length(trim(coalesce(p_name, ''))) < 1 or char_length(trim(p_name)) > 60 then
    raise exception 'invalid_household_name';
  end if;

  insert into public.households (name, timezone, created_by)
  values (trim(p_name), coalesce(nullif(p_timezone, ''), 'Asia/Kolkata'), v_uid)
  returning * into v_household;

  insert into public.notification_preferences (user_id, household_id)
  values (v_uid, v_household.id)
  on conflict do nothing;

  insert into public.activity_logs (household_id, actor_id, action, entity_type, entity_id, summary, payload)
  values (
    v_household.id, v_uid, 'household_created', 'household', v_household.id,
    'created the household "' || v_household.name || '"',
    jsonb_build_object('name', v_household.name)
  );

  return jsonb_build_object(
    'id', v_household.id,
    'name', v_household.name,
    'timezone', v_household.timezone
  );
end;
$$;

-- ── create_invitation ───────────────────────────────────────────────────────
create or replace function public.create_invitation(
  p_household_id uuid,
  p_ttl_seconds int default 604800,
  p_email text default null,
  p_role public.household_role default 'member'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_code text;
  v_live int;
  v_ttl int := least(greatest(coalesce(p_ttl_seconds, 604800), 300), 7776000); -- 5 min .. 90 days
  v_id uuid;
  v_expires timestamptz;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_household_admin(p_household_id) then
    raise exception 'not_authorized';
  end if;

  -- Basic abuse guard: a handful of live invitations is plenty for a flat.
  select count(*) into v_live
  from public.household_invitations
  where household_id = p_household_id
    and revoked_at is null
    and expires_at > now();

  if v_live >= 10 then
    raise exception 'too_many_invitations';
  end if;

  loop
    v_code := public.gen_invite_code(10);
    exit when not exists (select 1 from public.household_invitations where code = v_code);
  end loop;

  insert into public.household_invitations
    (household_id, code, role, email, invited_by, expires_at)
  values
    (p_household_id, v_code, p_role, nullif(lower(trim(coalesce(p_email, ''))), ''),
     v_uid, now() + make_interval(secs => v_ttl))
  returning id, expires_at into v_id, v_expires;

  return jsonb_build_object(
    'id', v_id,
    'code', v_code,
    'expires_at', v_expires,
    'role', p_role
  );
end;
$$;

-- ── join_household ───────────────────────────────────────────────────────────
create or replace function public.join_household(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_invite public.household_invitations;
  v_member public.household_members;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_invite
  from public.household_invitations
  where code = upper(trim(coalesce(p_code, '')))
  for update;

  if not found then
    raise exception 'invitation_not_found';
  end if;
  if v_invite.revoked_at is not null then
    raise exception 'invitation_revoked';
  end if;
  if v_invite.expires_at <= now() then
    raise exception 'invitation_expired';
  end if;
  if v_invite.uses >= v_invite.max_uses then
    raise exception 'invitation_exhausted';
  end if;

  insert into public.household_members (household_id, user_id, role)
  values (v_invite.household_id, v_uid, v_invite.role)
  on conflict (household_id, user_id) do nothing;

  update public.household_invitations
  set uses = uses + 1
  where id = v_invite.id;

  select * into v_member
  from public.household_members
  where household_id = v_invite.household_id and user_id = v_uid;

  insert into public.notification_preferences (user_id, household_id)
  values (v_uid, v_invite.household_id)
  on conflict do nothing;

  insert into public.activity_logs (household_id, actor_id, action, entity_type, entity_id, summary)
  values (v_invite.household_id, v_uid, 'member_joined', 'member', v_uid, 'joined the household');

  return jsonb_build_object(
    'household_id', v_invite.household_id,
    'role', v_member.role,
    'already_member', false
  );
end;
$$;

-- ── leave / remove member ────────────────────────────────────────────────────
create or replace function public.remove_member(p_household_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_role public.household_role;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;

  if p_user_id = v_uid then
    -- Leaving is always allowed (unless you are the last admin).
    if not public.is_household_member(p_household_id) then raise exception 'not_authorized'; end if;
  elsif not public.is_household_admin(p_household_id) then
    raise exception 'not_authorized';
  end if;

  select role into v_role from public.household_members
  where household_id = p_household_id and user_id = p_user_id;

  if v_role is null then
    raise exception 'member_not_found';
  end if;

  delete from public.household_members
  where household_id = p_household_id and user_id = p_user_id;

  delete from public.notification_preferences
  where household_id = p_household_id and user_id = p_user_id;

  insert into public.activity_logs (household_id, actor_id, action, entity_type, entity_id, summary)
  values (p_household_id, v_uid, case when p_user_id = v_uid then 'member_left' else 'member_removed' end,
          'member', p_user_id,
          case when p_user_id = v_uid then 'left the household' else 'removed a member' end);
end;
$$;

-- ── change role ──────────────────────────────────────────────────────────────
create or replace function public.set_member_role(p_household_id uuid, p_user_id uuid, p_role public.household_role)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not public.is_household_admin(p_household_id) then raise exception 'not_authorized'; end if;

  update public.household_members
  set role = p_role
  where household_id = p_household_id and user_id = p_user_id;

  if not found then raise exception 'member_not_found'; end if;
end;
$$;

-- ── revoke invitation ────────────────────────────────────────────────────────
create or replace function public.revoke_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_household uuid;
begin
  select household_id into v_household
  from public.household_invitations where id = p_invitation_id;

  if v_household is null then raise exception 'invitation_not_found'; end if;
  if not public.is_household_admin(v_household) then raise exception 'not_authorized'; end if;

  update public.household_invitations
  set revoked_at = now()
  where id = p_invitation_id and revoked_at is null;
end;
$$;

-- ── update household settings ────────────────────────────────────────────────
create or replace function public.update_household(
  p_household_id uuid,
  p_name text default null,
  p_timezone text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not public.is_household_admin(p_household_id) then raise exception 'not_authorized'; end if;

  update public.households
  set name = coalesce(nullif(trim(p_name), ''), name),
      timezone = coalesce(nullif(p_timezone, ''), timezone)
  where id = p_household_id;
end;
$$;

grant execute on function public.create_household(text, text) to authenticated;
grant execute on function public.create_invitation(uuid, int, text, public.household_role) to authenticated;
grant execute on function public.join_household(text) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
grant execute on function public.set_member_role(uuid, uuid, public.household_role) to authenticated;
grant execute on function public.revoke_invitation(uuid) to authenticated;
grant execute on function public.update_household(uuid, text, text) to authenticated;
grant execute on function public.gen_invite_code(int) to authenticated;


-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 00004_task_functions.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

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


-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 00005_completion_rotation.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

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


-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 00006_activity.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- ============================================================================
-- FlatMate — 00006_activity.sql
-- Trigger-based activity feed so the timeline can never be bypassed.
-- ============================================================================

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
      'completion_date', new.completion_date
    )
  );

  return new;
end;
$$;

create trigger t_activity_completion
  after insert on public.task_completions
  for each row execute function public.on_completion_inserted();

-- Membership changes are logged by the SECURITY DEFINER functions that perform
-- them (create_household / join_household / remove_member), so the activity
-- feed can never record a join twice.


-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 00007_rls.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- ============================================================================
-- FlatMate — 00007_rls.sql
-- Row Level Security: every household-owned table is isolated by household.
-- Tables whose writes must go through validated functions have NO insert/update
-- policy at all — that is deliberate: the only way to change them is the
-- SECURITY DEFINER function that checks membership and enforces the rules.
-- ============================================================================

alter table public.profiles                    enable row level security;
alter table public.households                  enable row level security;
alter table public.household_members           enable row level security;
alter table public.household_invitations       enable row level security;
alter table public.notification_preferences    enable row level security;
alter table public.device_push_tokens          enable row level security;
alter table public.tasks                       enable row level security;
alter table public.task_schedules              enable row level security;
alter table public.task_assignments            enable row level security;
alter table public.task_assignment_assignees   enable row level security;
alter table public.task_completions            enable row level security;
alter table public.task_completion_contributors enable row level security;
alter table public.rotation_states             enable row level security;
alter table public.rotation_history            enable row level security;
alter table public.activity_logs               enable row level security;

-- ── profiles ────────────────────────────────────────────────────────────────
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.shares_household_with(id));

create policy profiles_insert on public.profiles
  for insert to authenticated
  with check (id = auth.uid());

create policy profiles_update on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- ── households ───────────────────────────────────────────────────────────────
create policy households_select on public.households
  for select to authenticated
  using (public.is_household_member(id));

create policy households_insert on public.households
  for insert to authenticated
  with check (created_by = auth.uid());

create policy households_update on public.households
  for update to authenticated
  using (public.is_household_admin(id))
  with check (created_by = (select created_by from public.households where id = id));

create policy households_delete on public.households
  for delete to authenticated
  using (public.is_household_admin(id));

-- ── household_members (read only for clients; writes go through functions) ──
create policy members_select on public.household_members
  for select to authenticated
  using (user_id = auth.uid() or public.is_household_member(household_id));

create policy members_update on public.household_members
  for update to authenticated
  using (public.is_household_admin(household_id))
  with check (public.is_household_member(household_id));

create policy members_delete on public.household_members
  for delete to authenticated
  using (public.is_household_admin(household_id) or user_id = auth.uid());

-- ── household_invitations ────────────────────────────────────────────────────
create policy invitations_select on public.household_invitations
  for select to authenticated
  using (public.is_household_admin(household_id) or invited_by = auth.uid());

create policy invitations_insert on public.household_invitations
  for insert to authenticated
  with check (public.is_household_admin(household_id) and invited_by = auth.uid());

create policy invitations_update on public.household_invitations
  for update to authenticated
  using (public.is_household_admin(household_id))
  with check (public.is_household_admin(household_id));

create policy invitations_delete on public.household_invitations
  for delete to authenticated
  using (public.is_household_admin(household_id));

-- ── notification_preferences (own rows only) ──────────────────────────────────
create policy notification_prefs_all on public.notification_preferences
  for all to authenticated
  using (user_id = auth.uid() and public.is_household_member(household_id))
  with check (user_id = auth.uid() and public.is_household_member(household_id));

-- ── device_push_tokens (own rows only) ───────────────────────────────────────
create policy push_tokens_all on public.device_push_tokens
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ── tasks ─────────────────────────────────────────────────────────────────────
create policy tasks_select on public.tasks
  for select to authenticated
  using (public.is_household_member(household_id));

create policy tasks_insert on public.tasks
  for insert to authenticated
  with check (public.is_household_member(household_id) and created_by = auth.uid());

create policy tasks_update on public.tasks
  for update to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id) and created_by = (select created_by from public.tasks where id = id));

create policy tasks_delete on public.tasks
  for delete to authenticated
  using (public.is_household_member(household_id)
         and (public.is_household_admin(household_id) or created_by = auth.uid()));

-- ── schedules / assignments / completions / rotation: read for members ──────
-- (no write policies on purpose — writes only happen inside the engine
--  functions, which re-check membership and enforce the scheduling rules)
create policy schedules_select on public.task_schedules
  for select to authenticated
  using (public.is_household_member(household_id));

create policy assignments_select on public.task_assignments
  for select to authenticated
  using (public.is_household_member(household_id));

create policy assignment_assignees_select on public.task_assignment_assignees
  for select to authenticated
  using (exists (
    select 1 from public.task_assignments a
    where a.id = assignment_id and public.is_household_member(a.household_id)
  ));

create policy completions_select on public.task_completions
  for select to authenticated
  using (public.is_household_member(household_id));

create policy completion_contributors_select on public.task_completion_contributors
  for select to authenticated
  using (exists (
    select 1 from public.task_completions c
    where c.id = completion_id and public.is_household_member(c.household_id)
  ));

create policy rotation_states_select on public.rotation_states
  for select to authenticated
  using (public.is_household_member(household_id));

create policy rotation_history_select on public.rotation_history
  for select to authenticated
  using (public.is_household_member(household_id));

-- ── activity feed ────────────────────────────────────────────────────────────
create policy activity_select on public.activity_logs
  for select to authenticated
  using (public.is_household_member(household_id));

-- ── tighten the default public-schema grants ──────────────────────────────────
revoke insert, update, delete, truncate on
  public.household_members,
  public.task_schedules,
  public.task_assignments,
  public.task_assignment_assignees,
  public.task_completions,
  public.task_completion_contributors,
  public.rotation_states,
  public.rotation_history,
  public.activity_logs
from authenticated, anon;

revoke execute on function public.gen_invite_code(int) from authenticated, anon;


-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 00008_cover_and_swap.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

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


-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 00009_shared_completion_visibility.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- ============================================================================
-- FlatMate — 00009_shared_completion_visibility.sql
--
-- A shared completion stores one performer plus contributors. Two read
-- surfaces used to ignore the contributors:
--   * the activity feed said "Adarsh completed Breakfast";
--   * household_stats counted only "led" completions, so Anmol showed 0.
--
-- This migration fixes both without changing how a completion is written.
-- Safe to re-run.
-- ============================================================================

-- ── activity: name every participant, not just the performer ───────────────
-- `on_completion_inserted` runs when the completion row is inserted, before
-- complete_task() has added the contributors. This trigger runs after each
-- contributor row and rewrites the same activity entry with the full group:
--   "Adarsh completed "Breakfast""  →  "Adarsh & Anmol completed "Breakfast""
create or replace function public.on_completion_contributor_inserted()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_summary text;
  v_title text;
begin
  select t.title into v_title
  from public.task_completions c
  join public.tasks t on t.id = c.task_id
  where c.id = new.completion_id;

  select string_agg(
           coalesce(nullif(p.full_name, ''), 'Someone'),
           ' & ' order by d.ord, d.at
         )
  into v_summary
  from (
    select c.performed_by as user_id, 0 as ord, null::timestamptz as at
    from public.task_completions c
    where c.id = new.completion_id
    union all
    select tc.user_id, 1, tc.created_at
    from public.task_completion_contributors tc
    where tc.completion_id = new.completion_id
  ) d
  join public.profiles p on p.id = d.user_id;

  if v_summary is null then
    return new;
  end if;

  update public.activity_logs
  set summary = v_summary || ' completed "' || coalesce(v_title, 'a task') || '"'
  where action = 'task_completed'
    and payload ->> 'completion_id' = new.completion_id::text;

  return new;
end;
$$;

drop trigger if exists t_activity_completion_contributor
  on public.task_completion_contributors;
create trigger t_activity_completion_contributor
  after insert on public.task_completion_contributors
  for each row execute function public.on_completion_contributor_inserted();

-- ── backfill activity entries recorded before this migration ────────────────
-- The trigger only fixes new completions. Anything recorded earlier still
-- names the performer alone, so rewrite those summaries once. Idempotent:
-- rows already showing the full group are left untouched.
update public.activity_logs a
set summary = x.summary
from (
  select c.id as completion_id,
         string_agg(
           coalesce(nullif(p.full_name, ''), 'Someone'),
           ' & ' order by d.ord, d.at
         ) || ' completed "' || coalesce(t.title, 'a task') || '"' as summary
  from public.task_completions c
  join public.tasks t on t.id = c.task_id
  join (
    select c2.id as completion_id, c2.performed_by as user_id,
           0 as ord, null::timestamptz as at
    from public.task_completions c2
    union all
    select tc.completion_id, tc.user_id, 1, tc.created_at
    from public.task_completion_contributors tc
  ) d on d.completion_id = c.id
  join public.profiles p on p.id = d.user_id
  group by c.id, t.title
) x
where a.action = 'task_completed'
  and a.payload ->> 'completion_id' = x.completion_id::text
  and a.summary is distinct from x.summary;

-- ── household_stats: expose participations ─────────────────────────────────
-- `led` keeps its meaning (completions the member was performed_by for).
-- `participations` counts every completion the member took part in, performer
-- or contributor, so the leaderboard can show both Adarsh and Anmol as
-- having done a shared chore. Fair shares are unchanged.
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
             coalesce(fair.participations, 0)              as participations,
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

grant execute on function public.household_stats(uuid, date, date) to authenticated;


-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 00010_performed_at.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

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


-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 00011_task_delete.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- ============================================================================
-- FlatMate — 00011_task_delete.sql
-- Permanent task deletion.
--
-- Archiving is the safe default: it hides a task but keeps every completion
-- and rotation record. Deleting is for mistakes and duplicates, so it is
-- restricted to admins and the person who created the task. The activity feed
-- keeps a "deleted the task" entry even though the task row is gone.
-- ============================================================================

create or replace function public.delete_task(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_task public.tasks;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if p_task_id is null then raise exception 'task_required'; end if;

  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then raise exception 'task_not_found'; end if;

  if not public.is_household_member(v_task.household_id) then
    raise exception 'not_authorized';
  end if;

  if not (public.is_household_admin(v_task.household_id) or v_task.created_by = v_uid) then
    raise exception 'not_authorized';
  end if;

  -- entity_id has no foreign key on purpose: the audit entry outlives the
  -- task it describes. Everything else (schedule, assignments, completions,
  -- contributors, rotation) cascades from tasks.
  perform public.log_activity(
    v_task.household_id,
    v_uid,
    'task_deleted',
    'task',
    p_task_id,
    'deleted the task "' || v_task.title || '"'
  );

  delete from public.tasks where id = p_task_id;

  return jsonb_build_object('id', p_task_id);
end;
$$;

revoke all on function public.delete_task(uuid) from public;
grant execute on function public.delete_task(uuid) to authenticated;


-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 00012_completion_push.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- ============================================================================
-- FlatMate — 00012_completion_push.sql
-- Push "someone completed a task" to the other members of the flat.
--
-- The database already stores Expo push tokens and per-user notification
-- preferences. This migration turns those into an actual notification:
--
--   1. a trigger on task_completions builds one message per other member
--      (their devices, completion_notifications, quiet hours respected);
--   2. pg_net posts the batch to Expo's push service after commit.
--
-- pg_net is optional in local PostgreSQL (the test harness does not install
-- it), so the extension is enabled only when available. The recipient query
-- still works and is tested without it; sending simply becomes a no-op.
-- ============================================================================

create schema if not exists extensions;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    execute 'create extension if not exists pg_net with schema extensions';
  end if;
end
$$;

-- ── who should hear about this completion, and what should they see? ────────
-- The person who pressed the button is excluded: they already know. Everyone
-- else in the flat gets one row per registered device, unless they turned
-- completion notifications off or are inside their quiet hours.
create or replace function public.completion_push_recipients(
  p_completion_id uuid,
  p_now timestamptz default now()
)
returns table (
  user_id uuid,
  token   text,
  title   text,
  body    text,
  data    jsonb
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_completion     public.task_completions;
  v_task_title     text;
  v_household_name text;
  v_timezone       text;
  v_actor          text;
  v_performer      text;
  v_title          text;
  v_body           text;
  v_now_local      time;
begin
  select * into v_completion
  from public.task_completions
  where id = p_completion_id;

  if not found or v_completion.status <> 'completed' then
    return;
  end if;

  select t.title, h.name, h.timezone
  into v_task_title, v_household_name, v_timezone
  from public.tasks t
  join public.households h on h.id = t.household_id
  where t.id = v_completion.task_id;

  select coalesce(nullif(p.full_name, ''), 'Someone')
  into v_actor
  from public.profiles p
  where p.id = v_completion.completed_by;

  select coalesce(nullif(p.full_name, ''), v_actor)
  into v_performer
  from public.profiles p
  where p.id = v_completion.performed_by;

  if v_completion.performed_by is distinct from v_completion.completed_by then
    v_title := v_actor || ' marked "' || coalesce(v_task_title, 'a task') || '" done for ' || v_performer;
  else
    v_title := v_actor || ' completed "' || coalesce(v_task_title, 'a task') || '"';
  end if;

  v_body := 'Done ' || to_char(
    v_completion.performed_at at time zone coalesce(v_timezone, 'UTC'),
    'DD Mon, HH12:MI AM'
  ) || ' · ' || coalesce(v_household_name, 'your flat');

  v_now_local := (p_now at time zone coalesce(v_timezone, 'UTC'))::time;

  return query
  select
    m.user_id,
    d.token,
    v_title,
    v_body,
    jsonb_build_object(
      'taskId', v_completion.task_id,
      'householdId', v_completion.household_id,
      'completionId', v_completion.id
    )
  from public.household_members m
  join public.device_push_tokens d on d.user_id = m.user_id
  left join public.notification_preferences np
    on np.user_id = m.user_id
   and np.household_id = m.household_id
  where m.household_id = v_completion.household_id
    and m.user_id <> v_completion.completed_by
    and coalesce(np.completion_notifications, true)
    and not (
      np.quiet_hours_start is not null
      and np.quiet_hours_end is not null
      and np.quiet_hours_start <> np.quiet_hours_end
      and (
        (
          np.quiet_hours_start < np.quiet_hours_end
          and v_now_local >= np.quiet_hours_start
          and v_now_local < np.quiet_hours_end
        )
        or (
          np.quiet_hours_start > np.quiet_hours_end
          and (v_now_local >= np.quiet_hours_start or v_now_local < np.quiet_hours_end)
        )
      )
    );
end;
$$;

-- ── queue the batch with Expo ───────────────────────────────────────────────
-- One HTTP request carries every recipient's message. pg_net starts it after
-- the transaction commits, so a slow push service can never block "Done".
create or replace function public.dispatch_completion_push(p_completion_id uuid)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_messages jsonb;
  v_count    int;
begin
  select jsonb_agg(
    jsonb_build_object(
      'to', r.token,
      'title', r.title,
      'body', r.body,
      'data', r.data,
      'sound', 'default',
      'priority', 'high',
      'channelId', 'default'
    )
  )
  into v_messages
  from public.completion_push_recipients(p_completion_id) r;

  if v_messages is null then
    return 0;
  end if;

  v_count := jsonb_array_length(v_messages);

  -- Local PostgreSQL test databases do not ship pg_net. In that case the
  -- recipients are still queryable (and tested); only the HTTP hop is skipped.
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then
    return 0;
  end if;

  begin
    execute
      'select net.http_post(url := $1, body := $2, headers := $3)'
      using
        'https://exp.host/--/api/v2/push/send',
        v_messages,
        '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb;
  exception when others then
    -- A notification must never make the completion itself fail.
    raise warning 'completion push could not be queued: %', sqlerrm;
    return 0;
  end;

  return v_count;
end;
$$;

create or replace function public.on_completion_push()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'completed' then
    begin
      perform public.dispatch_completion_push(new.id);
    exception when others then
      raise warning 'completion push failed for %: %', new.id, sqlerrm;
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists t_push_completion on public.task_completions;
create trigger t_push_completion
  after insert on public.task_completions
  for each row execute function public.on_completion_push();

-- Tokens are private to the device owner, so neither recipient query nor
-- dispatcher is exposed to clients. The trigger runs as the table owner.
revoke all on function public.completion_push_recipients(uuid, timestamptz) from public;
revoke all on function public.dispatch_completion_push(uuid) from public;
revoke all on function public.on_completion_push() from public;
grant execute on function public.dispatch_completion_push(uuid) to service_role;


-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 00013_admin_task_management.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- ============================================================================
-- FlatMate — 00013_admin_task_management.sql
-- Only household admins can create or permanently delete tasks.
--
-- Editing stays available to every member: it only rewrites the future
-- schedule and never touches past completions. Adding a chore and removing
-- one for everybody are admin decisions.
--
-- The insert rule is a trigger rather than only an RLS policy because
-- `save_task` is SECURITY DEFINER and therefore bypasses the table policy.
-- Trusted server-side inserts (migrations, fixtures, service role) run with
-- no auth.uid() and remain allowed.
-- ============================================================================

create or replace function public.enforce_task_admin_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and not public.is_household_admin(new.household_id) then
    raise exception 'not_authorized';
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_admin_insert on public.tasks;
create trigger tasks_admin_insert
  before insert on public.tasks
  for each row execute function public.enforce_task_admin_insert();

revoke all on function public.enforce_task_admin_insert() from public;

-- Keep the table policies aligned for any direct client insert/delete. The
-- app uses `save_task` / `delete_task`, but the policy must not be looser than
-- the functions.
drop policy if exists tasks_insert on public.tasks;
create policy tasks_insert on public.tasks
  for insert to authenticated
  with check (public.is_household_admin(household_id) and created_by = auth.uid());

drop policy if exists tasks_delete on public.tasks;
create policy tasks_delete on public.tasks
  for delete to authenticated
  using (public.is_household_admin(household_id));

-- Recreate deletion without the old "creator may delete their own task"
-- exception. The audit entry still outlives the row it describes.
create or replace function public.delete_task(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_task public.tasks;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if p_task_id is null then raise exception 'task_required'; end if;

  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then raise exception 'task_not_found'; end if;

  if not public.is_household_member(v_task.household_id) then
    raise exception 'not_authorized';
  end if;

  if not public.is_household_admin(v_task.household_id) then
    raise exception 'not_authorized';
  end if;

  perform public.log_activity(
    v_task.household_id,
    v_uid,
    'task_deleted',
    'task',
    p_task_id,
    'deleted the task "' || v_task.title || '"'
  );

  delete from public.tasks where id = p_task_id;

  return jsonb_build_object('id', p_task_id);
end;
$$;

revoke all on function public.delete_task(uuid) from public;
grant execute on function public.delete_task(uuid) to authenticated;


-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
-- 00014_remove_notifications.sql
-- >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>

-- ============================================================================
-- FlatMate — 00014_remove_notifications.sql
-- Remove push notifications, daily reminders and notification preferences.
--
-- Notification support was never configured for the Android build (no
-- Firebase/FCM credentials), so the app and database no longer carry the
-- unused plumbing:
--
--   * completion-push trigger + pg_net dispatcher;
--   * device_push_tokens and notification_preferences tables (and policies);
--   * reminder_enabled / reminder_time columns on task_schedules;
--   * reminder parameters on save_task;
--   * writes to notification_preferences from the household RPCs.
--
-- Historical migrations stay untouched; this reverses their notification
-- pieces for existing databases and fresh setups alike.
-- ============================================================================

-- ── completion push trigger + dispatcher ────────────────────────────────────
drop trigger if exists t_push_completion on public.task_completions;
drop function if exists public.dispatch_completion_push(uuid);
drop function if exists public.completion_push_recipients(uuid, timestamptz);
drop function if exists public.on_completion_push();

-- ── household RPCs without notification_preferences ─────────────────────────
create or replace function public.create_household(
  p_name text,
  p_timezone text default 'Asia/Kolkata'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_household public.households;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if char_length(trim(coalesce(p_name, ''))) < 1 or char_length(trim(p_name)) > 60 then
    raise exception 'invalid_household_name';
  end if;

  insert into public.households (name, timezone, created_by)
  values (trim(p_name), coalesce(nullif(p_timezone, ''), 'Asia/Kolkata'), v_uid)
  returning * into v_household;

  insert into public.activity_logs (household_id, actor_id, action, entity_type, entity_id, summary, payload)
  values (
    v_household.id, v_uid, 'household_created', 'household', v_household.id,
    'created the household "' || v_household.name || '"',
    jsonb_build_object('name', v_household.name)
  );

  return jsonb_build_object(
    'id', v_household.id,
    'name', v_household.name,
    'timezone', v_household.timezone
  );
end;
$$;

create or replace function public.join_household(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_invite public.household_invitations;
  v_member public.household_members;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_invite
  from public.household_invitations
  where code = upper(trim(coalesce(p_code, '')))
  for update;

  if not found then
    raise exception 'invitation_not_found';
  end if;
  if v_invite.revoked_at is not null then
    raise exception 'invitation_revoked';
  end if;
  if v_invite.expires_at <= now() then
    raise exception 'invitation_expired';
  end if;
  if v_invite.uses >= v_invite.max_uses then
    raise exception 'invitation_exhausted';
  end if;

  insert into public.household_members (household_id, user_id, role)
  values (v_invite.household_id, v_uid, v_invite.role)
  on conflict (household_id, user_id) do nothing;

  update public.household_invitations
  set uses = uses + 1
  where id = v_invite.id;

  select * into v_member
  from public.household_members
  where household_id = v_invite.household_id and user_id = v_uid;

  insert into public.activity_logs (household_id, actor_id, action, entity_type, entity_id, summary)
  values (v_invite.household_id, v_uid, 'member_joined', 'member', v_uid, 'joined the household');

  return jsonb_build_object(
    'household_id', v_invite.household_id,
    'role', v_member.role,
    'already_member', false
  );
end;
$$;

create or replace function public.remove_member(p_household_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_role public.household_role;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;

  if p_user_id = v_uid then
    -- Leaving is always allowed (unless you are the last admin).
    if not public.is_household_member(p_household_id) then raise exception 'not_authorized'; end if;
  elsif not public.is_household_admin(p_household_id) then
    raise exception 'not_authorized';
  end if;

  select role into v_role from public.household_members
  where household_id = p_household_id and user_id = p_user_id;

  if v_role is null then
    raise exception 'member_not_found';
  end if;

  delete from public.household_members
  where household_id = p_household_id and user_id = p_user_id;

  insert into public.activity_logs (household_id, actor_id, action, entity_type, entity_id, summary)
  values (p_household_id, v_uid, case when p_user_id = v_uid then 'member_left' else 'member_removed' end,
          'member', p_user_id,
          case when p_user_id = v_uid then 'left the household' else 'removed a member' end);
end;
$$;

grant execute on function public.create_household(text, text) to authenticated;
grant execute on function public.join_household(text) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;

-- ── notification tables ─────────────────────────────────────────────────────
-- Their policies, indexes and the t_notif_prefs_updated_at trigger drop with
-- the tables.
drop table if exists public.device_push_tokens;
drop table if exists public.notification_preferences;

-- ── task reminders ──────────────────────────────────────────────────────────
alter table public.task_schedules
  drop column if exists reminder_enabled,
  drop column if exists reminder_time;

-- Removing parameters changes the signature, so the 13-argument overload must
-- be dropped explicitly instead of recreated.
drop function if exists public.save_task(
  uuid, uuid, text, text, public.task_category, text, text,
  public.schedule_type, date, date, jsonb, boolean, time
);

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
  p_config jsonb default '{}'::jsonb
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

  insert into public.task_schedules (task_id, household_id, kind, config, materialized_through)
  values (v_task.id, v_household_id, p_schedule_type, coalesce(p_config, '{}'::jsonb), v_today)
  on conflict (task_id) do update set
    kind = excluded.kind,
    config = excluded.config,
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

grant execute on function public.save_task(
  uuid, uuid, text, text, public.task_category, text, text,
  public.schedule_type, date, date, jsonb
) to authenticated;

-- ============================================================================
-- Verification — you must get one row back: "tables_created | 14"
-- ============================================================================
select count(*)::int as tables_created
from information_schema.tables
where table_schema = 'public' and table_type = 'BASE TABLE';
