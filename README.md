# Kindle Wall Dashboard

Turn an old **Kindle 3 Keyboard** (3rd Generation) or **Kindle 4** (4th Generation) into a crisp e-ink desk or wall dashboard powered by a lightweight **Docker container on your NAS**.

## Features

- **NAS Web Studio & Live Settings UI (`http://<your-nas-ip>:8080`)**: Preview every screen inside a simulated Kindle 3 bezel, search your city for weather, connect & pick your iCloud calendars, add `.ics` feeds, reorder screens, and switch between **Manual Button Switching** and **Auto-Cycle** right from your browser—no manual JSON editing needed.
- **All-in-One Wall Hub (`home`) & Dedicated Screens**: Includes a flagship **All-in-One** screen designed to act as your single permanent wall dashboard (live weather + 12h temp/rain sparkline + 4-day outlook + Today's schedule + Mini Month Calendar(s) + Coming Up over the next N days), alongside dedicated **Daily Overview**, **iCloud Calendar**, and **Local Weather** views—plus a 1-click **1-Page Mode** toggle in Display settings.
- **Portrait & Landscape Modes**: Bespoke **Portrait (`600×800`)** wall-mount layouts and **Landscape (`800×600`)** desk-stand layouts for every screen—switchable in one click from the NAS Web Studio, with automatic D-pad orientation mapping on the Kindle.
- **Authentic E-Ink Aesthetic**: High-contrast screens rendered by headless Chromium and converted to strict **600×800 8-bit grayscale (Color-Type-0, non-interlaced)** PNGs ready for Kindle's built-in `eips -g`.
- **Flexible Switching (Manual or Auto-Cycle)**:
  - **Manual mode (default)**: Stays on whichever screen you choose and flips instantly (<0.5s from local cache) when you press the Kindle's physical page-turn buttons, D-pad, or hotkeys (`H`, `O`, `C`, `W`).
  - **Auto-Cycle mode (optional)**: Toggleable in the NAS Web UI (rotate every 2, 5, 10, 15, or 30 minutes)—and physical buttons still work anytime (press `A` on the Kindle to pause/resume cycling).
- **Private iCloud Calendar (CalDAV + `.ics`) + England Bank Holidays**: Connects directly to `caldav.icloud.com` using an Apple App-Specific Password (keeping your calendars private), with full RFC 5545 `RRULE` recurrence, `EXDATE`, `RECURRENCE-ID`, multi-day all-day events, timezone support, public `webcal://`/`.ics` feeds, and an optional **England & Wales Bank Holidays (2026–2027+)** toggle synced from GOV.UK.
- **Zero-Key Local Weather**: Powered by [Open-Meteo](https://open-meteo.com/) (free, no API key) with built-in city search, current conditions, 18-hour temperature + rain chart, and 5-day forecast.
- **Zero Native npm Dependencies**: Pure Node.js + Debian Chromium in Docker—builds cleanly on UGREEN UGOS Pro, Synology (x86_64), QNAP, Unraid, TrueNAS, macOS, and Raspberry Pi (ARM64).
- **Extensible Plugin System**: Drop a new file into `src/screens/` and register it in `src/screens/index.js`—the Kindle discovers new screens automatically with zero Kindle-side updates.

---

## Quick Start (Preview on Your Mac / PC First)

Test the entire server & Web Settings Studio locally in Demo Mode (requires Node.js 20+ and Chrome/Chromium):

```bash
npm run dev
```

*(Run `npm start` instead of `npm run dev` if you want to toggle Demo Mode off and test live Weather / iCloud directly from the Web UI.)*

Open **http://localhost:8080** in your browser. Run the automated test suite anytime with:

```bash
npm test
```

---

## Part 1: Deploy to Your NAS (Docker Compose)

### 1. Copy or Clone the Repo to Your NAS

Clone or copy this folder onto your NAS (e.g., `/volume1/docker/kindle-dash` on UGREEN / Synology, or `/mnt/user/appdata/kindle-dash` on Unraid):

```bash
git clone https://github.com/AnonymousMammoth/Terminal.git kindle-dash
cd kindle-dash
```

### 2. Build & Start the Container

```bash
docker compose up -d --build
```

> **UGREEN NAS / Synology Container Manager tip:** You can also create a new **Compose Project** in your NAS Docker app pointing at this folder—it uses `docker-compose.yml` directly and mounts `./data:/app/data` so your settings persist across rebuilds.

### 3. Configure Everything in the Browser UI

Open **http://`<your-nas-ip>`:8080** in your browser:

1. **Weather tab**: Type your town/city, click **Search**, click your location (auto-fills latitude, longitude, and timezone), choose Metric/Imperial.
2. **Calendar tab**:
   - Create an Apple App-Specific Password at [account.apple.com](https://account.apple.com) → **Sign-In & Security** → **App-Specific Passwords**.
   - Enter your Apple ID email + App-Specific Password and click **Test iCloud & Load Calendars** to pick which calendars to display (or add public `webcal://`/`.ics` feeds).
3. **Display tab**: Choose **Portrait (`600×800`, upright wall mount)** or **Landscape (`800×600`, keyboard left or right)**, pick **Manual** or **Auto-Cycle (every N min)**, enable/reorder screens (e.g. just `Calendar` + `Weather`, or include `Daily Overview`), and turn off **Demo Mode** if enabled.
4. Click **Save & Refresh** — your settings are written to `data/config.json` on your NAS (which is `.gitignore`d and never committed to Git) and synced automatically to your Kindle 3.

> **Security note:**
> - **Public Git repo safety:** `data/*` (except `data/.gitkeep`), `config.json`, and `.env` are strictly ignored in `.gitignore`, and the Web UI never sends your saved App-Specific Password back to the browser. Your repo is safe to keep public.
> - **Keep port 8080 LAN-only:** This dashboard has no login screen and is designed strictly for your home network—do **not** port-forward or expose port `8080` directly to the public internet.

---

## Part 2: Set Up Your Kindle (Kindle 3 or Kindle 4)

See **[GUIDE_KINDLE3_JAILBREAK.md](./GUIDE_KINDLE3_JAILBREAK.md)** for the complete step-by-step walkthrough:
1. Checking your Kindle 3 serial prefix (`B006` / `B008` / `B00A`) and firmware (`3.4.3`) — or Kindle 4 (`B00E` / `B023`, firmware `4.1.4`)
2. Connecting to 2.4 GHz WPA2 Wi-Fi
3. Installing NiLuJe's Jailbreak, MKK, and KUAL
4. Copying `kindle/extensions/kindledash` onto the Kindle and setting `NAS_URL`
5. Testing the NAS connection and launching Dashboard Mode

---

## Physical Controls on the Kindle

Once **Kindle Wall Dashboard** is running (orientation-aware D-pad matches your chosen rotation automatically):

| Physical Button | Action |
|---|---|
| **Page Next** (left or right side) / **Space** / **D-pad Right** | Next screen (instant from local cache) |
| **Page Prev** (left or right side) / **D-pad Left** | Previous screen (instant from local cache) |
| **`H`** | Jump directly to **All-in-One** wall hub |
| **`G`** | Jump directly to **Big Glance** wall display |
| **`O`** | Jump directly to **Daily Overview** |
| **`C`** | Jump directly to **iCloud Calendar** |
| **`W`** | Jump directly to **Local Weather** |
| **`A`** / **`Menu`** | Pause / resume **Auto-Cycle** mode (`A` on Kindle 3, `Menu` on Kindle 4) |
| **`R`** / **Enter** / **D-pad Center** | Force immediate live sync from NAS |
| **`Home`** / **`Back`** / **`Q`** | Cleanly exit back to normal Kindle UI |

---

## Adding New Screens Later

Adding a new widget (e.g., Home Assistant sensors, bus/train departures, NAS disk health, stocks, to-do list, quotes):

1. Copy `src/screens/_template.example.js` to `src/screens/my-widget.js` and edit its `id`, `name`, and `render()` HTML.
2. Import and add it to `SCREEN_REGISTRY` in `src/screens/index.js`.
3. Rebuild the container (`docker compose up -d --build`) and enable your new screen in the Web UI under **Display**.

Your Kindle 3 automatically discovers new screens on its next sync (or when you press `R`)—no files need to be changed on the Kindle!

---

## HTTP API Reference

| Endpoint | Description |
|---|---|
| `GET /` | Interactive Browser Preview & Settings Studio |
| `GET /health` | Health check (`200 ok`) |
| `GET /api/config` / `POST /api/config` | Read sanitized config / save settings to `data/config.json` |
| `GET /api/geocode?q=...` | Open-Meteo city search proxy for Weather Location picker |
| `POST /api/test-icloud` | Test iCloud CalDAV credentials & list discovered calendar names |
| `GET /api/kindle-settings.txt` | Plain `key=value` settings (`screens`, `refresh_seconds`, `cycle_seconds`, `rotation`) for Kindle 3 |
| `GET /api/screens.txt` | Plain newline-separated list of enabled screen IDs |
| `GET /api/screens` | JSON metadata for enabled screens |
| `GET /screen/:id.png` | Rotated `600×800` 8-bit grayscale PNG for Kindle `eips -g` (`?battery=95&charging=1&force=1`) |
| `GET /screen/:id.sha` | 16-char SHA-256 hash so Kindle skips flashing when unchanged |
| `GET /preview/:id.png` | Upright 8-bit grayscale PNG (`600×800` portrait or `800×600` landscape) |
| `GET /preview/:id.html` | Raw HTML source for rapid CSS iteration |
