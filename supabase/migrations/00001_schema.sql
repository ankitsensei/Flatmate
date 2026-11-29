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
