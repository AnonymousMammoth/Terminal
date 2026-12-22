#!/bin/sh
# Safely stops a running Kindle Wall Dashboard and ensures Kindle framework is running.
export PATH="/usr/sbin:/usr/bin:/sbin:/bin:$PATH"

PID_FILE="/tmp/kindledash.pid"
if [ -f "$PID_FILE" ]; then
  PID="$(cat "$PID_FILE" 2>/dev/null)"
  if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null; then
    kill "$PID" 2>/dev/null || true
    sleep 2
  fi
fi

killall waitforkey 2>/dev/null || true
rmdir /tmp/kindledash_sync.lock 2>/dev/null || true
lipc-set-prop com.lab126.powerd preventScreenSaver 0 2>/dev/null || true

if [ -z "$(pidof cvm 2>/dev/null)" ]; then
  /etc/init.d/framework start >/dev/null 2>&1 || true
else
  eips 0 38 "                                                  "
  eips 1 38 "KindleDash stopped."
fi
exit 0
