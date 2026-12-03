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
