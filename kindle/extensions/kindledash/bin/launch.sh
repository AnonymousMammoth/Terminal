#!/bin/sh
# Detaches kindledash.sh cleanly from KUAL via /bin/sh (safe on FAT32 / noexec /mnt/us).
export PATH="/usr/sbin:/usr/bin:/sbin:/bin:$PATH"
DIR="$(cd "$(dirname "$0")/.." && pwd)"
/bin/sh "$DIR/bin/kindledash.sh" </dev/null >>/tmp/kindledash.log 2>&1 &
exit 0
