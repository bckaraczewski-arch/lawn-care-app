#!/usr/bin/env bash
# Spins up a throwaway Postgres, applies migrations, and runs the isolation test.
# Needs Postgres 15+ binaries on PATH (initdb, pg_ctl, psql).
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
TMP=$(mktemp -d)
PORT=${PGTEST_PORT:-5499}
initdb -D "$TMP/data" -A trust -U postgres >/dev/null
pg_ctl -D "$TMP/data" -o "-k $TMP -p $PORT" -l "$TMP/log" start >/dev/null
trap 'pg_ctl -D "$TMP/data" stop -m fast >/dev/null; rm -rf "$TMP"' EXIT
PSQL=(psql -h "$TMP" -p "$PORT" -U postgres -q)
"${PSQL[@]}" -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/00_supabase_stub.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do "${PSQL[@]}" -v ON_ERROR_STOP=1 -f "$f"; done
for t in "$ROOT"/supabase/tests/[a-z]*.sql; do echo "== $(basename "$t")"; "${PSQL[@]}" -f "$t"; done
