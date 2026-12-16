#!/bin/sh
# Stop the emulator started by live.sh cleanly: send "quit" to Renode's monitor so the
# SD-card image is flushed and closed, then wait for the process to exit.
# usage: emu/scripts/live-stop.sh [--no-wait]
set -eu
cd "$(dirname "$0")/../.."
MONITOR=${MONITOR_PORT:-1234}
PIDFILE=re-work/live/renode.pid

node -e '
const s = require("net").connect(Number(process.argv[1]), "127.0.0.1", () => s.end("quit\n"));
s.on("error", (e) => { console.error("monitor not reachable:", e.message); process.exit(1); });
s.on("close", () => process.exit(0));
s.resume();
' "$MONITOR"

[ "${1:-}" = "--no-wait" ] && exit 0
if [ -f "$PIDFILE" ]; then
  PID=$(cat "$PIDFILE")
  for _ in $(seq 1 100); do
    kill -0 "$PID" 2>/dev/null || { echo "emulator stopped"; exit 0; }
    sleep 0.1
  done
  echo "emulator still running after 10 s (pid $PID)" >&2
  exit 1
fi
