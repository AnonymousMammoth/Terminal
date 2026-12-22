#!/bin/sh
# Non-blocking NAS connectivity check run from KUAL menu.
# Writes cleanly to KUAL's reserved bottom status area (rows 38-39) without wiping KUAL or blocking input.
export PATH="/usr/sbin:/usr/bin:/sbin:/bin:$PATH"

BASE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
CFG_TMP="/tmp/kindledash_test_cfg.sh"
if [ -r "$BASE_DIR/config.sh" ]; then
  tr -d '\r' < "$BASE_DIR/config.sh" > "$CFG_TMP" 2>/dev/null
  . "$CFG_TMP"
  rm -f "$CFG_TMP"
fi
: "${NAS_URL:=http://192.168.1.50:8080}"

fetch_quick() {
  _TO="$1"; _OUT="$2"; _URL="$3"
  wget -q -O "$_OUT" "$_URL" 2>/dev/null &
  _WPID=$!
  (
    _N=0
    while [ "$_N" -lt "$_TO" ]; do
      kill -0 "$_WPID" 2>/dev/null || exit 0
      sleep 1
      _N=$((_N + 1))
    done
    kill "$_WPID" 2>/dev/null || true
  ) &
  _TPID=$!
  wait "$_WPID" 2>/dev/null
  _RC=$?
  kill "$_TPID" 2>/dev/null || true
  wait "$_TPID" 2>/dev/null || true
  return "$_RC"
}

eips 0 38 "                                                  "
eips 0 39 "                                                  "
eips 1 38 "Testing NAS: $NAS_URL ..."

WIFI="$(lipc-get-prop com.lab126.wifid cmState 2>/dev/null)"
TMP_H="/tmp/kindledash_health.tmp"
TMP_S="/tmp/kindledash_screens.tmp"

if fetch_quick 5 "$TMP_H" "$NAS_URL/health" && [ "$(tr -d '\r\n' < "$TMP_H")" = "ok" ]; then
  fetch_quick 5 "$TMP_S" "$NAS_URL/api/screens.txt" || true
  SCREENS="$(tr -d '\r' < "$TMP_S" 2>/dev/null | tr '\n' ' ' | sed 's/  */ /g; s/^ //; s/ $//' | cut -c 1-38)"
  eips 0 38 "                                                  "
  eips 0 39 "                                                  "
  eips 1 38 "NAS OK | Wi-Fi: ${WIFI:-unknown}"
  eips 1 39 "Screens: ${SCREENS:-none}"
else
  eips 0 38 "                                                  "
  eips 0 39 "                                                  "
  eips 1 38 "NAS UNREACHABLE (Wi-Fi: ${WIFI:-unknown})"
  eips 1 39 "Check NAS_URL in extensions/kindledash/config.sh"
fi

rm -f "$TMP_H" "$TMP_S"
exit 0
