-- FlatMate — repair shared-completion visibility (safe to re-run).
-- Run this once in the Supabase SQL Editor on an existing project.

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
