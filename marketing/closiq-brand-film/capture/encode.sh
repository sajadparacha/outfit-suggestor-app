#!/usr/bin/env bash
# Encode the Playwright WebM takes to H.264 MP4 and pull a QC frame for each.
#
# Why H.264/AAC-in-MP4 rather than keeping WebM: the delivery matrix in
# 08-review-and-delivery.md expects edit-ready files, and VP9 is awkward in
# Premiere/Resolve. CRF 16 is visually lossless enough to grade from.
set -euo pipefail

SRC="${1:-/tmp/closiq-video}"
OUT="${2:-/Users/sajad/outfit-suggestor-app/marketing/closiq-brand-film/captures/video}"
QC="${OUT}/_qc"
FFMPEG="/opt/homebrew/bin/ffmpeg"
FFPROBE="/opt/homebrew/bin/ffprobe"

mkdir -p "$OUT" "$QC"

shopt -s nullglob
takes=("$SRC"/*.webm)
if [ ${#takes[@]} -eq 0 ]; then
  echo "no .webm files in $SRC" >&2
  exit 1
fi

printf '%-26s %8s %7s %7s\n' TAKE SECONDS FPS SIZE
for f in "${takes[@]}"; do
  base="$(basename "$f" .webm)"
  mp4="$OUT/${base}.mp4"

  "$FFMPEG" -v error -y -i "$f" \
    -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p \
    -movflags +faststart -an \
    "$mp4"

  dur=$("$FFPROBE" -v error -show_entries format=duration -of csv=p=0 "$mp4" | cut -d. -f1)
  fps=$("$FFPROBE" -v error -select_streams v:0 -show_entries stream=r_frame_rate -of csv=p=0 "$mp4")
  size=$(du -h "$mp4" | cut -f1)

  # One mid-take frame per clip so the QC pass needs no video player.
  # Sampled at two-thirds, not half: midpoints land in entrance transitions
  # (blurred glass panels, fading tiles) often enough to be misleading.
  "$FFMPEG" -v error -y -ss "$((${dur:-1} * 2 / 3))" -i "$mp4" -frames:v 1 "$QC/${base}.png"

  printf '%-26s %8s %7s %7s\n' "$base" "$dur" "$fps" "$size"
done

echo
echo "MP4s:  $OUT"
echo "QC:    $QC"
