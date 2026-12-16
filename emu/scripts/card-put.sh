#!/bin/sh
# Copy project folders (or the contents of a PaxDAT zip) onto the emulator's SD image,
# to try offline edits on the emulated device.
# usage: emu/scripts/card-put.sh [--autoload NAME] [--image IMG] <project-dir | paxdat.zip>...
#   A project dir is copied to /HAPAX/<dir name>/, replacing that folder.
#   A zip is merged into /HAPAX/ as saved by PaxDAT (paths relative to the HAPAX folder):
#   its files replace those with the same path; other files stay.
#   --autoload NAME writes AUTO.LOAD so the device opens NAME at boot (when its
#   AUTOLOAD setting is on).
# Stop the emulator first (emu/scripts/live-stop.sh): Renode holds the image open.
set -eu
IMG=re-work/card-run.img
AUTO=
while [ $# -gt 0 ]; do
  case $1 in
    --autoload) AUTO=$2; shift 2;;
    --image) IMG=$2; shift 2;;
    *) break;;
  esac
done
[ $# -gt 0 ] || { echo "usage: $0 [--autoload NAME] [--image IMG] <project-dir | zip>..." >&2; exit 2; }
PIDFILE=re-work/live/renode.pid
if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
  echo "the emulator is running; stop it with emu/scripts/live-stop.sh first" >&2
  exit 1
fi
export MTOOLS_SKIP_CHECK=1
for src in "$@"; do
  case $src in
    *.zip)
      # merge, like unzipping onto the card: a PaxDAT zip holds only the changed files
      tmp=$(mktemp -d)
      python3 -I -c 'import sys, zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' "$src" "$tmp"
      (cd "$tmp" && find . -type d ! -name .) | sed 's#^\./##' | while read -r d; do
        mmd -i "$IMG" "::/HAPAX/$d" 2>/dev/null || true
      done
      (cd "$tmp" && find . -type f) | sed 's#^\./##' | while read -r f; do
        mcopy -o -i "$IMG" "$tmp/$f" "::/HAPAX/$f"
        echo "put $f"
      done
      rm -rf "$tmp";;
    *)
      name=$(basename "$src")
      mdeltree -i "$IMG" "::/HAPAX/$name" 2>/dev/null || true
      mcopy -s -i "$IMG" "$src" "::/HAPAX/$name"
      echo "put $name";;
  esac
done
if [ -n "$AUTO" ]; then
  tmp=$(mktemp)
  printf '%s\0' "$AUTO" > "$tmp"
  mcopy -o -i "$IMG" "$tmp" ::/HAPAX/AUTO.LOAD
  rm -f "$tmp"
  echo "AUTO.LOAD -> $AUTO"
fi
