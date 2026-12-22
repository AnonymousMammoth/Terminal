#!/bin/sh
# Standalone Kindle 3 hardware button keycode tester (detaches cleanly from KUAL).
# Stops framework while running, auto-exits on HOME (102) or after 60 seconds safety timeout.
export PATH="/usr/sbin:/usr/bin:/sbin:/bin:$PATH"

if [ "$1" != "--run" ]; then
  DIR="$(cd "$(dirname "$0")" && pwd)"
  /bin/sh "$DIR/keytest.sh" --run </dev/null >/dev/null 2>&1 &
  exit 0
fi

trap '' HUP

WAITFORKEY="$(command -v waitforkey 2>/dev/null || echo /usr/bin/waitforkey)"
if [ ! -x "$WAITFORKEY" ]; then
  eips 1 38 "Keytest error: waitforkey not found." 2>/dev/null || true
  exit 1
fi

sleep 3
/etc/init.d/framework stop >/dev/null 2>&1 || true

CLEANED=0
TIMEOUT_PID=""
WF_PID=""
TMP_EV="/tmp/kindledash_keytest.$$"

cleanup() {
  [ "$CLEANED" -eq 1 ] && return
  CLEANED=1
  trap - EXIT INT TERM
  [ -n "$TIMEOUT_PID" ] && kill "$TIMEOUT_PID" 2>/dev/null || true
  [ -n "$WF_PID" ] && kill "$WF_PID" 2>/dev/null || true
  rm -f "$TMP_EV"
  killall waitforkey 2>/dev/null || true
  eips -c 2>/dev/null || true
  eips 2 2 "Returning to Kindle..." 2>/dev/null || true
  /etc/init.d/framework start >/dev/null 2>&1 || true
}
trap 'exit 0' INT TERM
trap cleanup EXIT

# 60-second safety timeout (uses interruptible sleep so early exit cleans up cleanly)
(
  SPID=""
  trap '[ -n "$SPID" ] && kill "$SPID" 2>/dev/null; exit 0' TERM INT
  sleep 60 &
  SPID=$!
  wait "$SPID" 2>/dev/null || exit 0
  kill $$ 2>/dev/null || true
) &
TIMEOUT_PID=$!

eips -c
eips 2 2 "Kindle 3 Button Keycode Tester"
eips 2 4 "Press any button to see its keycode."
eips 2 6 "Press HOME (102) to exit (auto-exits in 60s)."

ROW=9
while true; do
  # Background waitforkey + wait so trapped SIGTERM from 60s timeout fires immediately
  "$WAITFORKEY" > "$TMP_EV" 2>/dev/null &
  WF_PID=$!
  wait "$WF_PID" 2>/dev/null || break
  WF_PID=""

  EV="$(cat "$TMP_EV" 2>/dev/null)"
  rm -f "$TMP_EV"
  # shellcheck disable=SC2086
  set -- $EV
  CODE="$1"
  STATE="$2"
  [ "$STATE" = "1" ] || continue
  eips 2 "$ROW" "Keycode pressed: $CODE          "
  ROW=$((ROW + 1))
  [ "$ROW" -gt 34 ] && ROW=9
  [ "$CODE" = "102" ] && break
done
exit 0
