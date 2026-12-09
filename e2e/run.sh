#!/usr/bin/env bash
# Runs the e2e tests against a local copy of the database:
#   1. builds the database once: e2e/db/bootstrap.sql, every migration in
#      supabase/migrations and drizzle/migrations (the older copies) in the
#      order they were applied (support/migrations.mjs), and e2e/db/seed.sql;
#   2. builds the site once and serves it in Cloudflare's local runtime
#      (E2E_APP=dev: under vite dev);
#   3. runs every spec file alone: a new copy of that database, PostgREST and
#      the stand-ins started anew, then Playwright with that one file — a spec
#      sees the seed and nothing another spec left (README.md, «Своя база у
#      каждого файла»); stops everything on exit.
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

# The site the specs open (README.md, «Собранный сайт»):
#   build — built once (vite build with E2E_BUILD=1, vite.config.ts) and served
#           by `wrangler dev`, Cloudflare's runtime on this machine, as the
#           Worker of production is: a page is some 200 requests;
#   dev   — vite dev: every module is a request of its own (some 2250 a page,
#           2.4 times slower), but a change of the code shows without a build.
# «Checks» runs «build»; the stand without the tests is «dev» unless told.
if [ "${E2E_STAND_ONLY:-}" = "1" ]; then E2E_APP="${E2E_APP:-dev}"; else E2E_APP="${E2E_APP:-build}"; fi
case "$E2E_APP" in build | dev) ;; *) echo "E2E_APP is «build» or «dev», not «$E2E_APP»"; exit 2 ;; esac
export E2E_APP

pids=()      # what lives for the whole run: the site
services=()  # what every spec file gets anew: PostgREST and the stand-ins
# The app runs under npx: killing the subshell leaves vite (or wrangler and its
# workerd) behind, so it is stopped by its command line too (an earlier run's
# server would otherwise keep the port and serve this run with that run's
# settings).
SITE="$(mktemp -d)"
if [ "$E2E_APP" = "dev" ]; then
  APP_CMD="vite dev --host 127.0.0.1 --port ${E2E_APP_PORT:-5188}"
else
  APP_CMD="dev -c .*/wrangler\\.json --port ${E2E_APP_PORT:-5188} --ip"
fi
stop_services() {
  for p in ${services[@]+"${services[@]}"}; do kill "$p" 2>/dev/null || true; done
  # Until they are gone: their ports are taken again at once.
  for p in ${services[@]+"${services[@]}"}; do wait "$p" 2>/dev/null || true; done
  services=()
}
cleanup() {
  stop_services
  for p in ${pids[@]+"${pids[@]}"}; do kill "$p" 2>/dev/null || true; done
  pkill -f "$APP_CMD" 2>/dev/null || true
  rm -rf "$PUSH_TLS" "$SITE"
}
trap cleanup EXIT

# The database every spec file starts from, built once; a file's own database is
# a copy of it (some 0.1 s), not the migrations applied again (some 5 s).
SEED_DB="${DB_NAME}_seed"
SEED_URL="${E2E_PG_ADMIN_URL%/*}/${SEED_DB}"
echo "→ database ${DB_NAME}"
psql "$E2E_PG_ADMIN_URL" -X -q -v ON_ERROR_STOP=1 -c "drop database if exists ${SEED_DB} with (force)" -c "create database ${SEED_DB}"
psql "$SEED_URL" -X -q -v ON_ERROR_STOP=1 -f db/bootstrap.sql > /dev/null
# No mapfile: macOS ships bash 3.2.
MIGRATIONS=()
while IFS= read -r f; do MIGRATIONS+=("$f"); done < <(node support/migrations.mjs "$ROOT")
for f in "${MIGRATIONS[@]}"; do
  psql "$SEED_URL" -X -q -v ON_ERROR_STOP=1 -f "$f" > /dev/null 2> "$LOGS/migration.err" \
    || { echo "migration failed: $f"; cat "$LOGS/migration.err"; exit 1; }
done
psql "$SEED_URL" -X -q -v ON_ERROR_STOP=1 -f db/seed.sql > /dev/null
# More data on top of the seed: the stand of the video tutorials
# (scripts/tutorials/stand.sh). The tests run on the seed alone.
echo "  ${#MIGRATIONS[@]} migrations applied"
if [ -n "${E2E_EXTRA_SQL:-}" ]; then
  psql "$SEED_URL" -X -q -v ON_ERROR_STOP=1 -f "$E2E_EXTRA_SQL" > /dev/null
  echo "  $(basename "$E2E_EXTRA_SQL") applied"
fi
# Like Supabase: API requests — the authenticator role — run
# with pg-safeupdate, which refuses DELETE / UPDATE without WHERE. Only where
# the library is installed (https://github.com/eradman/pg-safeupdate).
if psql "$SEED_URL" -X -q -c "load 'safeupdate'" > /dev/null 2>&1; then
  SAFEUPDATE=1
  echo "  pg-safeupdate is on for API requests"
else
  SAFEUPDATE=0
  echo "  pg-safeupdate is not installed: a DELETE / UPDATE without WHERE is not refused here"
  echo "  (supabase/tests/cc_update_where_test.sql reads every function for one)"
fi
# The database the specs and the stand-ins use: the seed, copied. A role's
# setting is kept by database, so a copy does not carry it.
fresh_db() {
  psql "$E2E_PG_ADMIN_URL" -X -q -v ON_ERROR_STOP=1 \
    -c "drop database if exists ${DB_NAME} with (force)" \
    -c "create database ${DB_NAME} template ${SEED_DB}"
  if [ "$SAFEUPDATE" = "1" ]; then
    psql "$E2E_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 \
      -c "alter role authenticator in database ${DB_NAME} set session_preload_libraries = 'safeupdate'"
  fi
}

# wait_for URL PID LOG [curl options]: up to 90 s for URL to answer; stops at
# once, with the end of its log, when the process that should serve it has exited.
wait_for() {
  local url="$1" pid="$2" log="$3"
  shift 3
  for _ in $(seq 1 450); do
    curl -s -o /dev/null "$@" "$url" && return 0
    if ! kill -0 "$pid" 2>/dev/null; then
      echo "exited before answering: $url ($(basename "$log"))"
      tail -n 30 "$log"
      exit 1
    fi
    sleep 0.2
  done
  echo "timeout: $url ($(basename "$log"))"
  tail -n 30 "$log"
  exit 1
}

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

# PostgREST and the stand-ins: started for every spec file, since they keep
# what a spec did (connections to its database, the letters «sent», the files
# «stored», the eSIM orders, the notifications «delivered»).
start_services() {
  PGRST_DB_URI="postgresql://authenticator:authenticator@${E2E_DATABASE_URL#*@}" \
  PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$E2E_JWT_SECRET" \
  PGRST_SERVER_PORT="$E2E_POSTGREST_PORT" PGRST_SERVER_HOST=127.0.0.1 PGRST_DB_POOL=5 \
    $POSTGREST_BIN >> "$LOGS/postgrest.log" 2>&1 & services+=($!)
  local postgrest=$!
  node support/transitpay-mock.mjs >> "$LOGS/transitpay.log" 2>&1 & services+=($!)
  local transitpay=$!
  node support/push-service-mock.mjs >> "$LOGS/push.log" 2>&1 & services+=($!)
  local push=$!
  node support/local-supabase.mjs >> "$LOGS/supabase.log" 2>&1 & services+=($!)
  local supabase=$!
  wait_for "$E2E_POSTGREST_URL/" "$postgrest" "$LOGS/postgrest.log"
  wait_for "$E2E_TRANSITPAY_URL/__mock/state" "$transitpay" "$LOGS/transitpay.log"
  wait_for "$E2E_PUSH_URL/__mock/received" "$push" "$LOGS/push.log" --cacert "$E2E_PUSH_CERT"
  wait_for "$E2E_SUPABASE_URL/e2e/anon-key" "$supabase" "$LOGS/supabase.log"
}
# The stand as a spec file finds it: the seed and nothing else.
fresh_stand() {
  stop_services
  fresh_db
  start_services
}

echo "→ PostgREST, local Supabase, app (logs in $LOGS)"
fresh_stand
pkill -f "$APP_CMD" 2>/dev/null || true
# What the site is built with (VITE_*: both sides of it read them)…
SITE_ENV=(
  VITE_SUPABASE_URL="$E2E_SUPABASE_URL"
  VITE_SUPABASE_PUBLISHABLE_KEY=e2e-publishable-key
  VITE_WHATSAPP_LOGIN="$E2E_WHATSAPP_LOGIN" VITE_SHOP="$E2E_SHOP"
  VITE_VAPID_PUBLIC_KEY="$E2E_VAPID_PUBLIC_KEY"
  VITE_GOOGLE_CLIENT_ID="$GOOGLE_CLIENT" VITE_GOOGLE_AUTH_URL="$E2E_SUPABASE_URL/e2e/google/auth"
  VITE_GOOGLE_DIRECT_ORIGINS="$E2E_APP_URL"
)
# …and what its server reads when a request comes.
WEATHER_API_URL="$E2E_TRANSITPAY_URL/met/locationforecast"
RATES_API_URL="$E2E_TRANSITPAY_URL/nbkr/daily.xml"
if [ "$E2E_APP" = "dev" ]; then
  (cd "$ROOT" && env "${SITE_ENV[@]}" \
    SUPABASE_URL="$E2E_SUPABASE_URL" SUPABASE_PUBLISHABLE_KEY=e2e-publishable-key \
    WEATHER_API_URL="$WEATHER_API_URL" RATES_API_URL="$RATES_API_URL" \
    npx vite dev --host 127.0.0.1 --port "$E2E_APP_PORT" --strictPort > "$LOGS/app.log" 2>&1) & pids+=($!)
  APP_PID=$!
else
  # Into a directory of this run (E2E_BUILD_DIR, vite.config.ts), not .output:
  # neither a build for production nor another run's site is in the way.
  echo "→ building the site (log: $LOGS/build.log)"
  (cd "$ROOT" && env "${SITE_ENV[@]}" E2E_BUILD=1 E2E_BUILD_DIR="$SITE" npx vite build > "$LOGS/build.log" 2>&1) \
    || { echo "the build failed"; tail -n 40 "$LOGS/build.log"; exit 1; }
  # The Worker's settings for this run, not the ones the build wrote: those
  # name the production project (wrangler.jsonc).
  cat > "$SITE/wrangler.json" <<JSON
{
  "name": "tourricon-e2e",
  "compatibility_date": "$(node -p "require('$SITE/server/wrangler.json').compatibility_date")",
  "compatibility_flags": ["nodejs_compat"],
  "main": "$SITE/server/index.mjs",
  "assets": { "binding": "ASSETS", "directory": "$SITE/public" },
  "no_bundle": true,
  "rules": [{ "type": "ESModule", "globs": ["**/*.mjs", "**/*.js"] }],
  "vars": {
    "SUPABASE_URL": "$E2E_SUPABASE_URL",
    "SUPABASE_PUBLISHABLE_KEY": "e2e-publishable-key",
    "WEATHER_API_URL": "$WEATHER_API_URL",
    "RATES_API_URL": "$RATES_API_URL"
  }
}
JSON
  # No country of the visitor, as under vite dev: left alone, the local runtime
  # asks Cloudflare where this machine is and every page comes «from» there
  # (src/server.ts, withCountry). A spec that needs a country sends CF-IPCountry.
  echo '{}' > "$SITE/cf.json"
  (cd "$SITE" && WRANGLER_SEND_METRICS=false CLOUDFLARE_CF_FETCH_PATH="$SITE/cf.json" \
    "$ROOT/node_modules/.bin/wrangler" dev -c "$SITE/wrangler.json" \
    --port "$E2E_APP_PORT" --ip 127.0.0.1 --show-interactive-dev-session=false > "$LOGS/app.log" 2>&1) & pids+=($!)
  APP_PID=$!
fi
wait_for "$E2E_APP_URL/" "$APP_PID" "$LOGS/app.log"
curl -s -o /dev/null "$E2E_APP_URL/tours" || true  # the first page: vite dev compiles it, the Worker starts

# Chromium unless the command line names a project: «webkit» runs only when
# asked for (`./run.sh --project=webkit …`, README.md, «WebKit»).
PROJECT=(--project=chromium)
# What cannot go file by file runs the old way: one Playwright, one database.
ONE_RUN=0
# After this many failed spec files the rest are not run (0 — every file runs):
# a change that breaks everything is known after a few. -x is «after the first».
STOP_AFTER="${E2E_STOP_AFTER:-0}"
# A spec file named in full is that file alone. Playwright reads an argument as
# a pattern anywhere in the path, and «telegram.spec.ts» is also the end of
# «kochkor-telegram.spec.ts»: with the slash before it the name is whole. A
# line stays with its file (`shop.spec.ts:40`); a part of a name (`shop`) and
# the options go on as they are.
ARGS=()
for a in "$@"; do
  name="${a%%:*}"
  case "$name" in
    /*) ;;
    *.spec.ts) if [ -f "$name" ]; then a="/${a#./}"; fi ;;
  esac
  ARGS+=("$a")
  case "$a" in
    --project | --project=*) PROJECT=() ;;
    --ui | --ui-* | --debug | --list | --last-failed) ONE_RUN=1 ;;
    -x | --max-failures | --max-failures=*) STOP_AFTER=1 ;;
    --shard | --shard=*)
      echo "--shard cuts by tests inside the one file of a run; cut the suite by files: node support/shards.mjs"
      exit 2
      ;;
  esac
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
if [ "$ONE_RUN" = "1" ]; then
  npx playwright test ${PROJECT[@]+"${PROJECT[@]}"} ${ARGS[@]+"${ARGS[@]}"}
  exit $?
fi

# The spec files the arguments name, as Playwright itself reads them.
PLAYWRIGHT_JSON_OUTPUT_NAME="$LOGS/list.json" \
  npx playwright test --list --reporter=json ${PROJECT[@]+"${PROJECT[@]}"} ${ARGS[@]+"${ARGS[@]}"} > "$LOGS/list.out" 2>&1 \
  || { cat "$LOGS/list.out"; exit 1; }
FILES=()
while IFS= read -r f; do FILES+=("$f"); done < <(node -e '
const seen = new Set();
const walk = (s) => { if (s.file) seen.add(s.file); for (const c of s.suites ?? []) walk(c); };
for (const s of JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).suites) walk(s);
console.log([...seen].sort().join("\n"));' "$LOGS/list.json")

# Milliseconds: bash 5 has the clock, bash 3.2 (macOS) the second.
now() {
  if [ -n "${EPOCHREALTIME:-}" ]; then
    local t="${EPOCHREALTIME/[.,]/}"
    echo "${t:0:13}"
  else echo "$(date +%s)000"; fi
}
STARTED="$(now)"
STAND_MS=0
passed=0
failed=()
flaky=()
n=0
for f in "${FILES[@]}"; do
  n=$((n + 1))
  t0="$(now)"
  fresh_stand
  t1="$(now)"
  STAND_MS=$((STAND_MS + t1 - t0))
  # Under GitHub Actions the output of a file folds into one line of the log.
  if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::group::$f ($n/${#FILES[@]})"; else echo "→ $f ($n/${#FILES[@]})"; fi
  rc=0
  # E2E_FILE: the one file of this run (playwright.config.ts); the arguments
  # stay, so a line number or -g still picks its tests. E2E_REPORT: how it went.
  # What a failure leaves is in test-results/<file>/: the file's own directory,
  # which Playwright empties when the file runs again.
  E2E_FILE="$f" E2E_REPORT="$LOGS/report.json" \
    npx playwright test ${PROJECT[@]+"${PROJECT[@]}"} ${ARGS[@]+"${ARGS[@]}"} --output "test-results/${f%.spec.ts}" || rc=$?
  t2="$(now)"
  if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::endgroup::"; fi
  if [ "$rc" = "130" ]; then exit 130; fi
  # «= shop.spec.ts: passed in 34.5 s»: the weight of the file in
  # shard-times.json (support/shards.mjs --update reads these lines).
  word=passed
  if [ "$rc" != "0" ]; then
    word=failed
    failed+=("$f")
  else
    passed=$((passed + 1))
    if [ "$(node -p 'try { require(process.argv[1]).stats.flaky } catch { 0 }' "$LOGS/report.json")" != "0" ]; then
      word="passed (flaky)"
      flaky+=("$f")
    fi
  fi
  ms=$((t2 - t0))
  echo "= $f: $word in $((ms / 1000)).$(((ms % 1000) / 100)) s"
  if [ "$STOP_AFTER" != "0" ] && [ "${#failed[@]}" -ge "$STOP_AFTER" ]; then break; fi
done
ms=$(($(now) - STARTED))
left=$((${#FILES[@]} - n))
echo "→ $n spec files in $((ms / 1000)) s ($((STAND_MS / 1000)) s of them: a new stand for each): $passed passed, ${#failed[@]} failed"
if [ "$left" != "0" ]; then echo "  not run after ${#failed[@]} failed files: $left"; fi
# For whoever reads the run afterwards — the workflows, and
# `./run.sh $(cat "$E2E_LOGS/failed.txt")` to run the failed ones again: the
# names, one per line. No file — the run did not get to its end.
: > "$LOGS/failed.txt"
: > "$LOGS/flaky.txt"
for f in ${failed[@]+"${failed[@]}"}; do echo "$f" >> "$LOGS/failed.txt"; done
for f in ${flaky[@]+"${flaky[@]}"}; do echo "$f" >> "$LOGS/flaky.txt"; done
if [ "${#flaky[@]}" != "0" ]; then echo "  passed at the second try (flaky): ${flaky[*]}"; fi
if [ "${#failed[@]}" != "0" ]; then
  echo "  failed: ${failed[*]}"
  exit 1
fi
