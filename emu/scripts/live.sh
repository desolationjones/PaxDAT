#!/bin/sh
# Run the emulator continuously behind the virtual panel.
# usage: emu/scripts/live.sh [--fresh] [port=8090]
# Then open http://localhost:<port>/ (VS Code forwards the port from the dev container).
#
# The SD card is re-work/card-run.img and is kept between sessions, so projects
# saved on the emulated device survive. --fresh (or a missing card) replaces it with
# a copy of re-work/card.img (built by mkcard.sh).
#
# Stop with emu/scripts/live-stop.sh (or Ctrl-C): Renode is asked to quit through
# its monitor, so card writes are flushed to the image before it exits.
set -eu
cd "$(dirname "$0")/../.."
FRESH=0
if [ "${1:-}" = "--fresh" ]; then
  FRESH=1
  shift
fi
PORT=${1:-8090}
MONITOR=${MONITOR_PORT:-1234}
RENODE=${RENODE:-re-work/tools/renode/renode}
LIVE=re-work/live
CARD=re-work/card-run.img
mkdir -p "$LIVE"
rm -f "$LIVE/input.jsonl" "$LIVE/leds.json" "$LIVE/cv.json" "$LIVE/cv-in.json" "$LIVE/midi-in.jsonl" "$LIVE/midi-out.jsonl"
if [ "$FRESH" = 1 ] || [ ! -f "$CARD" ]; then
  cp --sparse=always re-work/card.img "$CARD"
  echo "card: fresh copy of re-work/card.img"
else
  echo "card: keeping $CARD"
fi

node emu/live/serve.mjs "$LIVE" "$PORT" &
SERVER=$!
RENODE_PID=

stop() {
  trap - EXIT INT TERM
  if [ -n "$RENODE_PID" ] && kill -0 "$RENODE_PID" 2>/dev/null; then
    MONITOR_PORT=$MONITOR emu/scripts/live-stop.sh --no-wait || kill "$RENODE_PID" 2>/dev/null || true
    wait "$RENODE_PID" 2>/dev/null || true
  fi
  kill "$SERVER" 2>/dev/null || true
}
trap stop EXIT INT TERM
echo "panel: http://localhost:$PORT/"

# No --console: the monitor would quit at end of input; it listens on $MONITOR instead.
# Errors only, to keep the log small.
cat > "$LIVE/run.resc" <<RESC
\$card=@$PWD/$CARD
include @emu/scripts/hapax_h7.resc
logLevel 3
sysbus.spi1.oled LiveFramePath @$PWD/$LIVE/frame.pgm
sysbus.panelInput MapFile @$PWD/emu/live/panel-map.json
sysbus.panelInput InputFile @$PWD/$LIVE/input.jsonl
sysbus.spi4.leds LedStatePath @$PWD/$LIVE/leds.json
sysbus.spi2.link MidiOutPath @$PWD/$LIVE/midi-out.jsonl
sysbus.spi2.link MidiInFile @$PWD/$LIVE/midi-in.jsonl
sysbus.spi6.cv CvStatePath @$PWD/$LIVE/cv.json
sysbus.cvIn InputFile @$PWD/$LIVE/cv-in.json
start
RESC
echo "log: $LIVE/renode.log"
"$RENODE" --disable-gui -P "$MONITOR" "$LIVE/run.resc" </dev/null >"$LIVE/renode.log" 2>&1 &
RENODE_PID=$!
echo "$RENODE_PID" > "$LIVE/renode.pid"
wait "$RENODE_PID" || true
