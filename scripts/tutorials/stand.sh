#!/usr/bin/env bash
# The stand the video tutorials are recorded on (README.md here,
# docs/tutorials-videos-plan.md): the local database, the Supabase stand-in and
# the site of e2e/run.sh, without the tests, with the data of stand.sql on top
# of the seed. Stays up until stopped (Ctrl+C); every start makes the database
# anew.
#
#   scripts/tutorials/stand.sh                       # the site is on http://127.0.0.1:5188
#   node scripts/tutorials/<slug>.mjs                # in another terminal: records a lesson
#
# Needs what e2e/run.sh needs (e2e/README.md, «Что нужно»). E2E_PG_ADMIN_URL is
# a local PostgreSQL superuser URL; the default is the one of e2e/README.md.
#
# Photos: public/demo/tutorials/ (not in the repository) may hold the owner's
# own photos — *.jpg, *.jpeg, *.png, *.webp. When it does, the tours' photos are
# taken from there in turn; otherwise every tour has the one demo photo.
set -euo pipefail
cd "$(dirname "$0")/../.."

export E2E_PG_ADMIN_URL="${E2E_PG_ADMIN_URL:-postgresql://postgres:postgres@127.0.0.1:5432/postgres}"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
sql="$tmp/stand.sql"
cat scripts/tutorials/stand.sql > "$sql"

urls=()
for f in public/demo/tutorials/*; do
  name="$(basename "$f")"
  case "$name" in
    *.jpg | *.jpeg | *.png | *.webp | *.JPG | *.JPEG | *.PNG) ;;
    *) continue ;;
  esac
  if [[ ! "$name" =~ ^[A-Za-z0-9._-]+$ ]]; then
    echo "  skipped (rename with Latin letters, digits, «.», «_», «-»): $f"
    continue
  fi
  urls+=("'/demo/tutorials/$name'")
done
if [ "${#urls[@]}" -gt 0 ]; then
  list="$(IFS=,; echo "${urls[*]}")"
  cat >> "$sql" <<SQL
-- The photos of public/demo/tutorials/, in turn: neighbours in a gallery differ.
with photos as (
  select url, row_number() over () - 1 as n, count(*) over () as total
  from unnest(array[$list]) as url
), media as (
  select m.id, row_number() over (order by m.tour_id, m.sort_order) - 1 as n from public.tour_media m
)
update public.tour_media m set url = p.url
from media, photos p
where media.id = m.id and p.n = media.n % p.total;
SQL
  echo "→ ${#urls[@]} photos from public/demo/tutorials/"
else
  echo "→ no photos in public/demo/tutorials/: every tour has the demo photo"
fi

E2E_STAND_ONLY=1 E2E_EXTRA_SQL="$sql" e2e/run.sh
