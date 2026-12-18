#!/usr/bin/env bash
# A PostgreSQL server for one job on the project's own runner, where a job has
# no service container (docs/testing.md, «Свой раннер»): a new, empty cluster
# on 127.0.0.1:5432 with the superuser «postgres» and no password — what the
# `postgres:16` service with POSTGRES_HOST_AUTH_METHOD=trust is on a
# GitHub-hosted runner, in the same locale. It goes away with the job: the
# runner stops what a job leaves running and empties its temporary directory.
set -euo pipefail

: "${RUNNER_TEMP:?run by a job of GitHub Actions: RUNNER_TEMP is its temporary directory}"
BIN="$(find /usr/lib/postgresql -mindepth 2 -maxdepth 2 -name bin 2> /dev/null | sort -V | tail -n 1)"
if [ ! -x "$BIN/initdb" ]; then
  echo "No PostgreSQL server on this runner: .github/runner/Dockerfile installs one."
  exit 1
fi
DATA="$RUNNER_TEMP/postgres"
LOG="$RUNNER_TEMP/postgres.log"

# The server of an earlier job, if the runner did not get to stop it.
pkill -x postgres 2> /dev/null || true
for _ in $(seq 1 100); do
  pgrep -x postgres > /dev/null || break
  sleep 0.1
done
rm -rf "$DATA"

"$BIN/initdb" -D "$DATA" -U postgres --auth=trust --encoding=UTF8 --locale=en_US.UTF-8 > "$LOG" 2>&1 \
  || { cat "$LOG"; exit 1; }
# Nothing is written to last: the database lives for one job.
"$BIN/pg_ctl" -D "$DATA" -l "$LOG" -w -t 60 start -o "-c listen_addresses=127.0.0.1 -c port=5432 \
  -c unix_socket_directories=$DATA -c fsync=off -c synchronous_commit=off -c full_page_writes=off" > /dev/null \
  || { cat "$LOG"; exit 1; }
psql "postgresql://postgres@127.0.0.1:5432/postgres" -X -q -At \
  -c "select 'PostgreSQL ' || current_setting('server_version') || ', ' || datcollate || ', on 127.0.0.1:5432' from pg_database where datname = 'postgres'"
