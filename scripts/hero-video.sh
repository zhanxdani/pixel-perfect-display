#!/usr/bin/env bash
# Builds the hero's looping background video from generated clips
# (docs/living-home.md, «Ролик для Hero»).
#
#   scripts/hero-video.sh <clips dir> [out dir]
#
# CUTS picks the edit: the pieces of the clips, in order.
#   storyboard (default): 02.mp4 … 11.mp4, one clip per shot; 11.mp4 is the
#     continuous «water → tilt up → the boat» clip, cut in two: its second
#     part opens the video, its first part closes it, so the loop runs
#     through one motion.
#   seedance: seedance-a.mp4 … seedance-d.mp4, four 10 s clips of three
#     shots each; d ends on the boat that a opens with.
#   a file: one «clip start length [mask]» per line.
# Vertical takes for phones sit next to the clips as 02-v.mp4,
# seedance-a-v.mp4 …; a clip without one is cropped from its wide take.
#
# Out: hero-desktop.{mp4,webm,jpg} (1920×1080) and hero-mobile.{mp4,webm,jpg}
# (1080×1920), muted, 24 fps, each under the site's 15 MB and 20 s.

set -euo pipefail

SRC=${1:?clips dir}
OUT=${2:-$SRC/out}
FPS=24
MAX_BYTES=$((15 * 1024 * 1024))
# clip  start-in-clip  length (s)  [mask: the binoculars over its start]
STORYBOARD_CUTS="
11 4.0 1.8
02 0.5 1.4
03 0.5 1.6
04 0.5 1.8
05 0.5 2.0
06 0.5 1.2
07 0.5 2.0 mask
08 0.5 1.0
09 0.3 1.4
10 0.5 2.0
11 2.2 1.8
"
# The Seedance prompts' timelines: three shots in each 10 s clip.
SEEDANCE_CUTS="
seedance-a 0.3 1.6
seedance-a 3.4 1.2
seedance-a 6.3 1.4
seedance-b 0.8 1.4
seedance-b 3.6 1.6
seedance-b 6.8 1.8
seedance-c 0.8 1.0
seedance-c 3.2 1.6
seedance-c 7.8 1.4
seedance-d 0.6 1.2
seedance-d 3.4 1.8
seedance-d 7.9 2.0
"

cuts() {
  case ${CUTS:-storyboard} in
    storyboard) echo "$STORYBOARD_CUTS" ;;
    seedance) echo "$SEEDANCE_CUTS" ;;
    *) cat "$CUTS" ;;
  esac | grep -v '^\s*\(#\|$\)'
}

command -v ffmpeg >/dev/null || { echo "ffmpeg is needed" >&2; exit 1; }
# -nostdin: ffmpeg would otherwise eat the cuts it is called inside a loop over.
ff() { ffmpeg -nostdin -v error -y "$@"; }
mkdir -p "$OUT"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

# A clip in a format: its own vertical take, or the wide one.
clip() {
  local name=$1 fmt=$2
  if [[ $fmt == mobile && -f $SRC/$name-v.mp4 ]]; then echo "$SRC/$name-v.mp4"; else echo "$SRC/$name.mp4"; fi
}

# Two round eyepieces over black, the look through the climber's binoculars:
# they hold, then open past the edges (the start of storyboard shot 07).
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
  local fmt=$1 w=$2 h=$3 n=0 name start len mask in
  local list="$WORK/$fmt.txt"
  : >"$list"
  while read -r name start len mask; do
    in=$(clip "$name" "$fmt")
    [[ -f $in ]] || { echo "missing $in" >&2; exit 1; }
    n=$((n + 1))
    cut "$in" "$start" "$len" "$w" "$h" "$WORK/$fmt-$n.mp4" "$mask"
    echo "file '$WORK/$fmt-$n.mp4'" >>"$list"
  done < <(cuts)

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
