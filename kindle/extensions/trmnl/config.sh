#!/bin/sh
# ==============================================================================
# Kindle 3 TRMNL Dashboard Configuration
# Edit NAS_URL to match your NAS IP address and port before ejecting the Kindle.
# Note: Screens, Refresh Interval, Auto-Cycle, and Rotation are synced live from
#       your NAS Web UI (http://<nas-ip>:8080) — values below are fallback defaults!
# ==============================================================================

# URL of your NAS Docker container (use plain http:// — Kindle 3 cannot do modern TLS)
NAS_URL="http://192.168.1.50:8080"

# Fallback rotation (overridden automatically by your NAS Web UI Settings):
#   0   = Portrait upright on wall (default, keyboard at bottom)
#   180 = Portrait upside-down (keyboard at top)
#   90  = Landscape with keyboard on the RIGHT
#   270 = Landscape with keyboard on the LEFT
ROTATION=0

# Fallback data sync interval in seconds (overridden by NAS Web UI Settings; 600 = 10 min)
REFRESH_SECONDS=600

# Fallback auto-cycle interval in seconds (0 = manual button switch only; overridden by NAS Web UI)
CYCLE_SECONDS=0

# On automatic periodic updates, force a full anti-ghosting flash every N updates
# (Manual screen switches always do a single clean full flash to avoid cross-screen ghosting)
FULL_FLASH_EVERY=6

# Optional: force a specific starting screen id (e.g. "overview", "calendar", "weather")
# Leave empty to start on the first screen configured on your NAS.
DEFAULT_SCREEN=""

# Network timeout per HTTP request (seconds; allow time for Chromium + CalDAV render)
WGET_TIMEOUT=35
