-- ============================================================================
-- FlatMate — DIAGNOSE "Create flat" failures
-- ============================================================================
-- How: Supabase Dashboard -> SQL Editor -> paste this whole file -> Run.
--
-- Nothing here changes any data: everything is rolled back at the end.
-- You will get:
--   * a table showing, for every account, whether its profile row exists
--     and how many flats it has created, and
--   * a NOTICE line "REPLAY as <email>: ..." that is the exact server-side
--     result of the app's Create flat call.
--
-- Send both (the table rows and the REPLAY line) back for analysis.
-- ============================================================================

begin;

-- 1) State of every account in this project
select
  u.email,
  (p.id is not null) as has_profile,
  (select count(*) from public.households h where h.created_by = u.id) as flats_created
from auth.users u
left join public.profiles p on p.id = u.id
order by u.created_at;

-- 2) Replay the app's exact call as your newest account
do $$
declare
  v_uid    uuid;
  v_email  text;
begin
  select id, email into v_uid, v_email from auth.users order by created_at desc limit 1;

  perform set_config('request.jwt.claims',
    json_build_object('sub', v_uid, 'role', 'authenticated')::text, false);
  perform set_config('request.jwt.claim.sub', v_uid::text, false);
  perform set_config('request.jwt.claim.role', 'authenticated', false);

  begin
    perform public.create_household('We4', 'Asia/Kolkata');
    raise notice 'REPLAY as %: SUCCESS - the database accepts Create flat (changes rolled back)', v_email;
  exception when others then
    raise notice 'REPLAY as %: FAILED -> %', v_email, sqlerrm;
  end;
end $$;

rollback;
