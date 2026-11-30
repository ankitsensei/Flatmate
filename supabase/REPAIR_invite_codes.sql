-- ============================================================================
-- FlatMate — REPAIR: "Create invite code" fails with
--          42883  function gen_random_bytes(integer) does not exist
-- ============================================================================
--
-- Symptom: tapping "Create invite code" shows an error instead of a code.
--          Cause: gen_invite_code() is SECURITY DEFINER with
--          `set search_path = public, pg_temp`, so it can only see pg_catalog
--          and public. Supabase installs pgcrypto into the `extensions`
--          schema, where that search_path cannot reach it — so the old
--          gen_random_bytes() call raised 42883 on the hosted database while
--          still working on a plain local install.
--
-- Fix: regenerate the function using core PostgreSQL only
--      (md5 / random / clock_timestamp / gen_random_uuid — all in pg_catalog).
--
-- How: Supabase Dashboard -> SQL Editor -> paste this file -> Run.
--      Safe to run more than once (it is a CREATE OR REPLACE).
--
-- After running you must see one row:  sample_code | <10 characters>
-- ============================================================================

-- Make sure pgcrypto is present (harmless if it already is) — the app no
-- longer needs it, but SETUP_ALL.sql installs it for other uses.
create extension if not exists pgcrypto with schema extensions;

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

-- Verification — must return exactly one row with a 10-character code.
-- If this errors with 42883, the file did not run in full.
select public.gen_invite_code(10) as sample_code;
