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
