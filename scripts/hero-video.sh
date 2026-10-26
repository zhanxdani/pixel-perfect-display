#!/usr/bin/env bash
# Builds the hero's looping background video from generated clips
# (docs/living-home.md, «Ролик для Hero»).
#
#   scripts/hero-video.sh <clips dir> [out dir]
#
# The clips dir holds 02.mp4 … 11.mp4, one per shot of the storyboard;
# 11.mp4 is the continuous «water → tilt up → the boat» clip that both ends
# and starts the loop. Vertical takes for phones sit next to them as
# 02-v.mp4 … 11-v.mp4; a shot without one is cropped from its wide take.
# A cuts file (CUTS=path) overrides the cuts below, one «shot start length»
# per line.
#
# Out: hero-desktop.{mp4,webm,jpg} (1920×1080) and hero-mobile.{mp4,webm,jpg}
# (1080×1920), muted, 24 fps, each under the site's 15 MB and 20 s.

set -euo pipefail

SRC=${1:?clips dir}
OUT=${2:-$SRC/out}
FPS=24
MAX_BYTES=$((15 * 1024 * 1024))
# Where clip 11 is cut: the boat is already in frame. Its second part opens
# the video, its first part closes it, so the loop runs through one motion.
SPLIT=${SPLIT:-4.0}
# Seconds of clip 11 on each side of the split.
HEAD=${HEAD:-1.8}
TAIL=${TAIL:-1.8}

# shot  start-in-clip  length (s): the storyboard's timings.
DEFAULT_CUTS="
02 0.5 1.4
03 0.5 1.6
04 0.5 1.8
05 0.5 2.0
06 0.5 1.2
07 0.5 2.0
08 0.5 1.0
09 0.3 1.4
10 0.5 2.0
"

cuts() {
  if [[ -n ${CUTS:-} ]]; then grep -v '^\s*\(#\|$\)' "$CUTS"; else echo "$DEFAULT_CUTS" | grep -v '^\s*$'; fi
}

command -v ffmpeg >/dev/null || { echo "ffmpeg is needed" >&2; exit 1; }
# -nostdin: ffmpeg would otherwise eat the cuts it is called inside a loop over.
ff() { ffmpeg -nostdin -v error -y "$@"; }
mkdir -p "$OUT"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

# The clip for a shot in a format: its own vertical take, or the wide one.
clip() {
  local shot=$1 fmt=$2
  if [[ $fmt == mobile && -f $SRC/$shot-v.mp4 ]]; then echo "$SRC/$shot-v.mp4"; else echo "$SRC/$shot.mp4"; fi
}

# Two round eyepieces over black, the look through the climber's binoculars:
# they hold, then open past the edges (the start of shot 07).
binoculars() {
  local w=$1 h=$2 r
  r=$((h * 42 / 100 < w * 27 / 100 ? h * 42 / 100 : w * 27 / 100))
  local rt="st(0,${r}*if(lt(T,0.35),1,1+pow((T-0.35)/0.3,2)*13))"
  local eye="lte(hypot(X-W/2+ld(0)*0.62,Y-H/2),ld(0))+lte(hypot(X-W/2-ld(0)*0.62,Y-H/2),ld(0))"
  echo "color=black:s=${w}x${h}:r=${FPS}:d=0.65,format=rgba,geq=r=0:g=0:b=0:a='${rt};if(${eye},0,255)'"
}

# One shot: cut, scaled to cover the frame and cropped around its centre;
# `mask` lays the binoculars over its start.
cut() {
  local in=$1 start=$2 len=$3 w=$4 h=$5 out=$6 mask=${7:-}
  local vf="scale=${w}:${h}:force_original_aspect_ratio=increase:flags=lanczos,crop=${w}:${h},fps=${FPS},setsar=1"
  if [[ -n $mask ]]; then
    vf="[0:v]${vf}[v];$(binoculars "$w" "$h")[m];[v][m]overlay=eof_action=pass"
  fi
  ff -ss "$start" -t "$len" -i "$in" -an -filter_complex "${vf},format=yuv420p" \
    -c:v libx264 -preset veryfast -crf 12 "$out"
}

build() {
  local fmt=$1 w=$2 h=$3 c11
  local list="$WORK/$fmt.txt"
  : >"$list"
  c11=$(clip 11 "$fmt")
  [[ -f $c11 ]] || { echo "missing $c11" >&2; exit 1; }

  # Opens with the boat (clip 11 after the split) …
  cut "$c11" "$SPLIT" "$HEAD" "$w" "$h" "$WORK/$fmt-00.mp4"
  echo "file '$WORK/$fmt-00.mp4'" >>"$list"
  while read -r shot start len; do
    local in
    in=$(clip "$shot" "$fmt")
    [[ -f $in ]] || { echo "missing $in" >&2; exit 1; }
    cut "$in" "$start" "$len" "$w" "$h" "$WORK/$fmt-$shot.mp4" \
      "$([[ $shot == 07 ]] && echo mask)"
    echo "file '$WORK/$fmt-$shot.mp4'" >>"$list"
  done < <(cuts)
  # … and ends flying over the water up to the same boat.
  cut "$c11" "$(awk "BEGIN{print $SPLIT-$TAIL}")" "$TAIL" "$w" "$h" "$WORK/$fmt-99.mp4"
  echo "file '$WORK/$fmt-99.mp4'" >>"$list"

  ff -f concat -safe 0 -i "$list" -c copy "$WORK/$fmt-edit.mp4"

  # MP4 (H.264) for every browser; a lower quality only if the file is too big.
  local crf
  for crf in 23 26 29 32; do
    ff -i "$WORK/$fmt-edit.mp4" -an -c:v libx264 -preset slow -crf "$crf" \
      -profile:v high -pix_fmt yuv420p -maxrate 7M -bufsize 14M -movflags +faststart \
      "$OUT/hero-$fmt.mp4"
    (($(stat -c %s "$OUT/hero-$fmt.mp4") <= MAX_BYTES)) && break
  done
  for crf in 36 40 44; do
    ff -i "$WORK/$fmt-edit.mp4" -an -c:v libvpx-vp9 -b:v 0 -crf "$crf" \
      -row-mt 1 -deadline good -cpu-used 2 "$OUT/hero-$fmt.webm"
    (($(stat -c %s "$OUT/hero-$fmt.webm") <= MAX_BYTES)) && break
  done
  # The poster: the very first frame, so the video starts where the picture is.
  ff -i "$WORK/$fmt-edit.mp4" -frames:v 1 -q:v 2 "$OUT/hero-$fmt.jpg"

  local secs
  secs=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT/hero-$fmt.mp4")
  printf '%s: %s s, mp4 %s KB, webm %s KB\n' "$fmt" "$secs" \
    $(($(stat -c %s "$OUT/hero-$fmt.mp4") / 1024)) $(($(stat -c %s "$OUT/hero-$fmt.webm") / 1024))
}

build desktop 1920 1080
build mobile 1080 1920
echo "→ $OUT"
