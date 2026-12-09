#!/usr/bin/env bash
# Starts the runner of this container (README.md here). The first start
# registers it with the repository under the token of .env; what the
# registration leaves is kept in the «state» volume, so a container made anew
# — after a rebuild of the image, say — is the same runner and needs no token.
# A token other than the one the kept registration was made with is the owner
# asking to register again: GitHub forgets a runner that was off for two weeks.
set -euo pipefail

cd /home/runner
STATE=/home/runner/state
# What a registration is: the first three are written by config.sh, the other
# two by the runner itself when GitHub renews the registration while it works.
KEPT=(.runner .credentials .credentials_rsaparams .runner_migrated .credentials_migrated)
: "${REPO_URL:?}" "${RUNNER_NUMBER:?}" "${RUNNER_LABELS:?}"
TOKEN="${RUNNER_TOKEN:-}"
# A space or the line end of Windows that came with it from .env.
TOKEN="${TOKEN//[[:space:]]/}"
# Not for the jobs to read.
unset RUNNER_TOKEN

# Not the token itself: only whether it is the one already used.
print_of() { printf '%s' "$1" | sha256sum | cut -d ' ' -f 1; }

# To the volume: every file of the registration that is new or has changed.
keep() {
  local f
  for f in "${KEPT[@]}"; do
    if [ -f "$f" ] && ! cmp -s "$f" "$STATE/$f"; then
      cp -f "$f" "$STATE/$f.new" && mv -f "$STATE/$f.new" "$STATE/$f"
    fi
  done
}

# The runner on GitHub is «tourricon-<computer>-<number>». The computer is what
# .env calls it (RUNNER_MACHINE) in the letters a runner's name may have; with
# nothing there, four random characters kept in the volume. Two computers must
# not register under one name: the second would take the place of the first.
machine="$(printf '%s' "${RUNNER_MACHINE:-}" | tr -d '\r' | tr -s ' ' '-' | tr -cd 'A-Za-z0-9_-' | cut -c 1-32 | sed 's/^-*//; s/-*$//')"
named=yes
if [ -z "$machine" ]; then
  named=no
  if [ -n "${RUNNER_MACHINE//[[:space:]]/}" ]; then
    echo "Имя компьютера из .env (RUNNER_MACHINE) не подошло: нужны латинские буквы и цифры. Беру случайное."
  fi
  if [ ! -s "$STATE/machine" ]; then od -An -N2 -tx1 /dev/urandom | tr -d ' \n' > "$STATE/machine"; fi
  machine="$(cat "$STATE/machine")"
fi
WANTED="tourricon-$machine-$RUNNER_NUMBER"
# The name of the registration this volume keeps, if any.
KNOWN="$(cat "$STATE/name" 2> /dev/null || true)"

registered=no
if [ -f "$STATE/.runner" ]; then
  registered=yes
  if [ -n "$TOKEN" ] && [ "$(print_of "$TOKEN")" != "$(cat "$STATE/token.sha256" 2> /dev/null || true)" ]; then
    echo "→ в .env новый токен: регистрирую раннер заново"
    registered=no
  fi
fi

if [ "$registered" = no ]; then
  NAME="$WANTED"
  if [ -z "$TOKEN" ]; then
    echo "Раннер «$NAME» не зарегистрирован, а токена нет."
    echo "Впишите токен в файл .env (строка RUNNER_TOKEN=) и выполните «docker compose up -d» — README.md, шаги 3 и 4 вашего раздела."
    # Nothing to try again until the owner does that; compose then makes the container anew.
    exec sleep infinity
  fi
  # A name this volume has registered is ours to take again. Any other that
  # GitHub already has may be the runner of another computer: it is left alone.
  replace=()
  if [ "$KNOWN" = "$NAME" ]; then replace=(--replace); fi
  rm -f "${KEPT[@]}"
  if ! ./config.sh --unattended --url "$REPO_URL" --token "$TOKEN" --name "$NAME" \
    --labels "$RUNNER_LABELS" --work _work "${replace[@]}"; then
    echo "Раннер «$NAME» не зарегистрирован. Причина — в строках выше; обычно одна из двух:"
    echo " • GitHub не принял токен: он живёт час. Возьмите новый (GitHub → Settings → Actions → Runners → New self-hosted runner),"
    echo "   впишите его в .env и выполните «docker compose up -d» — README.md, шаги 3 и 4 вашего раздела."
    if [ "${#replace[@]}" = 0 ]; then
      echo " • «A runner exists with the same name»: раннер «$NAME» на GitHub уже есть. Он на другом вашем компьютере —"
      echo "   дайте этому своё имя (строка RUNNER_MACHINE в .env). Он остался от прежней установки на этом —"
      echo "   удалите его на GitHub (Settings → Actions → Runners → «…» → Remove). Затем «docker compose up -d»."
    fi
    echo "Следующая попытка через 5 минут."
    sleep 300
    exit 1
  fi
  for f in "${KEPT[@]}"; do rm -f "$STATE/$f"; done
  keep
  print_of "$TOKEN" > "$STATE/token.sha256"
  printf '%s\n' "$NAME" > "$STATE/name"
else
  NAME="${KNOWN:-$WANTED}"
  if [ "$NAME" != "$WANTED" ] && [ "$named" = yes ]; then
    echo "В .env теперь имя «$WANTED», а раннер зарегистрирован как «$NAME»: имя сменится при новой регистрации — впишите в .env свежий токен."
  fi
  for f in "${KEPT[@]}"; do
    if [ -f "$STATE/$f" ]; then cp -f "$STATE/$f" .; fi
  done
fi
unset TOKEN

# The runner may get a renewed registration at any time: once a minute is
# soon enough for it to reach the volume.
(while sleep 60; do keep; done) &

echo "→ раннер «$NAME» ждёт задач (метки: $RUNNER_LABELS)"
exec ./run.sh
