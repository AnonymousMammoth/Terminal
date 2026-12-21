#!/bin/sh
# Detaches trmnl.sh cleanly from KUAL via /bin/sh (safe on FAT32 / noexec /mnt/us).
export PATH="/usr/sbin:/usr/bin:/sbin:/bin:$PATH"
DIR="$(cd "$(dirname "$0")/.." && pwd)"
/bin/sh "$DIR/bin/trmnl.sh" </dev/null >>/tmp/trmnl.log 2>&1 &
exit 0
