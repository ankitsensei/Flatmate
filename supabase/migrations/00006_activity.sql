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

