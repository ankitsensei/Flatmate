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
