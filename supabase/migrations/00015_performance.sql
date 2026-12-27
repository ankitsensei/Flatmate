-- ============================================================================
-- FlatMate — 00015_performance.sql
-- Collapse the Home / Tasks query fan-outs into two household snapshot RPCs.
--
-- Both functions are security definer (so RLS + joins resolve in one round
-- trip), volatile (they may lazily regenerate assignments), auth-guarded in
-- the order auth → household existence → membership, and executable only by
-- authenticated users. They only call materialize_assignments() when the
-- generated rota is actually stale or missing assignees, so the common case is
-- a single read-only round trip.
-- ============================================================================

create or replace function public.household_day(
  p_household_id uuid,
  p_date date default null
)
returns jsonb
language plpgsql
security definer
volatile
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_tz text;
  v_today date;
  v_date date;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select timezone into v_tz
  from public.households
  where id = p_household_id;

  if v_tz is null then
    raise exception 'household_not_found';
  end if;

  if not public.is_household_member(p_household_id) then
    raise exception 'not_authorized';
  end if;

  v_today := (now() at time zone v_tz)::date;
  v_date := coalesce(p_date, v_today);

  -- Only regenerate when there is something to do:
  --   1. active date-based schedules whose window is missing/stale;
  --   2. archived tasks still holding uncoverable pending future rows;
  --   3. target-day assignments with no assignees.
  if exists (
    select 1
    from public.tasks t
    join public.task_schedules s on s.task_id = t.id
    where t.household_id = p_household_id
      and t.state = 'active'
      and s.kind in ('fixed_weekly', 'daily_shared')
      and (s.materialized_through is null or s.materialized_through < v_today + 21)
    union all
    select 1
    from public.task_assignments a
    join public.tasks t on t.id = a.task_id
    where a.household_id = p_household_id
      and t.state = 'archived'
      and a.status = 'pending'
      and a.assigned_date >= v_today
      and not exists (
        select 1 from public.assignment_covers c where c.assignment_id = a.id
      )
    union all
    select 1
    from public.task_assignments a
    where a.household_id = p_household_id
      and a.assigned_date = v_date
      and not exists (
        select 1 from public.task_assignment_assignees aa
        where aa.assignment_id = a.id
      )
  ) then
    perform public.materialize_assignments(p_household_id);
  end if;

  return jsonb_build_object(
    'date', v_date,
    'timezone', v_tz,
    'members', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'household_id', m.household_id,
          'user_id', m.user_id,
          'role', m.role,
          'nickname', m.nickname,
          'joined_at', m.joined_at,
          'created_at', m.created_at,
          'updated_at', m.updated_at,
          'profile', jsonb_build_object(
            'id', p.id,
            'full_name', p.full_name,
            'avatar_url', p.avatar_url,
            'email', p.email
          )
        )
        order by m.joined_at asc, m.user_id asc
      )
      from public.household_members m
      join public.profiles p on p.id = m.user_id
      where m.household_id = p_household_id
    ), '[]'::jsonb),
    'assignments', coalesce((
      select jsonb_agg(
        to_jsonb(a) || jsonb_build_object(
          'task', to_jsonb(t) || jsonb_build_object(
            'schedule',
            case
              when s.id is null then null
              else jsonb_build_object(
                'id', s.id,
                'kind', s.kind,
                'config', s.config,
                'version', s.version
              )
            end
          ),
          'assignees', coalesce((
            select jsonb_agg(aa.user_id order by aa.created_at asc, aa.user_id asc)
            from public.task_assignment_assignees aa
            where aa.assignment_id = a.id
          ), '[]'::jsonb)
        )
        order by a.created_at asc, a.id asc
      )
      from public.task_assignments a
      join public.tasks t on t.id = a.task_id
      left join public.task_schedules s on s.task_id = t.id
      where a.household_id = p_household_id
        and a.assigned_date = v_date
    ), '[]'::jsonb),
    'completions', coalesce((
      select jsonb_agg(
        to_jsonb(c) || jsonb_build_object(
          'contributors', coalesce((
            select jsonb_agg(tc.user_id order by tc.created_at asc, tc.user_id asc)
            from public.task_completion_contributors tc
            where tc.completion_id = c.id
          ), '[]'::jsonb),
          'task', jsonb_build_object(
            'id', t.id,
            'title', t.title,
            'category', t.category,
            'icon', t.icon,
            'color', t.color
          )
        )
        order by c.performed_at desc, c.created_at desc, c.id desc
      )
      from public.task_completions c
      join public.tasks t on t.id = c.task_id
      where c.household_id = p_household_id
        and c.completion_date = v_date
        and c.status = 'completed'
    ), '[]'::jsonb),
    'rotations', coalesce((
      select jsonb_agg(
        to_jsonb(r) || jsonb_build_object(
          'task', jsonb_build_object(
            'id', t.id,
            'title', t.title,
            'category', t.category,
            'icon', t.icon,
            'color', t.color,
            'state', t.state
          )
        )
        order by r.created_at asc, r.task_id asc
      )
      from public.rotation_states r
      join public.tasks t on t.id = r.task_id
      where r.household_id = p_household_id
    ), '[]'::jsonb),
    'activity', coalesce((
      select jsonb_agg(to_jsonb(al) order by al.created_at desc, al.id desc)
      from (
        select *
        from public.activity_logs
        where household_id = p_household_id
        order by created_at desc, id desc
        limit 3
      ) al
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.household_tasks_snapshot(
  p_household_id uuid,
  p_date date default null,
  p_include_archived boolean default false
)
returns jsonb
language plpgsql
security definer
volatile
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_tz text;
  v_today date;
  v_date date;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select timezone into v_tz
  from public.households
  where id = p_household_id;

  if v_tz is null then
    raise exception 'household_not_found';
  end if;

  if not public.is_household_member(p_household_id) then
    raise exception 'not_authorized';
  end if;

  v_today := (now() at time zone v_tz)::date;
  v_date := coalesce(p_date, v_today);

  if exists (
    select 1
    from public.tasks t
    join public.task_schedules s on s.task_id = t.id
    where t.household_id = p_household_id
      and t.state = 'active'
      and s.kind in ('fixed_weekly', 'daily_shared')
      and (s.materialized_through is null or s.materialized_through < v_today + 21)
    union all
    select 1
    from public.task_assignments a
    join public.tasks t on t.id = a.task_id
    where a.household_id = p_household_id
      and t.state = 'archived'
      and a.status = 'pending'
      and a.assigned_date >= v_today
      and not exists (
        select 1 from public.assignment_covers c where c.assignment_id = a.id
      )
    union all
    select 1
    from public.task_assignments a
    where a.household_id = p_household_id
      and a.assigned_date = v_date
      and not exists (
        select 1 from public.task_assignment_assignees aa
        where aa.assignment_id = a.id
      )
  ) then
    perform public.materialize_assignments(p_household_id);
  end if;

  return jsonb_build_object(
    'date', v_date,
    'timezone', v_tz,
    'members', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'household_id', m.household_id,
          'user_id', m.user_id,
          'role', m.role,
          'nickname', m.nickname,
          'joined_at', m.joined_at,
          'created_at', m.created_at,
          'updated_at', m.updated_at,
          'profile', jsonb_build_object(
            'id', p.id,
            'full_name', p.full_name,
            'avatar_url', p.avatar_url,
            'email', p.email
          )
        )
        order by m.joined_at asc, m.user_id asc
      )
      from public.household_members m
      join public.profiles p on p.id = m.user_id
      where m.household_id = p_household_id
    ), '[]'::jsonb),
    'assignments', coalesce((
      select jsonb_agg(
        to_jsonb(a) || jsonb_build_object(
          'task', to_jsonb(t) || jsonb_build_object(
            'schedule',
            case
              when s.id is null then null
              else jsonb_build_object(
                'id', s.id,
                'kind', s.kind,
                'config', s.config,
                'version', s.version
              )
            end
          ),
          'assignees', coalesce((
            select jsonb_agg(aa.user_id order by aa.created_at asc, aa.user_id asc)
            from public.task_assignment_assignees aa
            where aa.assignment_id = a.id
          ), '[]'::jsonb)
        )
        order by a.created_at asc, a.id asc
      )
      from public.task_assignments a
      join public.tasks t on t.id = a.task_id
      left join public.task_schedules s on s.task_id = t.id
      where a.household_id = p_household_id
        and a.assigned_date = v_date
    ), '[]'::jsonb),
    'completions', coalesce((
      select jsonb_agg(
        to_jsonb(c) || jsonb_build_object(
          'contributors', coalesce((
            select jsonb_agg(tc.user_id order by tc.created_at asc, tc.user_id asc)
            from public.task_completion_contributors tc
            where tc.completion_id = c.id
          ), '[]'::jsonb),
          'task', jsonb_build_object(
            'id', t.id,
            'title', t.title,
            'category', t.category,
            'icon', t.icon,
            'color', t.color
          )
        )
        order by c.performed_at desc, c.created_at desc, c.id desc
      )
      from public.task_completions c
      join public.tasks t on t.id = c.task_id
      where c.household_id = p_household_id
        and c.completion_date = v_date
        and c.status = 'completed'
    ), '[]'::jsonb),
    'rotations', coalesce((
      select jsonb_agg(
        to_jsonb(r) || jsonb_build_object(
          'task', jsonb_build_object(
            'id', t.id,
            'title', t.title,
            'category', t.category,
            'icon', t.icon,
            'color', t.color,
            'state', t.state
          )
        )
        order by r.created_at asc, r.task_id asc
      )
      from public.rotation_states r
      join public.tasks t on t.id = r.task_id
      where r.household_id = p_household_id
    ), '[]'::jsonb),
    'tasks', coalesce((
      select jsonb_agg(
        to_jsonb(t) || jsonb_build_object(
          'schedule',
          case
            when s.id is null then null
            else jsonb_build_object(
              'id', s.id,
              'kind', s.kind,
              'config', s.config,
              'version', s.version
            )
          end
        )
        order by t.created_at desc, t.id desc
      )
      from public.tasks t
      left join public.task_schedules s on s.task_id = t.id
      where t.household_id = p_household_id
        and (p_include_archived or t.state = 'active')
    ), '[]'::jsonb)
  );
end;
$$;

grant execute on function public.household_day(uuid, date) to authenticated;
grant execute on function public.household_tasks_snapshot(uuid, date, boolean) to authenticated;
revoke execute on function public.household_day(uuid, date) from public, anon;
revoke execute on function public.household_tasks_snapshot(uuid, date, boolean) from public, anon;
