/**
 * Interactive NAS Web Studio (served at http://<nas-ip>:8080/).
 * Left: Live simulated Kindle 3 Keyboard e-ink preview with clickable hardware buttons.
 * Right: Full Settings Panel — Weather location search, iCloud CalDAV setup & calendar picker,
 *        public .ics feeds, screen ordering, orientation, and Manual vs Auto-Cycle toggle.
 */

function safeInlineJson(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function renderPreviewStudioHtml({ screens, allScreens, cfg }) {
  const bootstrapJson = safeInlineJson({
    screens: screens.map((s) => ({ id: s.id, name: s.name, hotkey: s.hotkey || '' })),
    allScreens: allScreens || screens.map((s) => ({ id: s.id, name: s.name, hotkey: s.hotkey || '' })),
    config: cfg,
  });

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Kindle Wall Dashboard Studio</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    :root {
      --bg: #111215;
      --surface: #1A1B1F;
      --surface-2: #23252B;
      --border: #31343D;
      --text: #F4F4F5;
      --muted: #A1A1AA;
      --accent: #FAFAFA;
      --ok: #22C55E;
      --err: #EF4444;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif;
      background: var(--bg);
      color: var(--text);
      min-height: 100vh;
      padding: 20px 22px 42px;
    }
    .shell {
      max-width: 1420px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 18px;
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 14px;
      border-bottom: 1px solid var(--border);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .brand h1 {
      font-size: 20px;
      font-weight: 800;
      letter-spacing: -0.02em;
    }
    .tag {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      padding: 3px 9px;
      border-radius: 999px;
      background: var(--surface-2);
      color: #D4D4D8;
      border: 1px solid var(--border);
    }
    .tag.live { border-color: #2E6B47; color: #86EFAC; background: #12281C; }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    button, select, input {
      font-family: inherit;
    }
    button {
      background: var(--surface-2);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 8px 13px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.12s, border-color 0.12s, opacity 0.12s;
    }
    button:hover { background: #2D3038; }
    button:disabled { opacity: 0.5; cursor: not-allowed; }
    button.primary {
      background: #FAFAFA;
      color: #09090B;
      border-color: #FAFAFA;
    }
    button.primary:hover { background: #E4E4E7; }
    button.active {
      background: #FAFAFA;
      color: #09090B;
      border-color: #FAFAFA;
    }
    button.small { padding: 5px 9px; font-size: 12px; }
    button.danger { color: #FCA5A5; border-color: #5C2828; }
    button.danger:hover { background: #3A1919; }

    .workspace {
      display: grid;
      grid-template-columns: minmax(0, auto) minmax(360px, 440px);
      gap: 22px;
      align-items: start;
      justify-content: center;
    }
    @media (max-width: 1320px) {
      .workspace {
        grid-template-columns: 1fr;
        justify-items: center;
      }
      .settings-panel { width: 100%; max-width: 900px; }
    }

    /* Preview column */
    .preview-col {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
      max-width: 100%;
    }
    .preview-bar {
      width: 100%;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    /* Simulated Kindle 3 Graphite Bezel — adapts dynamically to Portrait (600x800) & Landscape (800x600) */
    .kindle-bezel {
      background: linear-gradient(145deg, #434549, #2B2D31);
      border-radius: 22px;
      padding: 18px 20px;
      box-shadow: 0 26px 65px rgba(0,0,0,0.6), inset 0 1px 1px rgba(255,255,255,0.16);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 14px;
      border: 1px solid #52555A;
      max-width: 100%;
      overflow-x: auto;
    }
    .kindle-bezel.is-landscape {
      flex-direction: row;
      padding: 18px 22px 18px 18px;
      gap: 16px;
    }
    .kindle-stage-row {
      display: flex;
      align-items: center;
      gap: 14px;
    }
    .eink-recess {
      background: #D6D5CE;
      padding: 6px;
      border-radius: 6px;
      box-shadow: inset 0 2px 6px rgba(0,0,0,0.45);
      flex-shrink: 0;
    }
    .eink-viewport {
      width: 800px;
      height: 600px;
      background: #FFFFFF;
      position: relative;
      overflow: hidden;
      filter: contrast(0.96) sepia(0.05);
      transition: width 0.16s ease, height 0.16s ease;
    }
    .kindle-bezel.is-portrait .eink-viewport {
      width: 510px;
      height: 680px;
    }
    .eink-viewport img,
    .eink-viewport iframe {
      width: 100%;
      height: 100%;
      display: block;
      border: 0;
      background: #FFFFFF;
      object-fit: contain;
    }
    .kindle-bezel.is-portrait .eink-viewport iframe {
      width: 600px;
      height: 800px;
      transform: scale(0.85);
      transform-origin: top left;
    }
    .eink-viewport img.rotated-preview {
      width: 450px;
      height: 600px;
      margin: 0 auto;
      object-fit: contain;
    }
    .kindle-side-strip {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 14px;
      width: 38px;
      flex-shrink: 0;
    }
    .kindle-bezel.is-landscape .kindle-side-strip {
      height: 580px;
      width: 44px;
      justify-content: space-between;
    }
    .kindle-chin {
      display: none;
      width: 100%;
      align-items: center;
      justify-content: space-between;
      padding: 4px 16px 2px;
      color: #9CA3AF;
      font-size: 12px;
      letter-spacing: 0.22em;
      text-transform: lowercase;
      user-select: none;
    }
    .kindle-bezel.is-portrait .kindle-chin {
      display: flex;
    }
    .kindle-bezel.is-portrait .landscape-only {
      display: none;
    }
    .kbd-dots {
      display: grid;
      grid-template-columns: repeat(10, 14px);
      gap: 5px;
      opacity: 0.35;
    }
    .kbd-dots i {
      display: block;
      height: 6px;
      border-radius: 2px;
      background: #D4D4D8;
    }
    .hw-btn {
      width: 36px;
      border-radius: 10px;
      background: #222428;
      border: 1px solid #5A5E64;
      color: #D4D4D8;
      font-size: 10px;
      font-weight: 700;
      padding: 10px 4px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
    }
    .hw-btn.tall { height: 145px; }
    .hw-btn.short { height: 74px; }
    .kindle-brand {
      writing-mode: vertical-rl;
      font-size: 13px;
      letter-spacing: 0.25em;
      text-transform: lowercase;
      color: #9CA3AF;
      user-select: none;
    }
    .seg-group {
      display: inline-flex;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 9px;
      padding: 2px;
      gap: 2px;
    }
    .seg-btn {
      border: 0;
      background: transparent;
      color: var(--muted);
      padding: 6px 11px;
      border-radius: 7px;
      font-size: 12.5px;
      font-weight: 700;
    }
    .seg-btn.active {
      background: #FAFAFA;
      color: #09090B;
    }
    .loading-pill {
      position: absolute;
      top: 12px;
      right: 12px;
      background: rgba(0,0,0,0.84);
      color: #FFF;
      font-size: 12px;
      font-weight: 700;
      padding: 5px 10px;
      border-radius: 6px;
      display: none;
    }
    .loading-pill.show { display: block; }
    .preview-meta {
      width: 100%;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
      color: var(--muted);
    }
    code {
      background: var(--surface-2);
      padding: 2px 6px;
      border-radius: 4px;
      color: #E4E4E7;
      font-size: 12px;
    }

    /* Settings panel */
    .settings-panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    .panel-tabs {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      background: #141519;
      border-bottom: 1px solid var(--border);
    }
    .panel-tab {
      border: 0;
      border-radius: 0;
      background: transparent;
      color: var(--muted);
      padding: 12px 6px;
      font-size: 12.5px;
      font-weight: 700;
      border-bottom: 2px solid transparent;
    }
    .panel-tab:hover { color: var(--text); background: #1B1C22; }
    .panel-tab.active {
      color: #FFFFFF;
      background: var(--surface);
      border-bottom-color: #FFFFFF;
    }
    .panel-body {
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 16px;
      max-height: 560px;
      overflow-y: auto;
    }
    .tab-pane { display: none; flex-direction: column; gap: 15px; }
    .tab-pane.active { display: flex; }

    .field {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .field-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    label.lbl {
      font-size: 12px;
      font-weight: 700;
      color: #D4D4D8;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .hint {
      font-size: 11.5px;
      color: var(--muted);
      line-height: 1.45;
    }
    .hint a { color: #93C5FD; }
    input[type="text"],
    input[type="email"],
    input[type="password"],
    input[type="number"],
    select {
      width: 100%;
      background: var(--bg);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 9px 11px;
      font-size: 13px;
    }
    input:focus, select:focus {
      outline: none;
      border-color: #71717A;
    }
    .inline-input {
      display: flex;
      gap: 8px;
    }
    .inline-input input { flex: 1; }

    .toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 10px 12px;
    }
    .toggle-row strong { font-size: 13px; display: block; }
    .toggle-row span { font-size: 11.5px; color: var(--muted); }
    input[type="checkbox"] {
      width: 18px;
      height: 18px;
      accent-color: #FAFAFA;
      cursor: pointer;
      flex-shrink: 0;
    }

    .screen-list {
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .screen-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 9px;
      padding: 8px 10px;
    }
    .screen-item-left {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 13px;
      font-weight: 600;
    }
    .screen-item-actions {
      display: flex;
      gap: 4px;
    }

    .geo-results {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-top: 4px;
    }
    .geo-btn {
      text-align: left;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 8px 10px;
      font-size: 12.5px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    .geo-btn:hover { border-color: #71717A; background: #1F2127; }
    .geo-sub { color: var(--muted); font-size: 11.5px; }

    .cal-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 4px;
    }
    .cal-pill {
      padding: 5px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      background: var(--bg);
      border: 1px solid var(--border);
      color: var(--muted);
    }
    .cal-pill.selected {
      background: #FAFAFA;
      color: #09090B;
      border-color: #FAFAFA;
    }

    .feed-row {
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .feed-top {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .status-box {
      font-size: 12px;
      padding: 8px 10px;
      border-radius: 8px;
      display: none;
      line-height: 1.4;
    }
    .status-box.ok { display: block; background: #12281C; border: 1px solid #2E6B47; color: #86EFAC; }
    .status-box.err { display: block; background: #2D1518; border: 1px solid #7F1D1D; color: #FCA5A5; }
    .status-box.info { display: block; background: #1E2433; border: 1px solid #3B4B6B; color: #BFDBFE; }

    .panel-footer {
      padding: 14px 18px;
      border-top: 1px solid var(--border);
      background: #141519;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .save-msg {
      font-size: 12px;
      font-weight: 600;
      color: var(--muted);
    }
    .save-msg.ok { color: #86EFAC; }
    .save-msg.err { color: #FCA5A5; }
    .save-msg.dirty { color: #FDE047; }

    .kbd-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12.5px;
    }
    .kbd-table td {
      padding: 7px 6px;
      border-bottom: 1px solid var(--border);
    }
    .kbd-table td:first-child { color: #FAFAFA; font-weight: 700; white-space: nowrap; }
    .kbd-table td:last-child { color: var(--muted); }
  </style>
</head>
<body>
  <div class="shell">
    <header>
      <div class="brand">
        <h1>Kindle Wall Dashboard Studio</h1>
        <span id="modeTag" class="tag"></span>
        <span id="cycleTag" class="tag"></span>
        <span id="sizeTag" class="tag">600×800 · Portrait</span>
      </div>
      <div class="toolbar">
        <div class="seg-group" title="Quick switch between Portrait (wall) and Landscape layouts">
          <button type="button" class="seg-btn" id="quickPortraitBtn">▯ Portrait</button>
          <button type="button" class="seg-btn" id="quickLandscapeBtn">▭ Landscape</button>
        </div>
        <select id="viewMode" style="width:auto;padding:7px 10px;">
          <option value="eink" id="optEink">E-Ink 16-Gray PNG</option>
          <option value="kindle">Raw Kindle PNG (600×800)</option>
          <option value="html">Live HTML Source</option>
        </select>
        <button id="refreshBtn" title="Force live re-render (R)">↻ Force Sync</button>
      </div>
    </header>

    <div class="workspace">
      <!-- Left: Simulated Kindle 3 Live Preview -->
      <section class="preview-col">
        <div class="preview-bar">
          <div id="screenTabs" class="toolbar"></div>
        </div>

        <div id="kindleBezel" class="kindle-bezel is-portrait">
          <div class="kindle-stage-row">
            <div class="eink-recess">
              <div class="eink-viewport">
                <div id="loading" class="loading-pill">Rendering e-ink PNG…</div>
                <div id="previewErr" class="loading-pill" style="background:#7F1D1D;left:12px;right:12px;text-align:center;"></div>
                <img id="pngView" alt="Kindle e-ink preview" />
                <iframe id="htmlView" sandbox="" style="display:none;"></iframe>
              </div>
            </div>
            <div class="kindle-side-strip">
              <button class="hw-btn short" id="prevBtn" title="Previous screen (←)">▲<br/>PREV</button>
              <span class="kindle-brand landscape-only">kindle</span>
              <button class="hw-btn tall" id="nextBtn" title="Next screen (→)">NEXT<br/>▼</button>
            </div>
          </div>
          <div class="kindle-chin">
            <span>kindle</span>
            <div class="kbd-dots" aria-hidden="true">
              <i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i>
              <i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i>
            </div>
            <span style="letter-spacing:0.06em;font-size:10.5px;">H · G · O · C · W · R</span>
          </div>
        </div>

        <div class="preview-meta">
          <div>Kindle endpoint: <code id="endpointUrl">/screen/overview.png</code> · Rotation: <code id="rotLabel">90°</code></div>
          <div>Shortcuts: <code>←</code> / <code>→</code> switch · <code>R</code> refresh</div>
        </div>
      </section>

      <!-- Right: Full NAS Configuration UI -->
      <aside class="settings-panel">
        <div class="panel-tabs">
          <button class="panel-tab active" data-tab="display">Display</button>
          <button class="panel-tab" data-tab="weather">Weather</button>
          <button class="panel-tab" data-tab="calendar">Calendar</button>
          <button class="panel-tab" data-tab="kindle">Kindle 3</button>
        </div>

        <div class="panel-body">
          <div id="writableWarn" class="status-box err"></div>
          <!-- TAB 1: DISPLAY & PLAYBACK -->
          <div class="tab-pane active" id="tab-display">
            <div class="field">
              <label class="lbl">Screen Switching Mode</label>
              <select id="cycleModeSelect">
                <option value="0">Manual only (switch with Kindle buttons)</option>
                <option value="2">Auto-Cycle every 2 minutes (+ buttons anytime)</option>
                <option value="5">Auto-Cycle every 5 minutes (+ buttons anytime)</option>
                <option value="10">Auto-Cycle every 10 minutes (+ buttons anytime)</option>
                <option value="15">Auto-Cycle every 15 minutes (+ buttons anytime)</option>
                <option value="30">Auto-Cycle every 30 minutes (+ buttons anytime)</option>
              </select>
              <p class="hint">The Kindle reads this automatically on its next sync. You can also press <code>A</code> on the Kindle keyboard to pause/resume auto-cycling.</p>
            </div>

            <div class="field">
              <label class="lbl">
                <span>Enabled Screens &amp; Order</span>
                <span style="display:inline-flex;gap:5px;">
                  <button id="onePageGlanceBtn" type="button" class="small" title="Enable only the Big Glance page">1-Page: Glance</button>
                  <button id="onePageModeBtn" type="button" class="small" title="Enable only the All-in-One page">1-Page: Hub</button>
                  <button id="allScreensBtn" type="button" class="small" title="Enable all screens">All</button>
                </span>
              </label>
              <div id="screenOrderList" class="screen-list"></div>
              <p class="hint">Want one permanent wall screen? Click <strong>1-Page: Glance</strong> or <strong>1-Page: Hub</strong> then <strong>Save &amp; Refresh</strong>.</p>
            </div>

            <div class="field-row">
              <div class="field">
                <label class="lbl">Kindle Mounting &amp; Orientation</label>
                <select id="rotationSelect">
                  <option value="portrait:0">Portrait — Upright on Wall (600×800)</option>
                  <option value="landscape:90">Landscape — Keyboard Right (800×600)</option>
                  <option value="landscape:270">Landscape — Keyboard Left (800×600)</option>
                  <option value="portrait:180">Portrait — Upside-Down (600×800, 180°)</option>
                </select>
              </div>
              <div class="field">
                <label class="lbl">Clock Format</label>
                <select id="timeFormatSelect">
                  <option value="24h">24-hour (17:45)</option>
                  <option value="12h">12-hour (5:45p)</option>
                </select>
              </div>
            </div>

            <div class="field">
              <label class="lbl">Background Data Sync Interval</label>
              <select id="refreshSelect">
                <option value="5">Every 5 minutes</option>
                <option value="10">Every 10 minutes</option>
                <option value="15">Every 15 minutes</option>
                <option value="30">Every 30 minutes</option>
                <option value="60">Every 60 minutes</option>
              </select>
            </div>

            <label class="toggle-row">
              <div>
                <strong>Demo Mode</strong>
                <span id="demoHint">Show realistic sample calendar & weather until you connect your real accounts</span>
              </div>
              <input type="checkbox" id="demoModeCheck" />
            </label>
          </div>

          <!-- TAB 2: WEATHER -->
          <div class="tab-pane" id="tab-weather">
            <div class="field">
              <label class="lbl">Search City / Town (Open-Meteo)</label>
              <div class="inline-input">
                <input type="text" id="citySearchInput" placeholder="e.g. Bristol, London, Edinburgh, New York" />
                <button id="citySearchBtn" type="button">Search</button>
              </div>
              <div id="geoStatus" class="status-box"></div>
              <div id="geoResults" class="geo-results"></div>
            </div>

            <div class="field">
              <label class="lbl">Display Location Name</label>
              <input type="text" id="wxLocationName" placeholder="London" />
            </div>

            <div class="field-row">
              <div class="field">
                <label class="lbl">Latitude</label>
                <input type="number" id="wxLat" step="0.0001" />
              </div>
              <div class="field">
                <label class="lbl">Longitude</label>
                <input type="number" id="wxLon" step="0.0001" />
              </div>
            </div>

            <div class="field-row">
              <div class="field">
                <label class="lbl">Timezone (IANA)</label>
                <input type="text" id="wxTimezone" placeholder="Europe/London" />
              </div>
              <div class="field">
                <label class="lbl">Units</label>
                <select id="wxUnits">
                  <option value="metric">Metric (°C, km/h)</option>
                  <option value="imperial">Imperial (°F, mph)</option>
                </select>
              </div>
            </div>
            <p class="hint">Weather uses Open-Meteo (free, no API key required).</p>
          </div>

          <!-- TAB 3: ICLOUD CALENDAR & ICS -->
          <div class="tab-pane" id="tab-calendar">
            <label class="toggle-row">
              <div>
                <strong>Connect Private iCloud Calendar</strong>
                <span>Uses CalDAV with an Apple App-Specific Password</span>
              </div>
              <input type="checkbox" id="icloudEnabled" />
            </label>

            <div class="field">
              <label class="lbl">Apple ID Email</label>
              <input type="email" id="icloudAppleId" placeholder="you@icloud.com" autocomplete="off" />
            </div>

            <div class="field">
              <label class="lbl">
                <span>App-Specific Password</span>
                <span id="pwSavedBadge" style="font-size:11px;color:#86EFAC;display:none;">✓ Saved on NAS</span>
              </label>
              <input type="password" id="icloudPassword" placeholder="xxxx-xxxx-xxxx-xxxx" autocomplete="new-password" />
              <p class="hint">
                Generate one at <a href="https://account.apple.com" target="_blank" rel="noreferrer">account.apple.com</a>
                → Sign-In &amp; Security → App-Specific Passwords. Never commit <code>data/config.json</code> to Git.
              </p>
            </div>

            <div class="toolbar">
              <button id="testIcloudBtn" type="button">Test iCloud &amp; Load Calendars</button>
              <button id="clearPwBtn" type="button" class="small danger" style="display:none;">Clear Saved Password</button>
            </div>
            <div id="icloudStatus" class="status-box"></div>

            <div id="calPickerWrap" class="field" style="display:none;">
              <label class="lbl">Select iCloud Calendars to Display</label>
              <div id="calPills" class="cal-pills"></div>
              <p class="hint">Leave all unselected to display all non-excluded calendars, or click specific calendars to include.</p>
            </div>

            <div class="field-row">
              <div class="field">
                <label class="lbl">Include Calendars (comma-sep)</label>
                <input type="text" id="calIncludeInput" placeholder="Leave blank for all" />
              </div>
              <div class="field">
                <label class="lbl">Upcoming Days</label>
                <select id="calDaysAhead">
                  <option value="7">7 days</option>
                  <option value="10">10 days</option>
                  <option value="14">14 days</option>
                  <option value="21">21 days</option>
                  <option value="30">30 days</option>
                </select>
              </div>
            </div>

            <label class="toggle-row">
              <div>
                <strong>England Bank Holidays (2026–2027+)</strong>
                <span>Include official GOV.UK England &amp; Wales bank holidays (with substitute days)</span>
              </div>
              <input type="checkbox" id="ukBankHolidaysCheck" />
            </label>

            <div class="field">
              <label class="lbl">
                <span>Public / Shared .ics Feeds (Optional)</span>
                <button id="addFeedBtn" type="button" class="small">+ Add Feed</button>
              </label>
              <div id="feedsList" style="display:flex;flex-direction:column;gap:8px;"></div>
              <p class="hint">Works with iCloud Public Calendar links, Google secret .ics links, or UK/US holiday feeds (<code>webcal://</code> or <code>https://</code>).</p>
            </div>
          </div>

          <!-- TAB 4: KINDLE 3 SETUP & CONTROLS -->
          <div class="tab-pane" id="tab-kindle">
            <div class="field">
              <label class="lbl">Kindle <code>config.sh</code> Server URL</label>
              <div class="inline-input">
                <input type="text" id="kindleNasUrl" readonly />
                <button id="copyNasUrlBtn" type="button">Copy</button>
              </div>
              <p class="hint">Paste this as <code>NAS_URL</code> inside <code>extensions/kindledash/config.sh</code> on your Kindle 3 USB drive (use your NAS LAN IP, not <code>localhost</code>).</p>
            </div>

            <div class="field">
              <label class="lbl">Kindle 3 Physical Controls</label>
              <table class="kbd-table">
                <tr><td>Page Next / D-pad → / Space</td><td>Next screen (instant from cache)</td></tr>
                <tr><td>Page Prev / D-pad ←</td><td>Previous screen (instant)</td></tr>
                <tr><td>H / G / O / C / W</td><td>Jump to All-in-One / Big Glance / Overview / Calendar / Weather</td></tr>
                <tr><td>A / Menu</td><td>Pause or resume Auto-Cycle mode</td></tr>
                <tr><td>R / Enter / D-pad Center</td><td>Force live sync from NAS right now</td></tr>
                <tr><td>Home / Back / Q</td><td>Cleanly exit back to normal Kindle UI</td></tr>
              </table>
            </div>

            <div class="status-box info" style="display:block;">
              Settings saved here are written to <code>data/config.json</code> on your NAS (gitignored from your public repo) and pushed to your Kindle automatically on its next sync.
            </div>
          </div>
        </div>

        <div class="panel-footer">
          <span id="saveMsg" class="save-msg">Changes apply live to preview &amp; Kindle</span>
          <button id="saveBtn" class="primary" type="button">Save &amp; Refresh</button>
        </div>
      </aside>
    </div>
  </div>

  <script>
    const BOOT = ${bootstrapJson};
    let ALL_SCREENS = BOOT.allScreens;
    let SCREENS = BOOT.screens;
    let CONFIG = BOOT.config;
    let currentIdx = 0;
    let clearPasswordRequested = false;
    let discoveredCalendars = [];
    let isDirty = false;

    const tabsEl = document.getElementById('screenTabs');
    const modeEl = document.getElementById('viewMode');
    const pngEl = document.getElementById('pngView');
    const htmlEl = document.getElementById('htmlView');
    const loadingEl = document.getElementById('loading');
    const previewErrEl = document.getElementById('previewErr');
    const endpointEl = document.getElementById('endpointUrl');

    async function safeJson(res) {
      const text = await res.text();
      try {
        return JSON.parse(text);
      } catch {
        return { ok: false, error: text.trim() || ('HTTP ' + res.status) };
      }
    }

    function ensureOption(selectEl, value, label) {
      const v = String(value);
      if (![...selectEl.options].some((o) => o.value === v)) {
        const opt = document.createElement('option');
        opt.value = v;
        opt.textContent = label || v;
        selectEl.appendChild(opt);
      }
      selectEl.value = v;
    }
    const rotLabelEl = document.getElementById('rotLabel');
    const modeTagEl = document.getElementById('modeTag');
    const cycleTagEl = document.getElementById('cycleTag');
    const sizeTagEl = document.getElementById('sizeTag');
    const bezelEl = document.getElementById('kindleBezel');
    const quickPortraitBtn = document.getElementById('quickPortraitBtn');
    const quickLandscapeBtn = document.getElementById('quickLandscapeBtn');
    const saveMsgEl = document.getElementById('saveMsg');

    function isPortraitConfig() {
      return CONFIG.display?.orientation === 'portrait' || Number(CONFIG.display?.height) > Number(CONFIG.display?.width);
    }

    // --- Tab switching ---
    document.querySelectorAll('.panel-tab').forEach((btn) => {
      btn.onclick = () => {
        document.querySelectorAll('.panel-tab').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
      };
    });

    function updateHeaderBadges() {
      const portrait = isPortraitConfig();
      modeTagEl.textContent = CONFIG.demoMode ? 'Demo Mode' : 'Live Data';
      modeTagEl.className = 'tag' + (CONFIG.demoMode ? '' : ' live');
      const cm = Number(CONFIG.display?.cycleMinutes || 0);
      cycleTagEl.textContent = cm > 0 ? ('Auto-Cycle · ' + cm + 'm') : 'Manual Switch';
      sizeTagEl.textContent = portrait ? '600×800 · Portrait' : '800×600 · Landscape';
      rotLabelEl.textContent = (CONFIG.display?.kindleRotation ?? 0) + '°';
      bezelEl.className = 'kindle-bezel ' + (portrait ? 'is-portrait' : 'is-landscape');
      quickPortraitBtn.classList.toggle('active', portrait);
      quickLandscapeBtn.classList.toggle('active', !portrait);
      document.getElementById('prevBtn').disabled = SCREENS.length <= 1;
      document.getElementById('nextBtn').disabled = SCREENS.length <= 1;
      document.getElementById('optEink').textContent = portrait
        ? 'E-Ink 16-Gray PNG (600×800)'
        : 'E-Ink 16-Gray PNG (800×600)';
    }

    // --- Preview rendering ---
    function renderScreenTabs() {
      tabsEl.innerHTML = '';
      SCREENS.forEach((s, i) => {
        const b = document.createElement('button');
        b.textContent = s.name;
        if (i === currentIdx) b.classList.add('active');
        b.onclick = () => { currentIdx = i; loadScreen(false); };
        tabsEl.appendChild(b);
      });
    }

    function loadScreen(force) {
      if (currentIdx >= SCREENS.length) currentIdx = 0;
      renderScreenTabs();
      updateHeaderBadges();
      const s = SCREENS[currentIdx];
      const mode = modeEl.value;
      const qs = '?battery=94&charging=1' + (force ? '&force=1' : '') + '&t=' + Date.now();
      endpointEl.textContent = '/screen/' + s.id + '.png';
      previewErrEl.classList.remove('show');

      if (mode === 'html') {
        pngEl.style.display = 'none';
        htmlEl.style.display = 'block';
        loadingEl.classList.add('show');
        htmlEl.onload = () => loadingEl.classList.remove('show');
        htmlEl.src = '/preview/' + s.id + '.html' + qs;
        return;
      }

      htmlEl.style.display = 'none';
      pngEl.style.display = 'block';
      const rot = Number(CONFIG.display?.kindleRotation ?? 90);
      pngEl.className = (mode === 'kindle' && (rot === 90 || rot === 270)) ? 'rotated-preview' : '';
      loadingEl.classList.add('show');
      pngEl.onload = () => {
        loadingEl.classList.remove('show');
        previewErrEl.classList.remove('show');
      };
      pngEl.onerror = () => {
        loadingEl.classList.remove('show');
        previewErrEl.textContent = 'Failed to render ' + s.name + ' — check server logs or click Force Sync.';
        previewErrEl.classList.add('show');
      };
      pngEl.src = (mode === 'kindle' ? '/screen/' : '/preview/') + s.id + '.png' + qs;
    }

    // --- Screen ordering list ---
    let screenOrderState = [];
    function initScreenOrderState() {
      const enabled = CONFIG.screens || [];
      const ordered = [];
      enabled.forEach((id) => {
        const meta = ALL_SCREENS.find((s) => s.id === id);
        if (meta) ordered.push({ ...meta, enabled: true });
      });
      ALL_SCREENS.forEach((meta) => {
        if (!ordered.some((o) => o.id === meta.id)) {
          ordered.push({ ...meta, enabled: false });
        }
      });
      screenOrderState = ordered;
      renderScreenOrderList();
    }

    function renderScreenOrderList() {
      const list = document.getElementById('screenOrderList');
      list.innerHTML = '';
      screenOrderState.forEach((item, idx) => {
        const row = document.createElement('div');
        row.className = 'screen-item';

        const left = document.createElement('label');
        left.className = 'screen-item-left';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = item.enabled;
        cb.onchange = () => {
          item.enabled = cb.checked;
        };
        const span = document.createElement('span');
        span.textContent = item.name;
        left.appendChild(cb);
        left.appendChild(span);

        const acts = document.createElement('div');
        acts.className = 'screen-item-actions';
        const up = document.createElement('button');
        up.type = 'button';
        up.className = 'small';
        up.textContent = '↑';
        up.disabled = idx === 0;
        up.onclick = () => {
          [screenOrderState[idx - 1], screenOrderState[idx]] = [screenOrderState[idx], screenOrderState[idx - 1]];
          renderScreenOrderList();
          markDirty();
        };
        const down = document.createElement('button');
        down.type = 'button';
        down.className = 'small';
        down.textContent = '↓';
        down.disabled = idx === screenOrderState.length - 1;
        down.onclick = () => {
          [screenOrderState[idx + 1], screenOrderState[idx]] = [screenOrderState[idx], screenOrderState[idx + 1]];
          renderScreenOrderList();
          markDirty();
        };
        acts.appendChild(up);
        acts.appendChild(down);

        row.appendChild(left);
        row.appendChild(acts);
        list.appendChild(row);
      });
    }

    // --- ICS Feeds list ---
    let feedsState = [];
    function renderFeedsList() {
      const wrap = document.getElementById('feedsList');
      wrap.innerHTML = '';
      feedsState.forEach((feed, idx) => {
        const card = document.createElement('div');
        card.className = 'feed-row';

        const top = document.createElement('div');
        top.className = 'feed-top';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = feed.enabled;
        cb.onchange = () => { feed.enabled = cb.checked; };
        const nameInp = document.createElement('input');
        nameInp.type = 'text';
        nameInp.placeholder = 'Feed name (e.g. UK Holidays)';
        nameInp.value = feed.name;
        nameInp.oninput = () => { feed.name = nameInp.value; };
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'small danger';
        del.textContent = '✕';
        del.onclick = () => { feedsState.splice(idx, 1); renderFeedsList(); markDirty(); };
        top.appendChild(cb);
        top.appendChild(nameInp);
        top.appendChild(del);

        const urlInp = document.createElement('input');
        urlInp.type = 'text';
        urlInp.placeholder = 'https://... or webcal://...';
        urlInp.value = feed.url;
        urlInp.oninput = () => { feed.url = urlInp.value; };

        card.appendChild(top);
        card.appendChild(urlInp);
        wrap.appendChild(card);
      });
    }

    document.getElementById('addFeedBtn').onclick = () => {
      feedsState.push({ name: '', url: '', enabled: true });
      renderFeedsList();
      markDirty();
    };

    function activateSingleScreen(targetId) {
      const idx = screenOrderState.findIndex((s) => s.id === targetId);
      if (idx > 0) {
        const [item] = screenOrderState.splice(idx, 1);
        screenOrderState.unshift(item);
      }
      screenOrderState.forEach((s) => { s.enabled = (s.id === targetId); });
      renderScreenOrderList();
      markDirty();
    }

    document.getElementById('onePageGlanceBtn').onclick = () => activateSingleScreen('glance');
    document.getElementById('onePageModeBtn').onclick = () => activateSingleScreen('home');

    document.getElementById('allScreensBtn').onclick = () => {
      screenOrderState.forEach((s) => { s.enabled = true; });
      renderScreenOrderList();
      markDirty();
    };

    // --- Populate form from CONFIG ---
    function populateForm() {
      initScreenOrderState();

      const warnEl = document.getElementById('writableWarn');
      if (CONFIG.meta && CONFIG.meta.writable === false) {
        warnEl.textContent = 'Config directory is not writable (' + (CONFIG.meta.writeError || 'EACCES') + '). Set PUID/PGID or fix permissions on ./data on your NAS.';
        warnEl.style.display = 'block';
      } else {
        warnEl.style.display = 'none';
      }

      const cm = Number(CONFIG.display?.cycleMinutes || 0);
      ensureOption(document.getElementById('cycleModeSelect'), cm, 'Auto-Cycle every ' + cm + ' minutes');
      const envOv = CONFIG.meta?.envOverrides || {};
      const ori = isPortraitConfig() ? 'portrait' : 'landscape';
      const rot = Number(CONFIG.display?.kindleRotation ?? (ori === 'portrait' ? 0 : 90));
      const rotSel = document.getElementById('rotationSelect');
      ensureOption(rotSel, ori + ':' + rot, ori + ' (' + rot + '°)');
      rotSel.disabled = Boolean(envOv.orientation);
      rotSel.title = envOv.orientation ? 'Controlled by DISPLAY_ORIENTATION / KINDLE_ROTATION env var' : '';
      quickPortraitBtn.disabled = Boolean(envOv.orientation);
      quickLandscapeBtn.disabled = Boolean(envOv.orientation);
      document.getElementById('timeFormatSelect').value = CONFIG.display?.timeFormat || '24h';
      const rm = Number(CONFIG.server?.refreshMinutes || 10);
      ensureOption(document.getElementById('refreshSelect'), rm, 'Every ' + rm + ' minutes');

      const demoCheck = document.getElementById('demoModeCheck');
      demoCheck.checked = Boolean(CONFIG.demoMode);
      demoCheck.disabled = Boolean(envOv.demoMode);
      document.getElementById('demoHint').textContent = envOv.demoMode
        ? 'Controlled by DEMO_MODE env var (run "npm start" instead of "npm run dev" to toggle here).'
        : 'Show realistic sample calendar & weather until you connect your real accounts';

      const wxLocInp = document.getElementById('wxLocationName');
      const wxLatInp = document.getElementById('wxLat');
      const wxLonInp = document.getElementById('wxLon');
      const wxUnitsSel = document.getElementById('wxUnits');
      wxLocInp.value = CONFIG.weather?.locationName || '';
      wxLatInp.value = CONFIG.weather?.latitude ?? '';
      wxLonInp.value = CONFIG.weather?.longitude ?? '';
      wxLocInp.disabled = Boolean(envOv.weatherLocation);
      wxLatInp.disabled = Boolean(envOv.weatherLat);
      wxLonInp.disabled = Boolean(envOv.weatherLon);
      wxUnitsSel.value = CONFIG.weather?.units || 'metric';
      wxUnitsSel.disabled = Boolean(envOv.weatherUnits);
      const tzInput = document.getElementById('wxTimezone');
      tzInput.value = CONFIG.display?.timezone || '';
      tzInput.disabled = Boolean(envOv.timezone);
      tzInput.title = envOv.timezone ? 'Overridden by DISPLAY_TIMEZONE env var' : '';

      const icEnabled = document.getElementById('icloudEnabled');
      const icAppleId = document.getElementById('icloudAppleId');
      const pwInput = document.getElementById('icloudPassword');
      icEnabled.checked = Boolean(CONFIG.calendar?.icloud?.enabled);
      icAppleId.value = CONFIG.calendar?.icloud?.appleId || '';
      pwInput.value = '';
      clearPasswordRequested = false;

      icEnabled.disabled = Boolean(envOv.icloudEnabled);
      icAppleId.disabled = Boolean(envOv.icloudAppleId);
      pwInput.disabled = Boolean(envOv.icloudAppPassword);
      icAppleId.placeholder = envOv.icloudAppleId ? 'Managed by Docker ICLOUD_APPLE_ID' : 'you@icloud.com';

      const hasPw = Boolean(CONFIG.calendar?.icloud?.hasAppPassword);
      pwInput.placeholder = envOv.icloudAppPassword
        ? 'Managed by Docker ICLOUD_APP_PASSWORD'
        : hasPw
          ? '•••••••• (saved — leave blank to keep)'
          : 'xxxx-xxxx-xxxx-xxxx';
      document.getElementById('pwSavedBadge').style.display = hasPw ? 'inline' : 'none';
      document.getElementById('clearPwBtn').style.display = (hasPw && !envOv.icloudAppPassword) ? 'inline-block' : 'none';

      document.getElementById('calIncludeInput').value = (CONFIG.calendar?.icloud?.includeCalendars || []).join(', ');
      const da = Number(CONFIG.calendar?.daysAhead || 10);
      ensureOption(document.getElementById('calDaysAhead'), da, da + ' days');
      document.getElementById('ukBankHolidaysCheck').checked = Boolean(CONFIG.calendar?.ukBankHolidays);

      feedsState = (CONFIG.calendar?.icsFeeds || []).map((f) => ({ ...f }));
      renderFeedsList();
      renderCalPills();

      document.getElementById('kindleNasUrl').value = window.location.origin;
    }

    document.getElementById('icloudPassword').addEventListener('input', () => {
      if (document.getElementById('icloudPassword').value.trim() !== '') {
        clearPasswordRequested = false;
      }
    });

    document.getElementById('calIncludeInput').addEventListener('input', () => {
      renderCalPills();
    });

    document.getElementById('clearPwBtn').onclick = () => {
      clearPasswordRequested = true;
      document.getElementById('icloudPassword').value = '';
      document.getElementById('icloudPassword').placeholder = 'Will be cleared on Save';
      document.getElementById('pwSavedBadge').style.display = 'none';
      markDirty();
    };

    // --- City Geocoding Search ---
    async function runCitySearch() {
      const q = document.getElementById('citySearchInput').value.trim();
      const status = document.getElementById('geoStatus');
      const resultsEl = document.getElementById('geoResults');
      resultsEl.innerHTML = '';
      if (q.length < 2) {
        status.className = 'status-box err';
        status.textContent = 'Type at least 2 characters to search.';
        return;
      }
      status.className = 'status-box info';
      status.textContent = 'Searching Open-Meteo…';
      try {
        const res = await fetch('/api/geocode?q=' + encodeURIComponent(q));
        const data = await safeJson(res);
        if (!res.ok || !data.ok) throw new Error(data.error || 'Search failed');
        if (!data.results.length) {
          status.className = 'status-box err';
          status.textContent = 'No matching locations found.';
          return;
        }
        status.className = 'status-box';
        data.results.forEach((r) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'geo-btn';
          const region = [r.admin1, r.country].filter(Boolean).join(', ');
          btn.innerHTML = '<span><strong></strong> <span class="geo-sub"></span></span><span class="geo-sub"></span>';
          btn.querySelector('strong').textContent = r.name;
          btn.querySelectorAll('.geo-sub')[0].textContent = region;
          btn.querySelectorAll('.geo-sub')[1].textContent = r.timezone;
          btn.onclick = () => {
            document.getElementById('wxLocationName').value = r.name;
            document.getElementById('wxLat').value = r.latitude;
            document.getElementById('wxLon').value = r.longitude;
            document.getElementById('wxTimezone').value = r.timezone;
            resultsEl.innerHTML = '';
            status.className = 'status-box ok';
            status.textContent = 'Selected ' + r.name + ' (' + r.latitude + ', ' + r.longitude + ' · ' + r.timezone + '). Click Save & Refresh below.';
            markDirty();
          };
          resultsEl.appendChild(btn);
        });
      } catch (err) {
        status.className = 'status-box err';
        status.textContent = err.message;
      }
    }
    document.getElementById('citySearchBtn').onclick = runCitySearch;
    document.getElementById('citySearchInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); runCitySearch(); }
    });

    // --- iCloud CalDAV Live Tester & Calendar Picker ---
    function renderCalPills() {
      const wrap = document.getElementById('calPickerWrap');
      const pillsEl = document.getElementById('calPills');
      if (!discoveredCalendars.length) { wrap.style.display = 'none'; return; }
      wrap.style.display = 'flex';
      pillsEl.innerHTML = '';

      const currentInc = document.getElementById('calIncludeInput').value
        .split(',').map((s) => s.trim()).filter(Boolean);
      const currentLower = currentInc.map((s) => s.toLowerCase());

      discoveredCalendars.forEach((name) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cal-pill' + (currentLower.includes(name.toLowerCase()) ? ' selected' : '');
        b.textContent = name;
        b.onclick = () => {
          const list = document.getElementById('calIncludeInput').value
            .split(',').map((s) => s.trim()).filter(Boolean);
          const idx = list.findIndex((s) => s.toLowerCase() === name.toLowerCase());
          if (idx >= 0) list.splice(idx, 1); else list.push(name);
          document.getElementById('calIncludeInput').value = list.join(', ');
          renderCalPills();
          markDirty();
        };
        pillsEl.appendChild(b);
      });
    }

    document.getElementById('testIcloudBtn').onclick = async () => {
      const btn = document.getElementById('testIcloudBtn');
      const status = document.getElementById('icloudStatus');
      btn.disabled = true;
      status.className = 'status-box info';
      status.textContent = 'Connecting to caldav.icloud.com…';
      try {
        const res = await fetch('/api/test-icloud', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            appleId: document.getElementById('icloudAppleId').value.trim(),
            appPassword: document.getElementById('icloudPassword').value.trim(),
          }),
        });
        const data = await safeJson(res);
        if (!res.ok || !data.ok) throw new Error(data.error || 'Connection failed');
        discoveredCalendars = data.calendars || [];
        renderCalPills();
        if (!document.getElementById('icloudEnabled').disabled) {
          document.getElementById('icloudEnabled').checked = true;
        }
        status.className = 'status-box ok';
        status.textContent = 'Connected! Found ' + discoveredCalendars.length + ' calendar(s): ' + discoveredCalendars.join(', ') + '. Click Save & Refresh below.';
        markDirty();
      } catch (err) {
        status.className = 'status-box err';
        status.textContent = err.message;
      } finally {
        btn.disabled = false;
      }
    };

    // --- Save Config ---
    document.getElementById('saveBtn').onclick = async () => {
      const btn = document.getElementById('saveBtn');
      const enabledScreens = screenOrderState.filter((s) => s.enabled).map((s) => s.id);
      if (enabledScreens.length === 0) {
        saveMsgEl.className = 'save-msg err';
        saveMsgEl.textContent = 'Enable at least one screen.';
        return;
      }

      const latRaw = document.getElementById('wxLat').value.trim();
      const lonRaw = document.getElementById('wxLon').value.trim();
      if (latRaw === '' || lonRaw === '') {
        saveMsgEl.className = 'save-msg err';
        saveMsgEl.textContent = 'Latitude and Longitude cannot be blank.';
        return;
      }

      const envOv = CONFIG.meta?.envOverrides || {};
      const icEnabled = document.getElementById('icloudEnabled').checked;
      const icAppleId = document.getElementById('icloudAppleId').value.trim();
      const icPw = document.getElementById('icloudPassword').value.trim();
      const hasExistingPw = Boolean(CONFIG.calendar?.icloud?.hasAppPassword) && !clearPasswordRequested;
      const hasAppleId = Boolean(icAppleId || envOv.icloudAppleId);
      const hasPassword = Boolean(icPw || hasExistingPw || envOv.icloudAppPassword);
      if (icEnabled && (!hasAppleId || !hasPassword)) {
        saveMsgEl.className = 'save-msg err';
        saveMsgEl.textContent = 'Enter both Apple ID and App-Specific Password to enable iCloud.';
        return;
      }

      const rotSpec = String(document.getElementById('rotationSelect').value || 'portrait:0').split(':');
      const selectedOrientation = rotSpec[0] === 'landscape' ? 'landscape' : 'portrait';
      const selectedRotation = Number(rotSpec[1] ?? (selectedOrientation === 'portrait' ? 0 : 90));

      const activeIdBefore = SCREENS[currentIdx]?.id;
      const payload = {
        server: {
          refreshMinutes: Number(document.getElementById('refreshSelect').value),
        },
        display: {
          cycleMinutes: Number(document.getElementById('cycleModeSelect').value),
          timeFormat: document.getElementById('timeFormatSelect').value,
        },
        screens: enabledScreens,
        weather: {},
        calendar: {
          daysAhead: Number(document.getElementById('calDaysAhead').value),
          ukBankHolidays: document.getElementById('ukBankHolidaysCheck').checked,
          icloud: {
            includeCalendars: document.getElementById('calIncludeInput').value
              .split(',').map((s) => s.trim()).filter(Boolean),
          },
          icsFeeds: feedsState,
        },
      };

      // Omit fields controlled by Docker env vars so saving never attempts to persist them to disk
      if (!envOv.weatherLocation) payload.weather.locationName = document.getElementById('wxLocationName').value.trim();
      if (!envOv.weatherLat) payload.weather.latitude = Number(latRaw);
      if (!envOv.weatherLon) payload.weather.longitude = Number(lonRaw);
      if (!envOv.weatherUnits) payload.weather.units = document.getElementById('wxUnits').value;
      if (!envOv.orientation) {
        payload.display.orientation = selectedOrientation;
        payload.display.kindleRotation = selectedRotation;
      }
      if (!envOv.timezone) {
        payload.display.timezone = document.getElementById('wxTimezone').value.trim();
      }
      if (!envOv.demoMode) {
        payload.demoMode = document.getElementById('demoModeCheck').checked;
      }
      if (!envOv.icloudEnabled) payload.calendar.icloud.enabled = icEnabled;
      if (!envOv.icloudAppleId) payload.calendar.icloud.appleId = icAppleId;
      if (!envOv.icloudAppPassword) {
        payload.calendar.icloud.appPassword = icPw;
        payload.calendar.icloud.clearAppPassword = clearPasswordRequested;
      }

      btn.disabled = true;
      saveMsgEl.className = 'save-msg';
      saveMsgEl.textContent = 'Saving…';

      try {
        const res = await fetch('/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await safeJson(res);
        if (!res.ok || !data.ok) throw new Error(data.error || 'Save failed');

        CONFIG = data.config;
        SCREENS = data.screens;
        const keptIdx = SCREENS.findIndex((s) => s.id === activeIdBefore);
        currentIdx = keptIdx >= 0 ? keptIdx : 0;
        populateForm();
        loadScreen(true);

        isDirty = false;
        saveMsgEl.className = 'save-msg ok';
        saveMsgEl.textContent = 'Settings saved!';
      } catch (err) {
        saveMsgEl.className = 'save-msg err';
        saveMsgEl.textContent = err.message;
      } finally {
        btn.disabled = false;
      }
    };

    // --- Copy NAS URL (with HTTP LAN fallback when navigator.clipboard is unavailable) ---
    document.getElementById('copyNasUrlBtn').onclick = async () => {
      const inp = document.getElementById('kindleNasUrl');
      const btn = document.getElementById('copyNasUrlBtn');
      let copied = false;
      if (navigator.clipboard && window.isSecureContext) {
        try {
          await navigator.clipboard.writeText(inp.value);
          copied = true;
        } catch {}
      }
      if (!copied) {
        inp.focus();
        inp.select();
        try { copied = document.execCommand('copy'); } catch {}
      }
      btn.textContent = copied ? 'Copied!' : 'Selected — Press ⌘C/Ctrl+C';
      setTimeout(() => { btn.textContent = 'Copy'; }, 1800);
    };

    // --- Quick Portrait / Landscape toggle in top header ---
    async function quickSwitchOrientation(orientation, kindleRotation) {
      quickPortraitBtn.disabled = true;
      quickLandscapeBtn.disabled = true;
      saveMsgEl.className = 'save-msg';
      saveMsgEl.textContent = 'Switching to ' + orientation + '…';
      try {
        const res = await fetch('/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ display: { orientation, kindleRotation } }),
        });
        const data = await safeJson(res);
        if (!res.ok || !data.ok) throw new Error(data.error || 'Switch failed');
        CONFIG = data.config;
        SCREENS = data.screens;
        const oriNow = isPortraitConfig() ? 'portrait' : 'landscape';
        const rotNow = Number(CONFIG.display?.kindleRotation ?? (oriNow === 'portrait' ? 0 : 90));
        ensureOption(document.getElementById('rotationSelect'), oriNow + ':' + rotNow, oriNow + ' (' + rotNow + '°)');
        updateHeaderBadges();
        loadScreen(false);
        if (isDirty) {
          markDirty();
        } else {
          saveMsgEl.className = 'save-msg ok';
          saveMsgEl.textContent = 'Switched to ' + oriNow + '!';
        }
      } catch (err) {
        saveMsgEl.className = 'save-msg err';
        saveMsgEl.textContent = err.message;
      } finally {
        quickPortraitBtn.disabled = false;
        quickLandscapeBtn.disabled = false;
      }
    }
    quickPortraitBtn.onclick = () => quickSwitchOrientation('portrait', 0);
    quickLandscapeBtn.onclick = () => quickSwitchOrientation('landscape', 90);

    // --- Hardware preview navigation ---
    document.getElementById('prevBtn').onclick = () => {
      if (SCREENS.length <= 1) return;
      currentIdx = (currentIdx - 1 + SCREENS.length) % SCREENS.length;
      loadScreen(false);
    };
    document.getElementById('nextBtn').onclick = () => {
      if (SCREENS.length <= 1) return;
      currentIdx = (currentIdx + 1) % SCREENS.length;
      loadScreen(false);
    };
    document.getElementById('refreshBtn').onclick = () => loadScreen(true);
    modeEl.onchange = () => loadScreen(false);

    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = document.activeElement?.tagName;
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(tag)) return;
      if (e.key === ' ' && tag === 'BUTTON') return;
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        if (SCREENS.length <= 1) return;
        currentIdx = (currentIdx + 1) % SCREENS.length;
        loadScreen(false);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (SCREENS.length <= 1) return;
        currentIdx = (currentIdx - 1 + SCREENS.length) % SCREENS.length;
        loadScreen(false);
      } else if (e.key === 'r' || e.key === 'R') {
        loadScreen(true);
      }
    });

    // Highlight when user edits any setting so it's clear Save & Refresh is needed
    function markDirty() {
      isDirty = true;
      saveMsgEl.className = 'save-msg dirty';
      saveMsgEl.textContent = '● Unsaved changes — click Save & Refresh';
    }
    document.querySelector('.panel-body').addEventListener('change', (e) => {
      if (e.target && e.target.id !== 'citySearchInput') markDirty();
    });
    document.querySelector('.panel-body').addEventListener('input', (e) => {
      if (e.target && e.target.id !== 'citySearchInput') markDirty();
    });

    populateForm();
    loadScreen(false);
  </script>
</body>
</html>`;
}
