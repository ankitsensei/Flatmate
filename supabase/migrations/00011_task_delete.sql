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
