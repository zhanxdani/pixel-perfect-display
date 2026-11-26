#!/usr/bin/env bash
# Runs every SQL test in supabase/tests on a fresh database built from the
# migrations, the way e2e/run.sh builds one (bootstrap, then every migration
# in the order the database got them) — without the seed: the tests bring
# their own rows, and the rows the e2e specs leave behind fail some of them.
#
#   PG_ADMIN_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres scripts/sql-tests.sh [test files]
#
# Needs psql, node >= 20 and a local PostgreSQL superuser. Never point it at
# production: the database «tourricon_sqltest» is dropped and created again.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${PG_ADMIN_URL:?set PG_ADMIN_URL to a local PostgreSQL superuser URL}"
DB_NAME="tourricon_sqltest"
DB_URL="${PG_ADMIN_URL%/*}/${DB_NAME}"
export PGOPTIONS="-c client_min_messages=warning"
LOG="$(mktemp)"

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

if [ "$#" -gt 0 ]; then TESTS=("$@"); else TESTS=(supabase/tests/*_test.sql); fi
# A test that applies an older migration again would check what a later one
# replaced (health audit HA-0007).
echo "→ no test applies a replaced migration again"
node scripts/sql-tests-guard.mjs "${TESTS[@]}" || exit 1
echo "→ ${#TESTS[@]} tests"
failed=0
for t in "${TESTS[@]}"; do
  if psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -f "$t" > /dev/null 2> "$LOG"; then
    echo "  ok    $t"
  else
    echo "  FAIL  $t"
    grep -v "NOTICE:  PASS" "$LOG" | tail -5 | sed 's/^/        /'
    failed=$((failed + 1))
  fi
done
if [ "$failed" -gt 0 ]; then
  echo "${failed} of ${#TESTS[@]} failed"
  exit 1
fi
echo "all ${#TESTS[@]} passed"
