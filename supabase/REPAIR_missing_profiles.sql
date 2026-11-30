-- ============================================================================
-- FlatMate — REPAIR: accounts created before the database existed
-- ============================================================================
--
-- Symptom: "Create flat" (or join) fails with "Something went wrong."
--          Cause: your auth account was registered BEFORE migrations ran, so
--          the on_auth_user_created trigger never created your row in
--          public.profiles, and every table references profiles(id).
--
-- How: Supabase Dashboard -> SQL Editor -> paste this file -> Run.
--      Safe to run more than once (it only inserts rows that are missing).
--
-- After running you must see:  missing_profiles | 0
-- ============================================================================

insert into public.profiles (id, email, full_name)
select
  u.id,
  u.email,
  coalesce(
    nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''),
    split_part(coalesce(u.email, ''), '@', 1)
  )
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict (id) do nothing;

-- Verification — must return one row with 0:
select count(*)::int as missing_profiles
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null;
