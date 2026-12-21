#!/bin/sh
set -e

# When started as root (default Docker behavior), fix bind-mount permissions on /app/data
# (solves EACCES on Synology / UGREEN / Unraid / Linux NAS) and drop to PUID:PGID.
if [ "$(id -u)" -eq 0 ]; then
  PUID="${PUID:-1000}"
  PGID="${PGID:-1000}"

  mkdir -p /app/data /tmp/kindle-trmnl /tmp/xdg-config /tmp/xdg-cache
  chown -R "${PUID}:${PGID}" /app/data /tmp/kindle-trmnl /tmp/xdg-config /tmp/xdg-cache 2>/dev/null || true

  exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups -- "$@"
fi

exec "$@"
