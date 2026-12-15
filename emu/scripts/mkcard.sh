#!/bin/sh
# Build a FAT32 SD-card image whose /HAPAX folder holds the given directory's contents.
# usage: emu/scripts/mkcard.sh <hapax-folder> <image> [size_mb=4096]
# The image is sparse, so 4 GB (an SDHC-sized card) costs only what the files use.
# Needs dosfstools and mtools.
set -eu
SRC=$1 IMG=$2 MB=${3:-4096}
rm -f "$IMG"
truncate -s "${MB}M" "$IMG"
mkfs.vfat -F 32 -n HAPAX "$IMG" >/dev/null
export MTOOLS_SKIP_CHECK=1
mmd -i "$IMG" ::/HAPAX ::/MIDI
# Copy everything except Windows zip-extraction leftovers.
find "$SRC" -mindepth 1 -maxdepth 1 ! -name '*:Zone.Identifier' | while read -r f; do
  mcopy -s -i "$IMG" "$f" ::/HAPAX/
done
mdeltree -i "$IMG" '::/HAPAX/*:Zone.Identifier' 2>/dev/null || true
mdir -/ -i "$IMG" ::/HAPAX | grep -v Zone.Identifier | head -40
