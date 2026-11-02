#!/usr/bin/env bash
# The local stack for recordings (tutorials/README.md, «Стенд»): the same
# database, PostgREST, Supabase stand-in and vite dev that e2e/run.sh starts,
# plus scripts/seed-video.sql, kept up until Ctrl-C instead of running the
# test suite. Needs what e2e/run.sh needs: psql, postgrest, node >= 20 and
# E2E_PG_ADMIN_URL. Keep the service block in step with e2e/run.sh.
#
#   E2E_PG_ADMIN_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres tutorials/scripts/stack.sh
#   # in another terminal:
#   cd tutorials && npm run record -- T2-TourCard
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
cd "$ROOT/e2e"

: "${E2E_PG_ADMIN_URL:?set E2E_PG_ADMIN_URL to a local PostgreSQL superuser URL}"
DB_NAME="${E2E_DB_NAME:-tourricon_video}"
export E2E_DATABASE_URL="${E2E_PG_ADMIN_URL%/*}/${DB_NAME}"
export E2E_JWT_SECRET="${E2E_JWT_SECRET:-tourricon-e2e-local-jwt-secret-0123456789}"
export E2E_SUPABASE_PORT="${E2E_SUPABASE_PORT:-54321}"
export E2E_POSTGREST_PORT="${E2E_POSTGREST_PORT:-54322}"
export E2E_POSTGREST_URL="http://127.0.0.1:${E2E_POSTGREST_PORT}"
export E2E_APP_PORT="${E2E_APP_PORT:-5190}"
export E2E_APP_URL="http://127.0.0.1:${E2E_APP_PORT}"
export E2E_SUPABASE_URL="http://127.0.0.1:${E2E_SUPABASE_PORT}"
export E2E_TRANSITPAY_PORT="${E2E_TRANSITPAY_PORT:-54335}"
export E2E_TRANSITPAY_URL="http://127.0.0.1:${E2E_TRANSITPAY_PORT}"
export E2E_TRANSITPAY_KEY="${E2E_TRANSITPAY_KEY:-$(node -e 'process.stdout.write(require("node:crypto").randomBytes(16).toString("hex"))')}"
POSTGREST_BIN="${E2E_POSTGREST_BIN:-postgrest}"
LOGS="${E2E_LOGS:-$(mktemp -d)}"
export E2E_LOGS="$LOGS"
export PGOPTIONS="-c client_min_messages=warning"

pids=()
cleanup() { for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done; }
trap cleanup EXIT INT TERM

echo "→ database ${DB_NAME}"
psql "$E2E_PG_ADMIN_URL" -X -q -v ON_ERROR_STOP=1 -c "drop database if exists ${DB_NAME} with (force)" -c "create database ${DB_NAME}"
psql "$E2E_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -f db/bootstrap.sql > /dev/null
mapfile -t MIGRATIONS < <(node support/migrations.mjs "$ROOT")
for f in "${MIGRATIONS[@]}"; do
  psql "$E2E_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -f "$f" > /dev/null 2> "$LOGS/migration.err" \
    || { echo "migration failed: $f"; cat "$LOGS/migration.err"; exit 1; }
done
psql "$E2E_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -f db/seed.sql > /dev/null
psql "$E2E_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -f "$HERE/seed-video.sql" > /dev/null
echo "  ${#MIGRATIONS[@]} migrations, the e2e seed and the video seed applied"
if psql "$E2E_DATABASE_URL" -X -q -c "load 'safeupdate'" > /dev/null 2>&1; then
  psql "$E2E_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 \
    -c "alter role authenticator in database ${DB_NAME} set session_preload_libraries = 'safeupdate'"
fi

echo "→ PostgREST, local Supabase, app (logs in $LOGS)"
PGRST_DB_URI="postgresql://authenticator:authenticator@${E2E_DATABASE_URL#*@}" \
PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$E2E_JWT_SECRET" \
PGRST_SERVER_PORT="$E2E_POSTGREST_PORT" PGRST_SERVER_HOST=127.0.0.1 PGRST_DB_POOL=5 \
  "$POSTGREST_BIN" > "$LOGS/postgrest.log" 2>&1 & pids+=($!)
node support/transitpay-mock.mjs > "$LOGS/transitpay.log" 2>&1 & pids+=($!)
node support/local-supabase.mjs > "$LOGS/supabase.log" 2>&1 & pids+=($!)
(cd "$ROOT" && \
  VITE_SUPABASE_URL="$E2E_SUPABASE_URL" SUPABASE_URL="$E2E_SUPABASE_URL" \
  VITE_SUPABASE_PUBLISHABLE_KEY=e2e-publishable-key SUPABASE_PUBLISHABLE_KEY=e2e-publishable-key \
  npx vite dev --host 127.0.0.1 --port "$E2E_APP_PORT" --strictPort > "$LOGS/app.log" 2>&1) & pids+=($!)

wait_for() { for _ in $(seq 1 90); do curl -s -o /dev/null "$1" && return 0; sleep 1; done; echo "timeout: $1"; exit 1; }
wait_for "$E2E_POSTGREST_URL/"
wait_for "$E2E_TRANSITPAY_URL/__mock/state"
wait_for "$E2E_SUPABASE_URL/e2e/anon-key"
wait_for "$E2E_APP_URL/"
curl -s -o /dev/null "$E2E_APP_URL/tours" || true

echo "✓ stack is up: app ${E2E_APP_URL}, API ${E2E_SUPABASE_URL} — Ctrl-C to stop"
echo "  record with: cd tutorials && E2E_APP_URL=${E2E_APP_URL} npm run record -- T2-TourCard"
wait
