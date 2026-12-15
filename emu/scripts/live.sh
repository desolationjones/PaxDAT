#!/bin/sh
# Run the emulator continuously and show both screens live in a browser.
# usage: emu/scripts/live.sh [port=8090]
# Then open http://localhost:<port>/ (VS Code forwards the port from the dev container).
# Uses a fresh copy of re-work/card.img each run. Ctrl-C stops both processes.
set -eu
cd "$(dirname "$0")/../.."
PORT=${1:-8090}
RENODE=${RENODE:-re-work/tools/renode/renode}
LIVE=re-work/live
mkdir -p "$LIVE"
rm -f "$LIVE/input.jsonl" "$LIVE/leds.json"
cp --sparse=always re-work/card.img re-work/card-run.img

node emu/live/serve.mjs "$LIVE" "$PORT" &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT INT TERM
echo "screens: http://localhost:$PORT/"

# No --console: the monitor would quit at end of input. Errors only, to keep the log small.
cat > "$LIVE/run.resc" <<RESC
include @emu/scripts/hapax_h7.resc
logLevel 3
sysbus.spi1.oled LiveFramePath @$PWD/$LIVE/frame.pgm
sysbus.panelInput MapFile @$PWD/emu/live/panel-map.json
sysbus.panelInput InputFile @$PWD/$LIVE/input.jsonl
sysbus.spi4.leds LedStatePath @$PWD/$LIVE/leds.json
start
RESC
echo "log: $LIVE/renode.log"
"$RENODE" --disable-gui "$LIVE/run.resc" </dev/null >"$LIVE/renode.log" 2>&1
