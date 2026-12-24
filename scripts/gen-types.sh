#!/usr/bin/env bash
# Generates src/integrations/supabase/types.ts from the migrations
# (docs/deploy.md, «Типы базы»; health audit HA-0009): a fresh database is
# built the way scripts/sql-tests.sh builds one (bootstrap, then every
# migration in the order the database got them), and the types of its «public»
# schema are written by Supabase's own generator, @supabase/postgres-meta, at
# the version pinned in scripts/gen-types/package.json.
#
#   PG_ADMIN_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres scripts/gen-types.sh          # writes the file
#   PG_ADMIN_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres scripts/gen-types.sh --check  # fails if the file is stale
#
# Needs psql, node >= 22.12, a local PostgreSQL superuser and, once,
# «npm ci» in scripts/gen-types. Never point it at production: the database
# «tourricon_types» is dropped and created again.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${PG_ADMIN_URL:?set PG_ADMIN_URL to a local PostgreSQL superuser URL}"
OUT="src/integrations/supabase/types.ts"
# The version of PostgREST the client is told about (the file's first lines);
# change it together with the project's PostgREST.
POSTGREST_VERSION="14.17"
GENERATOR="scripts/gen-types/node_modules/@supabase/postgres-meta/dist/server/server.js"
[ -f "$GENERATOR" ] || { echo "run «npm ci» in scripts/gen-types first"; exit 1; }

DB_NAME="tourricon_types"
DB_URL="${PG_ADMIN_URL%/*}/${DB_NAME}"
export PGOPTIONS="-c client_min_messages=warning"
LOG="$(mktemp)"
NEW="$(mktemp)"
trap 'rm -f "$LOG" "$NEW"' EXIT

echo "→ database ${DB_NAME}"
psql "$PG_ADMIN_URL" -X -q -v ON_ERROR_STOP=1 -c "drop database if exists ${DB_NAME} with (force)" -c "create database ${DB_NAME}"
psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -f e2e/db/bootstrap.sql > /dev/null
n=0
while IFS= read -r f; do
  psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -f "$f" > /dev/null 2> "$LOG" \
    || { echo "migration failed: $f"; cat "$LOG"; exit 1; }
  n=$((n + 1))
done < <(node e2e/support/migrations.mjs "$PWD")
echo "  ${n} migrations applied"

echo "→ types of the «public» schema"
PG_META_DB_URL="$DB_URL" \
  PG_META_GENERATE_TYPES=typescript \
  PG_META_GENERATE_TYPES_INCLUDED_SCHEMAS=public \
  PG_META_GENERATE_TYPES_DETECT_ONE_TO_ONE_RELATIONSHIPS=true \
  PG_META_POSTGREST_VERSION="$POSTGREST_VERSION" \
  node "$GENERATOR" > "$NEW" 2> "$LOG" || { echo "the generator failed"; cat "$LOG"; exit 1; }
grep -q "^export type Database = {" "$NEW" || { echo "the generator wrote no types"; cat "$LOG"; exit 1; }
psql "$PG_ADMIN_URL" -X -q -c "drop database if exists ${DB_NAME} with (force)" > /dev/null

if [ "${1:-}" = "--check" ]; then
  if diff -q "$OUT" "$NEW" > /dev/null; then
    echo "  ${OUT} matches the migrations"
    exit 0
  fi
  echo "  ${OUT} does not match the migrations:"
  diff "$OUT" "$NEW" | head -40 || true
  echo
  echo "Generate it again and commit it: scripts/gen-types.sh (docs/deploy.md, «Типы базы»)."
  exit 1
fi
cp "$NEW" "$OUT"
echo "  wrote ${OUT} ($(wc -l < "$OUT") lines)"
