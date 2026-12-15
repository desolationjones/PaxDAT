#!/bin/sh
# Run the H7 for a given emulated time and report where it ended up.
# usage: emu/scripts/probe.sh [seconds=0.2]
# Needs RENODE (default re-work/tools/renode/renode) and the carved app image.
set -eu
cd "$(dirname "$0")/../.."
T=${1:-0.2}
RENODE=${RENODE:-re-work/tools/renode/renode}
OUT=${OUT:-$(mktemp -d)}
cat > "$OUT/run.resc" <<RESC
logFile @$OUT/h7.log true
include @emu/scripts/hapax_h7.resc
emulation RunFor "$T"
cpu PC
cpu SP
cpu LR
RESC
# The default exception handler is a single `b .` (DebugMonitor, i.e. a BKPT assertion).
echo quit >> "$OUT/run.resc"
timeout ${TIMEOUT:-900} "$RENODE" --disable-gui --console "$OUT/run.resc" </dev/null > "$OUT/out.txt" 2>&1 || true
set -- $(grep -aE '^0x' "$OUT/out.txt" | tr '\n' ' ')
echo "PC=$1 SP=$2 LR=$3"
if [ "$1" = "0x80f4cc0" ]; then
  python3 - "$2" "$OUT" "$RENODE" <<'PY'
import subprocess, sys, re
sp, out, renode = int(sys.argv[1], 16), sys.argv[2], sys.argv[3]
with open(f"{out}/run.resc") as f: base = f.read().replace("quit\n", "")
with open(f"{out}/frame.resc", "w") as f:
    f.write(base + "".join(f"sysbus ReadDoubleWord {hex(sp + 4*i)}\n" for i in range(8)) + "quit\n")
txt = subprocess.run([renode, "--disable-gui", "--console", f"{out}/frame.resc"], capture_output=True, text=True).stdout
w = re.findall(r"^0x[0-9A-Fa-f]+", txt, re.M)[2:]
names = "r0 r1 r2 r3 r12 lr pc xpsr".split()
print("BKPT/fault frame:", " ".join(f"{n}={v}" for n, v in zip(names, w)))
PY
fi
echo "--- warnings (deduplicated, GPIO OTYPER noise removed)"
grep -a 'WARNING\|ERROR' "$OUT/h7.log" | grep -v 'gpioPort.*Tags: OT' | cut -c17- | sed 's/value 0x[0-9A-F]*/value …/' | sort | uniq -c | sort -rn | head -${N:-25}
echo "(log: $OUT/h7.log)"
