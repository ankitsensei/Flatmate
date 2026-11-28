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
