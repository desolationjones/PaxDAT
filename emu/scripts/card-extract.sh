#!/bin/sh
# Copy the /HAPAX folder out of a card image, for inspection or `paxdat diff`.
# The card's /MIDI folder (MIDI-file export and import) goes to <outdir>/MIDI.
# usage: emu/scripts/card-extract.sh [image=re-work/card-run.img] [outdir=re-work/card-out]
# The output folder is replaced. Stop the emulator first (live-stop.sh) so the
# image holds everything the device has written.
set -eu
cd "$(dirname "$0")/../.."
IMG=${1:-re-work/card-run.img}
OUT=${2:-re-work/card-out}
export MTOOLS_SKIP_CHECK=1
rm -rf "$OUT"
mkdir -p "$OUT"
mcopy -s -n -m -i "$IMG" '::/HAPAX/*' "$OUT/"
mkdir -p "$OUT/MIDI"
mcopy -s -n -m -i "$IMG" '::/MIDI/*' "$OUT/MIDI/" 2>/dev/null || true
find "$OUT" -type f | sort | sed "s|^$OUT/||"
