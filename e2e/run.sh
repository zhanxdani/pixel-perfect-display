#!/usr/bin/env bash
# Runs the e2e tests against a local copy of the database:
#   1. recreates the database, applies e2e/db/bootstrap.sql, every migration
#      in supabase/migrations and drizzle/migrations (the older copies) in the
#      order they were applied (support/migrations.mjs), and e2e/db/seed.sql;
#   2. starts PostgREST, the local Supabase stand-in and the app (vite dev);
#   3. runs Playwright; stops everything on exit.
#
# Needs: psql, postgrest (https://postgrest.org), node >= 22.18, and a local
# PostgreSQL superuser URL:
#   E2E_PG_ADMIN_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres e2e/run.sh [playwright args]
# In Chromium unless the args name a project: --project=webkit for WebKit.
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(cd .. && pwd)"

: "${E2E_PG_ADMIN_URL:?set E2E_PG_ADMIN_URL to a local PostgreSQL superuser URL}"
DB_NAME="${E2E_DB_NAME:-tourricon_e2e}"
export E2E_DATABASE_URL="${E2E_PG_ADMIN_URL%/*}/${DB_NAME}"
export E2E_JWT_SECRET="${E2E_JWT_SECRET:-tourricon-e2e-local-jwt-secret-0123456789}"
# The stand-ins' ports are below every ephemeral range (Linux 32768–60999,
# macOS and Windows 49152–65535): a port inside it can be the local end of an
# outgoing connection — the stand-ins' own to PostgreSQL, or one of the psql
# runs above, which keeps it for 60 s in TIME_WAIT after closing — and then
# listen fails with EADDRINUSE (README.md, «Порты»).
export E2E_SUPABASE_PORT="${E2E_SUPABASE_PORT:-24321}"
export E2E_POSTGREST_PORT="${E2E_POSTGREST_PORT:-24322}"
export E2E_POSTGREST_URL="http://127.0.0.1:${E2E_POSTGREST_PORT}"
export E2E_APP_PORT="${E2E_APP_PORT:-5188}"
export E2E_APP_URL="http://127.0.0.1:${E2E_APP_PORT}"
export E2E_SUPABASE_URL="http://127.0.0.1:${E2E_SUPABASE_PORT}"
# The TransitPay and Resend stand-in for eSIM (support/transitpay-mock.mjs).
export E2E_TRANSITPAY_PORT="${E2E_TRANSITPAY_PORT:-24335}"
export E2E_TRANSITPAY_URL="http://127.0.0.1:${E2E_TRANSITPAY_PORT}"
# A new random key each run: the stand-in accepts only it.
export E2E_TRANSITPAY_KEY="${E2E_TRANSITPAY_KEY:-$(node -e 'process.stdout.write(require("node:crypto").randomBytes(16).toString("hex"))')}"
# The push service stand-in for browser notifications (support/push-service-mock.mjs,
# docs/push.md): HTTPS like the real ones, with a certificate for 127.0.0.1 made
# for this run; the stand-in of Supabase (push-notify) and Playwright trust it.
export E2E_PUSH_PORT="${E2E_PUSH_PORT:-24336}"
export E2E_PUSH_URL="https://127.0.0.1:${E2E_PUSH_PORT}"
# A VAPID pair for this run (docs/push.md, «Ключи»): the public key goes to the
# app (VITE_VAPID_PUBLIC_KEY), both to push-notify (support/local-supabase.mjs).
eval "$(node --input-type=module -e '
import { generateKeyPairSync } from "node:crypto";
const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const j = publicKey.export({ format: "jwk" });
const pub = Buffer.concat([Buffer.from([4]), Buffer.from(j.x, "base64url"), Buffer.from(j.y, "base64url")]);
console.log(`export E2E_VAPID_PUBLIC_KEY=${pub.toString("base64url")} E2E_VAPID_PRIVATE_KEY=${privateKey.export({ format: "jwk" }).d}`);
')"
# A port set by hand inside this machine's ephemeral range only works by luck.
if [ -r /proc/sys/net/ipv4/ip_local_port_range ]; then
  read -r EPH_LO EPH_HI < /proc/sys/net/ipv4/ip_local_port_range
else
  EPH_LO="$(sysctl -n net.inet.ip.portrange.first 2>/dev/null || echo 49152)"
  EPH_HI="$(sysctl -n net.inet.ip.portrange.last 2>/dev/null || echo 65535)"
fi
for p in "$E2E_APP_PORT" "$E2E_SUPABASE_PORT" "$E2E_POSTGREST_PORT" "$E2E_TRANSITPAY_PORT" "$E2E_PUSH_PORT"; do
  if [ "$p" -ge "$EPH_LO" ] && [ "$p" -le "$EPH_HI" ]; then
    echo "  warning: port $p is in the ephemeral range $EPH_LO–$EPH_HI: an outgoing connection can take it (README.md, «Порты»)"
  fi
done
# Without PostgREST on this machine the Node stand-in (support/postgrest-lite.mjs)
# serves the part of its API the app uses; see README.md, «Если нет PostgREST».
POSTGREST_BIN="${E2E_POSTGREST_BIN:-postgrest}"
if ! command -v "$POSTGREST_BIN" > /dev/null 2>&1; then
  echo "  postgrest not found: using support/postgrest-lite.mjs"
  POSTGREST_BIN="node support/postgrest-lite.mjs"
fi
LOGS="${E2E_LOGS:-$(mktemp -d)}"
export E2E_LOGS="$LOGS"
export PGOPTIONS="-c client_min_messages=warning"

PUSH_TLS="$(mktemp -d)"
export E2E_PUSH_CERT="$PUSH_TLS/cert.pem" E2E_PUSH_KEY="$PUSH_TLS/key.pem"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 2 \
  -subj "/CN=127.0.0.1" -addext "subjectAltName=IP:127.0.0.1" \
  -keyout "$E2E_PUSH_KEY" -out "$E2E_PUSH_CERT" > /dev/null 2>&1
# Added to the certificates this machine already adds (a proxy's, for one).
cat ${NODE_EXTRA_CA_CERTS:+"$NODE_EXTRA_CA_CERTS"} "$E2E_PUSH_CERT" > "$PUSH_TLS/ca.pem"
export NODE_EXTRA_CA_CERTS="$PUSH_TLS/ca.pem"

pids=()
# The app runs under npx: killing the subshell leaves vite behind, so it is
# stopped by its command line too (an earlier run's vite would otherwise keep
# the port and serve this run with that run's settings).
APP_CMD="vite dev --host 127.0.0.1 --port ${E2E_APP_PORT:-5188}"
cleanup() {
  for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done
  pkill -f "$APP_CMD" 2>/dev/null || true
  rm -rf "$PUSH_TLS"
}
trap cleanup EXIT

echo "→ database ${DB_NAME}"
psql "$E2E_PG_ADMIN_URL" -X -q -v ON_ERROR_STOP=1 -c "drop database if exists ${DB_NAME} with (force)" -c "create database ${DB_NAME}"
psql "$E2E_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -f db/bootstrap.sql > /dev/null
# No mapfile: macOS ships bash 3.2.
MIGRATIONS=()
while IFS= read -r f; do MIGRATIONS+=("$f"); done < <(node support/migrations.mjs "$ROOT")
for f in "${MIGRATIONS[@]}"; do
  psql "$E2E_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -f "$f" > /dev/null 2> "$LOGS/migration.err" \
    || { echo "migration failed: $f"; cat "$LOGS/migration.err"; exit 1; }
done
psql "$E2E_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -f db/seed.sql > /dev/null
# More data on top of the seed: the stand of the video tutorials
# (scripts/tutorials/stand.sh). The tests run on the seed alone.
echo "  ${#MIGRATIONS[@]} migrations applied"
if [ -n "${E2E_EXTRA_SQL:-}" ]; then
  psql "$E2E_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -f "$E2E_EXTRA_SQL" > /dev/null
  echo "  $(basename "$E2E_EXTRA_SQL") applied"
fi
# Like Supabase: API requests — the authenticator role — run
# with pg-safeupdate, which refuses DELETE / UPDATE without WHERE. Only where
# the library is installed (https://github.com/eradman/pg-safeupdate).
if psql "$E2E_DATABASE_URL" -X -q -c "load 'safeupdate'" > /dev/null 2>&1; then
  psql "$E2E_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 \
    -c "alter role authenticator in database ${DB_NAME} set session_preload_libraries = 'safeupdate'"
  echo "  pg-safeupdate is on for API requests"
else
  echo "  pg-safeupdate is not installed: a DELETE / UPDATE without WHERE is not refused here"
  echo "  (supabase/tests/cc_update_where_test.sql reads every function for one)"
fi

echo "→ PostgREST, local Supabase, app (logs in $LOGS)"
PGRST_DB_URI="postgresql://authenticator:authenticator@${E2E_DATABASE_URL#*@}" \
PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$E2E_JWT_SECRET" \
PGRST_SERVER_PORT="$E2E_POSTGREST_PORT" PGRST_SERVER_HOST=127.0.0.1 PGRST_DB_POOL=5 \
  $POSTGREST_BIN > "$LOGS/postgrest.log" 2>&1 & pids+=($!)
POSTGREST_PID=$!
node support/transitpay-mock.mjs > "$LOGS/transitpay.log" 2>&1 & pids+=($!)
TRANSITPAY_PID=$!
node support/push-service-mock.mjs > "$LOGS/push.log" 2>&1 & pids+=($!)
PUSH_PID=$!
node support/local-supabase.mjs > "$LOGS/supabase.log" 2>&1 & pids+=($!)
SUPABASE_PID=$!
# Signing in with WhatsApp (docs/whatsapp.md): on by default here, so its flow is
# tested; E2E_WHATSAPP_LOGIN=off runs the site as it is now in production — the
# «in development» stub (e2e/whatsapp.spec.ts runs the tests of the mode it gets).
export E2E_WHATSAPP_LOGIN="${E2E_WHATSAPP_LOGIN:-on}"
# «Всё для туристов» (docs/shop.md): on here, so the header link, the sitemap and
# the pages' robots are tested; E2E_SHOP=off runs the site with the section
# not yet switched on.
export E2E_SHOP="${E2E_SHOP:-on}"
# Signing in with Google (src/lib/oauth.ts): by default the way of the production site —
# straight to «Google» (the stand-in's /e2e/google/auth) and back to /auth/google;
# E2E_GOOGLE_DIRECT=off runs the way of the previews, through Supabase Auth's callback
# (e2e/google.spec.ts checks the way it gets).
export E2E_GOOGLE_DIRECT="${E2E_GOOGLE_DIRECT:-on}"
if [ "$E2E_GOOGLE_DIRECT" = "off" ]; then GOOGLE_CLIENT=""; else GOOGLE_CLIENT="e2e-google-client"; fi
pkill -f "$APP_CMD" 2>/dev/null || true
(cd "$ROOT" && \
  VITE_SUPABASE_URL="$E2E_SUPABASE_URL" SUPABASE_URL="$E2E_SUPABASE_URL" \
  VITE_SUPABASE_PUBLISHABLE_KEY=e2e-publishable-key SUPABASE_PUBLISHABLE_KEY=e2e-publishable-key \
  VITE_WHATSAPP_LOGIN="$E2E_WHATSAPP_LOGIN" VITE_SHOP="$E2E_SHOP" \
  VITE_VAPID_PUBLIC_KEY="$E2E_VAPID_PUBLIC_KEY" \
  VITE_GOOGLE_CLIENT_ID="$GOOGLE_CLIENT" VITE_GOOGLE_AUTH_URL="$E2E_SUPABASE_URL/e2e/google/auth" \
  VITE_GOOGLE_DIRECT_ORIGINS="$E2E_APP_URL" \
  WEATHER_API_URL="$E2E_TRANSITPAY_URL/met/locationforecast" \
  RATES_API_URL="$E2E_TRANSITPAY_URL/nbkr/daily.xml" \
  npx vite dev --host 127.0.0.1 --port "$E2E_APP_PORT" --strictPort > "$LOGS/app.log" 2>&1) & pids+=($!)
APP_PID=$!

# wait_for URL PID LOG [curl options]: up to 90 s for URL to answer; stops at
# once, with the end of its log, when the process that should serve it has exited.
wait_for() {
  local url="$1" pid="$2" log="$3"
  shift 3
  for _ in $(seq 1 90); do
    curl -s -o /dev/null "$@" "$url" && return 0
    if ! kill -0 "$pid" 2>/dev/null; then
      echo "exited before answering: $url ($(basename "$log"))"
      tail -n 30 "$log"
      exit 1
    fi
    sleep 1
  done
  echo "timeout: $url ($(basename "$log"))"
  tail -n 30 "$log"
  exit 1
}
wait_for "$E2E_POSTGREST_URL/" "$POSTGREST_PID" "$LOGS/postgrest.log"
wait_for "$E2E_TRANSITPAY_URL/__mock/state" "$TRANSITPAY_PID" "$LOGS/transitpay.log"
wait_for "$E2E_PUSH_URL/__mock/received" "$PUSH_PID" "$LOGS/push.log" --cacert "$E2E_PUSH_CERT"
wait_for "$E2E_SUPABASE_URL/e2e/anon-key" "$SUPABASE_PID" "$LOGS/supabase.log"
wait_for "$E2E_APP_URL/" "$APP_PID" "$LOGS/app.log"
curl -s -o /dev/null "$E2E_APP_URL/tours" || true  # warm up the dev server

# Chromium unless the command line names a project: «webkit» runs only when
# asked for (`./run.sh --project=webkit …`, README.md, «WebKit»).
PROJECT=(--project=chromium)
for a in "$@"; do
  case "$a" in --project | --project=*) PROJECT=() ;; esac
done

# The stand without the tests (scripts/tutorials/stand.sh: the video tutorials
# are recorded on it): everything stays up until this script is stopped.
if [ "${E2E_STAND_ONLY:-}" = "1" ]; then
  echo "→ the stand is up: $E2E_APP_URL (database $E2E_DATABASE_URL); Ctrl+C stops it"
  wait
  exit 0
fi

echo "→ playwright"
# "${PROJECT[@]}" with an empty array fails under set -u in bash 3.2 (macOS).
npx playwright test ${PROJECT[@]+"${PROJECT[@]}"} "$@"
