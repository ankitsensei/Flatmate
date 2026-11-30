#!/usr/bin/env bash
# ============================================================================
# FlatMate — local database test harness
#
# Creates a throwaway PostgreSQL database, emulates the Supabase auth schema
# (auth.users + auth.uid()) and the Supabase roles (anon / authenticated),
# applies every migration, then runs the SQL test suite.
#
# Usage:   ./scripts/db-local.sh            # migrate + test
#          ./scripts/db-local.sh migrate    # only migrate (useful for psql)
#          ./scripts/db-local.sh reset      # drop + recreate the database
#
# Requirements: a local PostgreSQL 14+ server running (Homebrew's works).
# ============================================================================
set -euo pipefail

DB_NAME="${FLATMATE_DB:-flatmate_test}"
MIGRATIONS_DIR="$(cd "$(dirname "$0")/.." && pwd)/supabase/migrations"
TESTS_DIR="$(cd "$(dirname "$0")/.." && pwd)/supabase/tests"

PSQL=(psql -v ON_ERROR_STOP=1 -qXAt)
if [ -n "${PGUSER:-}" ]; then PSQL+=(-U "$PGUSER"); fi
if [ -n "${PGHOST:-}" ]; then PSQL+=(-h "$PGHOST"); fi

run() { "${PSQL[@]}" -d "$1" -c "$2" >/dev/null; }

create_db() {
  echo "▸ Creating database $DB_NAME (if needed)"
  "${PSQL[@]}" -d postgres -tc "select 1 from pg_database where datname='$DB_NAME'" | grep -q 1 ||
    "${PSQL[@]}" -d postgres -c "create database \"$DB_NAME\"" >/dev/null
}

bootstrap() {
  echo "▸ Emulating Supabase auth schema + roles"
  "${PSQL[@]}" -d "$DB_NAME" >/dev/null <<'SQL'
-- ── roles (Supabase ships these) ────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end
$$;

-- ── auth schema ─────────────────────────────────────────────────────────────
create schema if not exists auth;

create table if not exists auth.users (
  id                 uuid primary key,
  email              text,
  encrypted_password text,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at         timestamptz not null default now()
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

create or replace function auth.role()
returns text
language sql
stable
as $$
  select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon')
$$;

-- ── extensions schema ─────────────────────────────────────────────────────
-- Supabase installs extensions into an `extensions` schema that is NOT on the
-- search_path of our `security definer` functions. Mirroring that here is what
-- caught "Create invite code" failing with 42883 (gen_random_bytes not found):
-- a plain local install put pgcrypto in `public`, so the bug stayed invisible.
create schema if not exists extensions;
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    create extension pgcrypto with schema extensions;
  end if;
end
$$;
grant usage on schema extensions to anon, authenticated, service_role;

-- ── default Supabase grants ────────────────────────────────────────────────
grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth   to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public
  grant execute on functions to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant execute on all functions in schema public to anon, authenticated, service_role;
SQL
}

migrate() {
  echo "▸ Applying migrations"
  for f in "$MIGRATIONS_DIR"/*.sql; do
    echo "    · $(basename "$f")"
    "${PSQL[@]}" -d "$DB_NAME" -f "$f" >/dev/null
  done
}

tests() {
  echo "▸ Running SQL test suite"
  local failed=0
  for f in "$TESTS_DIR"/*.sql; do
    [ -e "$f" ] || continue
    echo "    · $(basename "$f")"
    if ! "${PSQL[@]}" -d "$DB_NAME" -f "$f" >/dev/null; then
      failed=1
      echo "      ✗ FAILED: $(basename "$f")"
    fi
  done
  for f in "$TESTS_DIR"/*.sh; do
    [ -e "$f" ] || continue
    echo "    · $(basename "$f")"
    if ! bash "$f"; then
      failed=1
      echo "      ✗ FAILED: $(basename "$f")"
    fi
  done
  if [ "$failed" -ne 0 ]; then
    echo "✘ SQL tests failed"
    exit 1
  fi
  echo "✓ SQL tests passed"
}

case "${1:-all}" in
  reset)
    "${PSQL[@]}" -d postgres -c "drop database if exists \"$DB_NAME\" with (force)" >/dev/null
    create_db
    bootstrap
    ;;
  migrate)
    create_db
    bootstrap
    migrate
    ;;
  test)
    tests
    ;;
  all)
    "${PSQL[@]}" -d postgres -c "drop database if exists \"$DB_NAME\" with (force)" >/dev/null
    create_db
    bootstrap
    migrate
    tests
    ;;
  *)
    echo "usage: $0 [reset|migrate|test|all]" >&2
    exit 2
    ;;
esac
