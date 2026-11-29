#!/usr/bin/env bash
# ============================================================================
# FlatMate — concurrency test
#
# Proves that two (or four) simultaneous completion requests can never advance
# a rotation twice incorrectly, and can never create two rows for one
# assignment.
#
# How it works: connection A starts a completion inside an open transaction and
# then sleeps for 1.5s *while holding the lock*. Connections B..D are fired
# during that window. If the engine did not serialise them, they would read
# stale rotation state and the final index would be wrong.
# ============================================================================
set -euo pipefail

DB_NAME="${FLATMATE_DB:-flatmate_test}"
HOUSEHOLD='77770000-0000-0000-0000-000000000003'
ANKIT='11111111-1111-1111-1111-111111111111'
ADARSH='22222222-2222-2222-2222-222222222222'
ANMOL='33333333-3333-3333-3333-333333333333'
ASHISH='44444444-4444-4444-4444-444444444444'

PSQL=(psql -v ON_ERROR_STOP=1 -qXAt -d "$DB_NAME")
if [ -n "${PGUSER:-}" ]; then PSQL+=(-U "$PGUSER"); fi
if [ -n "${PGHOST:-}" ]; then PSQL+=(-h "$PGHOST"); fi

as_user() {  # as_user <uuid> <sql>
  "${PSQL[@]}" -c "set role authenticated; set request.jwt.claim.sub = '$1'; $2"
}

fail() { echo "      ✗ FAILED: $1" >&2; exit 1; }
ok()   { echo "      ok - $1"; }

echo "    · 90_concurrency.sql (fixture)"
"${PSQL[@]}" -f "$(dirname "$0")/90_concurrency.sql" >/dev/null

# ── 1. two simultaneous completions of the SAME assignment ────────────────────
DAILY_ID="$(as_user "$ANKIT" "select id from public.tasks where household_id = '$HOUSEHOLD' and title = 'Race daily';")"
DAILY_ASSIGNMENT="$(as_user "$ANKIT" "select id from public.task_assignments where task_id = '$DAILY_ID' order by assigned_date limit 1;")"

# A: completes, then keeps the transaction open for 1.5 seconds
"${PSQL[@]}" -c "set role authenticated;
                 set request.jwt.claim.sub = '$ANKIT';
                 select public.complete_task('$DAILY_ID', '$DAILY_ASSIGNMENT', null, '$ANKIT', null, null, 'race-a');
                 select pg_sleep(1.5);" >/dev/null &
PID_A=$!

sleep 0.4
# B: tries the very same assignment while A still holds the lock
"${PSQL[@]}" -c "set role authenticated;
                 set request.jwt.claim.sub = '$ADARSH';
                 select public.complete_task('$DAILY_ID', '$DAILY_ASSIGNMENT', null, '$ADARSH', null, null, 'race-b');" >/dev/null &
PID_B=$!

wait "$PID_A" "$PID_B"

DUPES="$(as_user "$ANKIT" "select count(*) from public.task_completions where assignment_id = '$DAILY_ASSIGNMENT' and status = 'completed';")"
[ "$DUPES" = "1" ] || fail "two simultaneous completions of one assignment produced $DUPES rows (expected 1)"
ok "two simultaneous completions of one assignment still produce exactly one record"

# ── 2. four simultaneous rotation completions ──────────────────────────────────
ROT_ID="$(as_user "$ANKIT" "select id from public.tasks where household_id = '$HOUSEHOLD' and title = 'Race trash';")"
START_INDEX="$(as_user "$ANKIT" "select current_index from public.rotation_states where task_id = '$ROT_ID';")"
START_VERSION="$(as_user "$ANKIT" "select version from public.rotation_states where task_id = '$ROT_ID';")"

PIDS=()
"${PSQL[@]}" -c "set role authenticated;
                 set request.jwt.claim.sub = '$ANKIT';
                 select public.complete_task('$ROT_ID', null, null, '$ANKIT', null, null, 'race-r1');
                 select pg_sleep(1.8);" >/dev/null &
PIDS+=("$!")

sleep 0.4
for pair in "$ADARSH race-r2" "$ANMOL race-r3" "$ASHISH race-r4"; do
  uid="${pair%% *}"
  key="${pair##* }"
  "${PSQL[@]}" -c "set role authenticated;
                   set request.jwt.claim.sub = '$uid';
                   select public.complete_task('$ROT_ID', null, null, '$uid', null, null, '$key');" >/dev/null &
  PIDS+=("$!")
  sleep 0.3
done

RC=0
for p in "${PIDS[@]}"; do
  wait "$p" || RC=1
done
[ "$RC" = "0" ] || fail "one of the concurrent completion requests errored"

END_INDEX="$(as_user "$ANKIT" "select current_index from public.rotation_states where task_id = '$ROT_ID';")"
END_VERSION="$(as_user "$ANKIT" "select version from public.rotation_states where task_id = '$ROT_ID';")"
ROUNDS="$(as_user "$ANKIT" "select count(*) from public.task_completions where task_id = '$ROT_ID' and status = 'completed';")"
EXPECTED_INDEX="$(( (START_INDEX + 4) % 4 ))"
EXPECTED_VERSION="$((START_VERSION + 4))"

[ "$ROUNDS" = "4" ] || fail "expected 4 rotation completions, got $ROUNDS"
[ "$END_VERSION" = "$EXPECTED_VERSION" ] || fail "expected rotation version $EXPECTED_VERSION, got $END_VERSION"
[ "$END_INDEX" = "$EXPECTED_INDEX" ] || fail \
  "the rotation advanced incorrectly under concurrency: index is $END_INDEX, expected $EXPECTED_INDEX"

ok "4 simultaneous rotation completions advanced the turn exactly 4 times"
ok "rotation version incremented exactly once per completion ($END_VERSION)"
echo "      ok - concurrency suite finished"
