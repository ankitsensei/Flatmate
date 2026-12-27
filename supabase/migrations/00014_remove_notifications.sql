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
