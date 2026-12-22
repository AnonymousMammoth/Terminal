#!/bin/sh
# ==============================================================================
# Kindle 3 (FW 3.4.x) & Kindle 4 (FW 4.1.4, B023) — Native KindleDash Client
# Pure POSIX /bin/sh — zero extra binaries required on the Kindle.
#
# Physical controls while running (D-pad adapts automatically to Portrait/Landscape):
#   Page Next / Visual Right or Down on D-pad / Space : Next screen (instant)
#   Page Prev / Visual Left or Up on D-pad            : Previous screen (instant)
#   H / G / O / C / W                                 : Jump to All-in-One / Big Glance / Overview / Calendar / Weather
#   A / Menu (Kindle 4)                               : Pause / resume Auto-Cycle mode
#   D-pad Center / R / Enter                          : Force live sync from NAS
#   Home / Back / Q                                   : Exit cleanly back to Kindle UI
# ==============================================================================

export PATH="/usr/sbin:/usr/bin:/sbin:/bin:$PATH"
trap '' HUP

BASE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PID_FILE="/tmp/kindledash.pid"
CACHE_DIR="/tmp/kindledash_cache"
FIFO="/tmp/kindledash_cmd.fifo"
SYNC_LOCK="/tmp/kindledash_sync.lock"
LOG_FILE="/tmp/kindledash.log"
CFG_TMP="/tmp/kindledash_cfg.sh"

# Prevent duplicate instances BEFORE touching logs or files
if [ -f "$PID_FILE" ]; then
  OLD_PID="$(cat "$PID_FILE" 2>/dev/null)"
  if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then
    echo "$(date '+%Y-%m-%d %H:%M:%S') [kindledash] Already running (pid=$OLD_PID); ignoring duplicate launch." >> "$LOG_FILE"
    exit 0
  fi
fi
echo $$ > "$PID_FILE"

: > "$LOG_FILE"

log() {
  echo "$(date '+%Y-%m-%d %H:%M:%S') [kindledash] $*" >> "$LOG_FILE"
}

trim_log() {
  if [ -f "$LOG_FILE" ]; then
    LINES="$(wc -l < "$LOG_FILE" 2>/dev/null | tr -dc '0-9')"
    if [ -n "$LINES" ] && [ "$LINES" -gt 400 ]; then
      tail -n 150 "$LOG_FILE" > "${LOG_FILE}.tmp" 2>/dev/null && mv "${LOG_FILE}.tmp" "$LOG_FILE"
    fi
  fi
}

# Strip any Windows CRLF before sourcing config.sh
if [ -r "$BASE_DIR/config.sh" ]; then
  tr -d '\r' < "$BASE_DIR/config.sh" > "$CFG_TMP" 2>/dev/null
  # shellcheck source=../config.sh
  . "$CFG_TMP"
  rm -f "$CFG_TMP"
fi

: "${NAS_URL:=http://192.168.1.50:8080}"
: "${ROTATION:=0}"
: "${REFRESH_SECONDS:=600}"
: "${CYCLE_SECONDS:=0}"
: "${FULL_FLASH_EVERY:=6}"
: "${WGET_TIMEOUT:=35}"
: "${DEFAULT_SCREEN:=}"

# Pre-flight checks BEFORE stopping framework so we can never lock out the Kindle
WAITFORKEY="$(command -v waitforkey 2>/dev/null || echo /usr/bin/waitforkey)"
if [ ! -x "$WAITFORKEY" ]; then
  log "FATAL: waitforkey binary not found at $WAITFORKEY"
  eips 1 38 "KINDLEDASH Error: waitforkey not found!" 2>/dev/null || true
  rm -f "$PID_FILE"
  exit 1
fi

mkdir -p "$CACHE_DIR"
rm -f "$FIFO"
rmdir "$SYNC_LOCK" 2>/dev/null || true
if ! mkfifo "$FIFO" || [ ! -p "$FIFO" ]; then
  log "FATAL: Could not create FIFO $FIFO"
  eips 1 38 "KINDLEDASH Error: mkfifo failed!" 2>/dev/null || true
  rm -f "$PID_FILE"
  exit 1
fi

TIMER_PID=""
KEY_PID=""
SYNC_PID=""
FRAMEWORK_STOPPED=0
CLEANED=0
RENDER_COUNT=0
HAS_DRAWN_IMAGE=0
SCREENS="home glance overview calendar weather"
SCREEN_COUNT=5
CUR_IDX=1
AUTO_CYCLE_PAUSED=0
SYNC_ELAPSED=0
CYCLE_ELAPSED=0
SYNC_FAIL_STREAK=0
WGET_HAS_S=0
if wget --help 2>&1 | grep -q -- '-S'; then
  WGET_HAS_S=1
fi
ROTATION_FILE="$CACHE_DIR/rotation.active"
echo "$ROTATION" > "${ROTATION_FILE}.tmp" && mv "${ROTATION_FILE}.tmp" "$ROTATION_FILE"

cleanup() {
  [ "$CLEANED" -eq 1 ] && return
  CLEANED=1
  trap - EXIT INT TERM

  log "Cleaning up and restarting Kindle framework..."

  [ -n "$TIMER_PID" ] && kill "$TIMER_PID" 2>/dev/null || true
  [ -n "$KEY_PID" ] && kill "$KEY_PID" 2>/dev/null || true
  [ -n "$SYNC_PID" ] && kill "$SYNC_PID" 2>/dev/null || true

  sleep 1
  killall waitforkey 2>/dev/null || true

  rm -f "$FIFO" "$PID_FILE"
  rmdir "$SYNC_LOCK" 2>/dev/null || true

  lipc-set-prop com.lab126.powerd preventScreenSaver 0 2>/dev/null || true

  if [ "$FRAMEWORK_STOPPED" -eq 1 ]; then
    eips -c 2>/dev/null || true
    eips 2 2 "Returning to Kindle..." 2>/dev/null || true
    /etc/init.d/framework start >/dev/null 2>&1 || true
  fi

  log "Exited cleanly."
}
trap 'exit 0' INT TERM
trap cleanup EXIT

# ------------------------------------------------------------------------------
# BusyBox v1.7.2-compatible HTTP fetcher with watchdog timeout
# ------------------------------------------------------------------------------
fetch_url() {
  _TO="$1"
  _OUT="$2"
  _URL="$3"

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

# Fetch URL while optionally capturing HTTP response headers (X-Screen-Hash) when BusyBox wget supports -S
fetch_url_with_hdr() {
  _TO="$1"
  _OUT="$2"
  _HDR="$3"
  _URL="$4"
  : > "$_HDR"

  if [ "$WGET_HAS_S" -eq 1 ]; then
    wget -S -O "$_OUT" "$_URL" 2>"$_HDR" &
  else
    wget -q -O "$_OUT" "$_URL" 2>/dev/null &
  fi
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

# Verify a downloaded file is a complete, non-corrupt PNG before replacing cached display image
is_valid_png() {
  _F="$1"
  [ -f "$_F" ] || return 1
  _SZ="$(wc -c < "$_F" 2>/dev/null | tr -dc '0-9')"
  [ -n "$_SZ" ] && [ "$_SZ" -ge 512 ] || return 1

  if command -v od >/dev/null 2>&1; then
    _SIG="$(dd if="$_F" bs=8 count=1 2>/dev/null | od -An -tx1 2>/dev/null | tr -dc '0-9a-fA-F')"
    [ "$_SIG" = "89504e470d0a1a0a" ] || return 1
  else
    dd if="$_F" bs=4 count=1 2>/dev/null | grep -q 'PNG' || return 1
  fi

  _TAIL="$(tail -c 16 "$_F" 2>/dev/null)"
  if [ -n "$_TAIL" ]; then
    echo "$_TAIL" | grep -q 'IEND' || return 1
  fi
  return 0
}

# ------------------------------------------------------------------------------
# Kindle 3 hardware helpers (i.MX35 / luigi board)
# ------------------------------------------------------------------------------
read_battery() {
  BAT=""
  CHG="0"

  if [ -x /usr/bin/gasgauge-info ]; then
    BAT="$(/usr/bin/gasgauge-info -s 2>/dev/null | sed -n 's/^[^0-9]*\([0-9][0-9]*\)%.*/\1/p' | head -n 1)"
  fi
  if [ -z "$BAT" ]; then
    BAT="$(lipc-get-prop com.lab126.powerd battLevel 2>/dev/null | tr -dc '0-9')"
  fi

  IS_CHG="$(lipc-get-prop com.lab126.powerd isCharging 2>/dev/null | tr -dc '0-9')"
  if [ "$IS_CHG" = "1" ]; then
    CHG="1"
  elif [ -x /usr/bin/powerd_test ]; then
    PD_OUT="$(/usr/bin/powerd_test -s 2>/dev/null)"
    if [ -z "$BAT" ]; then
      BAT="$(echo "$PD_OUT" | sed -n 's/.*Battery Level:[^0-9]*\([0-9][0-9]*\)%.*/\1/p' | head -n 1)"
    fi
    case "$PD_OUT" in
      *"Charging: Yes"*) CHG="1" ;;
    esac
  fi

  if [ "$CHG" = "0" ] && [ -x /usr/bin/gasgauge-info ]; then
    MA="$(/usr/bin/gasgauge-info -l 2>/dev/null | tr -d ' \r\n')"
    case "$MA" in
      -*) CHG="0" ;;
      [1-9]*) CHG="1" ;;
    esac
  fi

  if [ "$CHG" = "0" ] && [ -r /sys/devices/system/luigi_battery/luigi_battery0/battery_current ]; then
    CURR="$(cat /sys/devices/system/luigi_battery/luigi_battery0/battery_current 2>/dev/null)"
    case "$CURR" in
      -*) CHG="0" ;;
      [1-9]*) CHG="1" ;;
    esac
  fi

  # Kindle 4 (yoshi board) sysfs battery fallbacks
  if [ -z "$BAT" ] && [ -r /sys/devices/system/yoshi_battery/yoshi_battery0/battery_capacity ]; then
    BAT="$(cat /sys/devices/system/yoshi_battery/yoshi_battery0/battery_capacity 2>/dev/null | tr -dc '0-9')"
  fi
  if [ "$CHG" = "0" ] && [ -r /sys/devices/system/yoshi_battery/yoshi_battery0/battery_current ]; then
    CURR="$(cat /sys/devices/system/yoshi_battery/yoshi_battery0/battery_current 2>/dev/null)"
    case "$CURR" in
      -*) CHG="0" ;;
      [1-9]*) CHG="1" ;;
    esac
  fi
}

ensure_wifi() {
  STATE="$(lipc-get-prop com.lab126.wifid cmState 2>/dev/null)"
  if [ "$STATE" != "CONNECTED" ]; then
    log "Wi-Fi state is '$STATE'; re-enabling wireless..."
    lipc-set-prop com.lab126.cmd wirelessEnable 1 2>/dev/null || true
    lipc-set-prop com.lab126.wifid enable 1 2>/dev/null || true
    TRIES=0
    while [ "$TRIES" -lt 15 ]; do
      sleep 1
      STATE="$(lipc-get-prop com.lab126.wifid cmState 2>/dev/null)"
      [ "$STATE" = "CONNECTED" ] && break
      TRIES=$((TRIES + 1))
    done
    log "Wi-Fi state after wait: '$STATE'"
  fi
}

count_words() {
  # shellcheck disable=SC2086
  set -- $1
  echo $#
}

get_screen_at() {
  LIST="$1"
  TARGET="$2"
  I=1
  for ITEM in $LIST; do
    if [ "$I" -eq "$TARGET" ]; then
      echo "$ITEM"
      return 0
    fi
    I=$((I + 1))
  done
  for ITEM in $LIST; do
    echo "$ITEM"
    return 0
  done
}

find_screen_index() {
  LIST="$1"
  WANT="$2"
  I=1
  for ITEM in $LIST; do
    if [ "$ITEM" = "$WANT" ]; then
      echo "$I"
      return 0
    fi
    I=$((I + 1))
  done
  echo "0"
}

# Reloads dynamic settings pushed from NAS Web UI.
# Sets SETTINGS_FORCE_REDRAW=1 if the active screen was removed or rotation changed.
reload_settings_from_cache() {
  SETTINGS_FORCE_REDRAW=0
  [ -r "$CACHE_DIR/settings.active" ] || return 0

  OLD_SID="$(get_screen_at "$SCREENS" "$CUR_IDX")"
  OLD_COUNT="$SCREEN_COUNT"
  OLD_ROT="$ROTATION"
  OLD_CYCLE="$CYCLE_SECONDS"

  while IFS='=' read -r K V || [ -n "$K" ]; do
    case "$K" in
      screens)
        CLEAN_V="$(echo "$V" | tr -cd 'a-zA-Z0-9 _-' | sed 's/  */ /g; s/^ //; s/ $//')"
        if [ -n "$CLEAN_V" ]; then
          CNT="$(count_words "$CLEAN_V")"
          if [ "$CNT" -ge 1 ]; then
            SCREENS="$CLEAN_V"
            SCREEN_COUNT="$CNT"
            if [ "$OLD_COUNT" -eq 1 ] && [ "$CNT" -gt 1 ]; then
              SETTINGS_FORCE_REDRAW=1
            elif [ "$OLD_COUNT" -gt 1 ] && [ "$CNT" -eq 1 ]; then
              SETTINGS_FORCE_REDRAW=1
            fi
            MAPPED="$(find_screen_index "$SCREENS" "$OLD_SID")"
            if [ "$MAPPED" -gt 0 ]; then
              CUR_IDX="$MAPPED"
            else
              CUR_IDX=1
              SETTINGS_FORCE_REDRAW=1
            fi
          fi
        fi
        ;;
      refresh_seconds)
        case "$V" in
          ''|*[!0-9]*) ;;
          *) [ "$V" -ge 60 ] && REFRESH_SECONDS="$V" ;;
        esac
        ;;
      cycle_seconds)
        case "$V" in
          ''|*[!0-9]*) ;;
          *)
            if [ "$V" != "$OLD_CYCLE" ]; then
              CYCLE_SECONDS="$V"
              CYCLE_ELAPSED=0
              AUTO_CYCLE_PAUSED=0
            fi
            ;;
        esac
        ;;
      rotation)
        case "$V" in
          0|90|180|270)
            if [ "$V" != "$OLD_ROT" ]; then
              ROTATION="$V"
              echo "$ROTATION" > "${ROTATION_FILE}.tmp" && mv "${ROTATION_FILE}.tmp" "$ROTATION_FILE"
              SETTINGS_FORCE_REDRAW=1
            fi
            ;;
        esac
        ;;
    esac
  done < "$CACHE_DIR/settings.active"
}

# Runs asynchronously in a background subshell so physical buttons NEVER freeze
# during slow or unreachable NAS network requests.
start_async_sync() {
  FORCE="$1"

  if ! mkdir "$SYNC_LOCK" 2>/dev/null; then
    log "Sync already in progress; skipping overlapping trigger."
    return 0
  fi

  (
    trap 'rmdir "$SYNC_LOCK" 2>/dev/null || true; exit 0' TERM INT
    trap 'rmdir "$SYNC_LOCK" 2>/dev/null || true' EXIT

    ensure_wifi

    # Fast 4-second health probe so an offline NAS fails fast
    HEALTH_TMP="$CACHE_DIR/health.tmp"
    if ! fetch_url 4 "$HEALTH_TMP" "$NAS_URL/health"; then
      rm -f "$HEALTH_TMP"
      log "NAS unreachable at $NAS_URL/health"
      : > "$CACHE_DIR/updated.ids"
      echo "SYNC_DONE $FORCE 1" >&3
      exit 0
    fi
    rm -f "$HEALTH_TMP"

    # Fetch dynamic settings atomically from NAS Web UI
    CUR_LIST="$SCREENS"
    TMP_SET="$CACHE_DIR/settings.tmp"
    if fetch_url "$WGET_TIMEOUT" "$TMP_SET" "$NAS_URL/api/kindle-settings.txt" && grep -q '^screens=' "$TMP_SET" 2>/dev/null; then
      tr -d '\r' < "$TMP_SET" > "$CACHE_DIR/settings.active.tmp" && mv "$CACHE_DIR/settings.active.tmp" "$CACHE_DIR/settings.active"
      PARSED_SCREENS="$(sed -n 's/^screens=//p' "$CACHE_DIR/settings.active" | head -n 1 | tr -cd 'a-zA-Z0-9 _-' | sed 's/  */ /g; s/^ //; s/ $//')"
      [ -n "$PARSED_SCREENS" ] && CUR_LIST="$PARSED_SCREENS"
      log "Synced NAS settings (screens='$CUR_LIST')"
    fi
    rm -f "$TMP_SET"

    read_battery
    BASE_QS="battery=${BAT}&charging=${CHG}"
    PNG_QS="$BASE_QS"
    [ "$FORCE" = "1" ] && PNG_QS="${BASE_QS}&force=1"

    UPDATED_TMP="$CACHE_DIR/updated.ids.tmp"
    : > "$UPDATED_TMP"
    HAD_ERROR=0

    for SID in $CUR_LIST; do
      PNG_PATH="$CACHE_DIR/${SID}.png"
      TMP_PNG="$CACHE_DIR/${SID}.png.tmp"
      HDR_TMP="$CACHE_DIR/${SID}.hdr.tmp"
      SHA_PATH="$CACHE_DIR/${SID}.sha"
      TMP_SHA="$CACHE_DIR/${SID}.sha.tmp"

      NEW_SHA=""
      if [ "$FORCE" != "1" ] && [ -f "$PNG_PATH" ] && [ -f "$SHA_PATH" ]; then
        if fetch_url "$WGET_TIMEOUT" "$TMP_SHA" "$NAS_URL/screen/${SID}.sha?${BASE_QS}"; then
          NEW_SHA="$(tr -d '\r\n' < "$TMP_SHA")"
          OLD_SHA="$(tr -d '\r\n' < "$SHA_PATH")"
          rm -f "$TMP_SHA"
          if [ -n "$NEW_SHA" ] && [ "$NEW_SHA" = "$OLD_SHA" ]; then
            continue
          fi
        else
          rm -f "$TMP_SHA"
          HAD_ERROR=1
        fi
      fi

      if fetch_url_with_hdr "$WGET_TIMEOUT" "$TMP_PNG" "$HDR_TMP" "$NAS_URL/screen/${SID}.png?${PNG_QS}"; then
        if is_valid_png "$TMP_PNG"; then
          HDR_SHA="$(sed -n 's/^[[:space:]]*[Xx]-[Ss]creen-[Hh]ash:[[:space:]]*\([0-9a-fA-F]*\).*/\1/p' "$HDR_TMP" 2>/dev/null | tail -n 1)"
          rm -f "$HDR_TMP"
          CHANGED=1
          if [ -f "$PNG_PATH" ] && command -v cmp >/dev/null 2>&1 && cmp -s "$TMP_PNG" "$PNG_PATH" 2>/dev/null; then
            CHANGED=0
          fi

          if [ "$CHANGED" -eq 1 ]; then
            mv "$TMP_PNG" "$PNG_PATH"
            echo "$SID" >> "$UPDATED_TMP"
            log "Updated screen '$SID'"
          else
            rm -f "$TMP_PNG"
          fi

          FINAL_SHA="$HDR_SHA"
          [ -z "$FINAL_SHA" ] && FINAL_SHA="$NEW_SHA"
          if [ -n "$FINAL_SHA" ]; then
            echo "$FINAL_SHA" > "$TMP_SHA" && mv "$TMP_SHA" "$SHA_PATH"
          else
            if fetch_url "$WGET_TIMEOUT" "$TMP_SHA" "$NAS_URL/screen/${SID}.sha?${BASE_QS}" && [ -s "$TMP_SHA" ]; then
              mv "$TMP_SHA" "$SHA_PATH"
            else
              rm -f "$TMP_SHA"
            fi
          fi
        else
          rm -f "$TMP_PNG" "$HDR_TMP"
          HAD_ERROR=1
          log "Rejected invalid or truncated PNG for '$SID' (keeping previous cache)"
        fi
      else
        rm -f "$TMP_PNG" "$HDR_TMP"
        HAD_ERROR=1
        log "Failed downloading '$SID' from $NAS_URL"
      fi
    done

    mv "$UPDATED_TMP" "$CACHE_DIR/updated.ids"
    trim_log
    echo "SYNC_DONE $FORCE $HAD_ERROR" >&3
  ) &
  SYNC_PID=$!
}

draw_current_screen() {
  FORCE_FULL="$1"
  SID="$(get_screen_at "$SCREENS" "$CUR_IDX")"
  PNG_PATH="$CACHE_DIR/${SID}.png"

  if [ ! -f "$PNG_PATH" ]; then
    HAS_DRAWN_IMAGE=0
    eips -c
    eips 2 2 "KindleDash - Connecting to NAS..."
    eips 2 4 "URL: $NAS_URL"
    eips 2 6 "Press R to retry, or Home to exit."
    return 1
  fi

  RENDER_COUNT=$((RENDER_COUNT + 1))
  DO_FULL=0
  if [ "$FORCE_FULL" = "1" ] || [ "$HAS_DRAWN_IMAGE" -eq 0 ] || [ "$FULL_FLASH_EVERY" -le 0 ]; then
    DO_FULL=1
  elif [ $((RENDER_COUNT % FULL_FLASH_EVERY)) -eq 0 ]; then
    DO_FULL=1
  fi

  DRAW_OK=0
  if [ "$DO_FULL" -eq 1 ]; then
    if eips -f -g "$PNG_PATH" 2>/dev/null; then
      DRAW_OK=1
    elif eips -c 2>/dev/null && eips -g "$PNG_PATH" 2>/dev/null; then
      DRAW_OK=1
    fi
  else
    if eips -g "$PNG_PATH" 2>/dev/null; then
      DRAW_OK=1
    fi
  fi

  if [ "$DRAW_OK" -eq 1 ]; then
    HAS_DRAWN_IMAGE=1
    log "Rendered '$SID' (idx=$CUR_IDX/$SCREEN_COUNT full=$DO_FULL)"
  else
    log "ERROR: eips failed to draw '$PNG_PATH'"
    eips 1 0 "KINDLEDASH: Display error (press R to retry)" 2>/dev/null || true
    return 1
  fi
}

# ------------------------------------------------------------------------------
# Startup sequence
# ------------------------------------------------------------------------------
log "Starting Kindle Wall Dashboard (NAS=$NAS_URL, rot=$ROTATION, refresh=${REFRESH_SECONDS}s, cycle=${CYCLE_SECONDS}s)"

sleep 3

lipc-set-prop com.lab126.powerd preventScreenSaver 1 2>/dev/null || true

FRAMEWORK_STOPPED=1
/etc/init.d/framework stop >/dev/null 2>&1 || true
log "Stopped Kindle framework"

eips -c
eips 2 2 "Starting KindleDash..."
eips 2 4 "NAS: $NAS_URL"
eips 2 6 "Press HOME anytime to return to Kindle."

exec 3<>"$FIFO"

# Producer 1: Hardware button listener (started BEFORE initial sync so EXIT always works!)
(
  WF_PID=""
  TMP_EV="/tmp/kindledash_ev.$$"
  trap '[ -n "$WF_PID" ] && kill "$WF_PID" 2>/dev/null; rm -f "$TMP_EV"; exit 0' TERM INT

  while true; do
    "$WAITFORKEY" > "$TMP_EV" 2>/dev/null &
    WF_PID=$!
    wait "$WF_PID" 2>/dev/null || { rm -f "$TMP_EV"; sleep 1; continue; }
    WF_PID=""

    EV="$(cat "$TMP_EV" 2>/dev/null)"
    rm -f "$TMP_EV"
    # shellcheck disable=SC2086
    set -- $EV
    CODE="$1"
    STATE="$2"
    [ "$STATE" = "1" ] || continue

    CUR_ROT="$(cat "$ROTATION_FILE" 2>/dev/null)"
    : "${CUR_ROT:=$ROTATION}"

    # Orientation-aware D-pad mapping (matching rotateGrayscale):
    #   ROTATION=0   (portrait upright):
    #     106(Right)/108(Down)=NEXT, 105(Left)/103(Up)=PREV
    #   ROTATION=180 (portrait upside-down):
    #     105(Left)/103(Up)=NEXT, 106(Right)/108(Down)=PREV
    #   ROTATION=90  (landscape, keyboard RIGHT, device turned CCW):
    #     108(Down)=Visual Right(NEXT), 105(Left)=Visual Down(NEXT),
    #     103(Up)=Visual Left(PREV),   106(Right)=Visual Up(PREV)
    #   ROTATION=270 (landscape, keyboard LEFT, device turned CW):
    #     103(Up)=Visual Right(NEXT),  106(Right)=Visual Down(NEXT),
    #     108(Down)=Visual Left(PREV), 105(Left)=Visual Up(PREV)
    case "$CODE" in
      191|104|57) echo "NEXT" >&3 ;; # Page Next buttons + Space
      109|193)    echo "PREV" >&3 ;; # Page Prev buttons
      103)
        if [ "$CUR_ROT" = "270" ] || [ "$CUR_ROT" = "180" ]; then echo "NEXT" >&3; else echo "PREV" >&3; fi ;;
      108)
        if [ "$CUR_ROT" = "270" ] || [ "$CUR_ROT" = "180" ]; then echo "PREV" >&3; else echo "NEXT" >&3; fi ;;
      106)
        if [ "$CUR_ROT" = "90" ] || [ "$CUR_ROT" = "180" ]; then echo "PREV" >&3; else echo "NEXT" >&3; fi ;;
      105)
        if [ "$CUR_ROT" = "90" ] || [ "$CUR_ROT" = "180" ]; then echo "NEXT" >&3; else echo "PREV" >&3; fi ;;
      194|19|28)  echo "REFRESH" >&3 ;;       # D-pad Center, R, Enter
      30|139)     echo "TOGGLE_CYCLE" >&3 ;;  # A (K3) / Menu (K4) — pause/resume Auto-Cycle
      46)         echo "JUMP calendar" >&3 ;; # C
      17)         echo "JUMP weather" >&3 ;;  # W
      24)         echo "JUMP overview" >&3 ;; # O
      35)         echo "JUMP home" >&3 ;;     # H
      34)         echo "JUMP glance" >&3 ;;   # G
      102|158|16) echo "EXIT" >&3; break ;;   # Home, Back, Q
    esac
  done
) &
KEY_PID=$!

# Producer 2: Single 60-second heartbeat drives BOTH periodic NAS sync and optional Auto-Cycle
(
  SPID=""
  trap '[ -n "$SPID" ] && kill "$SPID" 2>/dev/null; exit 0' TERM INT
  while true; do
    sleep 60 &
    SPID=$!
    wait "$SPID" 2>/dev/null || exit 0
    SPID=""
    echo "MINUTE_TICK" >&3
  done
) &
TIMER_PID=$!

FIRST_BOOT=1
start_async_sync 1

while IFS= read -r CMD <&3; do
  case "$CMD" in
    NEXT)
      [ "$SCREEN_COUNT" -le 1 ] && continue
      CYCLE_ELAPSED=0
      CUR_IDX=$((CUR_IDX + 1))
      [ "$CUR_IDX" -gt "$SCREEN_COUNT" ] && CUR_IDX=1
      draw_current_screen 1
      ;;
    PREV)
      [ "$SCREEN_COUNT" -le 1 ] && continue
      CYCLE_ELAPSED=0
      CUR_IDX=$((CUR_IDX - 1))
      [ "$CUR_IDX" -lt 1 ] && CUR_IDX="$SCREEN_COUNT"
      draw_current_screen 1
      ;;
    JUMP\ *)
      WANT_ID="${CMD#JUMP }"
      NEW_IDX="$(find_screen_index "$SCREENS" "$WANT_ID")"
      if [ "$NEW_IDX" -gt 0 ]; then
        CYCLE_ELAPSED=0
        CUR_IDX="$NEW_IDX"
        draw_current_screen 1
      fi
      ;;
    TOGGLE_CYCLE)
      # Only toggle when Auto-Cycle is enabled from NAS settings
      if [ "$CYCLE_SECONDS" -gt 0 ]; then
        CYCLE_ELAPSED=0
        if [ "$AUTO_CYCLE_PAUSED" -eq 0 ]; then
          AUTO_CYCLE_PAUSED=1
          log "Auto-cycle paused by user (press A again to resume)"
        else
          AUTO_CYCLE_PAUSED=0
          log "Auto-cycle resumed by user"
        fi
      fi
      ;;
    REFRESH)
      SYNC_ELAPSED=0
      start_async_sync 1
      ;;
    MINUTE_TICK)
      # Advance Auto-Cycle BEFORE launching sync so sync checks the newly active screen
      if [ "$CYCLE_SECONDS" -gt 0 ] && [ "$AUTO_CYCLE_PAUSED" -eq 0 ] && [ "$SCREEN_COUNT" -gt 1 ]; then
        CYCLE_ELAPSED=$((CYCLE_ELAPSED + 60))
        if [ "$CYCLE_ELAPSED" -ge "$CYCLE_SECONDS" ]; then
          CYCLE_ELAPSED=0
          CUR_IDX=$((CUR_IDX + 1))
          [ "$CUR_IDX" -gt "$SCREEN_COUNT" ] && CUR_IDX=1
          draw_current_screen 1
        fi
      fi

      SYNC_ELAPSED=$((SYNC_ELAPSED + 60))
      if [ "$SYNC_ELAPSED" -ge "$REFRESH_SECONDS" ]; then
        SYNC_ELAPSED=0
        start_async_sync 0
      fi
      ;;
    SYNC_DONE\ *)
      if [ -n "$SYNC_PID" ]; then
        wait "$SYNC_PID" 2>/dev/null || true
        SYNC_PID=""
      fi
      # shellcheck disable=SC2086
      set -- $CMD
      WAS_FORCE="$2"
      HAD_ERROR="${3:-0}"
      if [ "$HAD_ERROR" = "1" ]; then
        SYNC_FAIL_STREAK=$((SYNC_FAIL_STREAK + 1))
      else
        SYNC_FAIL_STREAK=0
      fi
      reload_settings_from_cache

      ACTIVE_SID="$(get_screen_at "$SCREENS" "$CUR_IDX")"
      ACTIVE_UPDATED=0
      if [ -r "$CACHE_DIR/updated.ids" ] && grep -qx "$ACTIVE_SID" "$CACHE_DIR/updated.ids" 2>/dev/null; then
        ACTIVE_UPDATED=1
      fi

      if [ "$FIRST_BOOT" -eq 1 ]; then
        FIRST_BOOT=0
        if [ -n "$DEFAULT_SCREEN" ]; then
          FOUND_IDX="$(find_screen_index "$SCREENS" "$DEFAULT_SCREEN")"
          [ "$FOUND_IDX" -gt 0 ] && CUR_IDX="$FOUND_IDX"
        fi
        draw_current_screen 1
      elif [ "$SETTINGS_FORCE_REDRAW" -eq 1 ] || [ "$WAS_FORCE" = "1" ] || [ "$HAS_DRAWN_IMAGE" -eq 0 ]; then
        draw_current_screen 1
      elif [ "$ACTIVE_UPDATED" -eq 1 ]; then
        draw_current_screen 0
      fi

      if [ "$HAD_ERROR" = "1" ] && [ "$HAS_DRAWN_IMAGE" -eq 1 ]; then
        if [ "$WAS_FORCE" = "1" ] || [ "$SYNC_FAIL_STREAK" -ge 2 ]; then
          eips 1 0 "KINDLEDASH SYNC ERR - STALE (Press R)" 2>/dev/null || true
        fi
      fi
      ;;
    EXIT)
      break
      ;;
  esac
done

exec 3>&-
exit 0
