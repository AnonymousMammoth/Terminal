/**
 * Kindle Wall Dashboard NAS HTTP Server.
 * Serves:
 *   GET  /                       -> Interactive Kindle 3 Preview & Settings Studio
 *   GET  /health                 -> Container healthcheck
 *   GET  /api/screens            -> JSON list of enabled screens
 *   GET  /api/screens.txt        -> Plain newline list of screen IDs (BusyBox-friendly)
 *   GET  /api/kindle-settings.txt-> Key=value dynamic settings for Kindle 3 (screens, refresh, auto-cycle, rotation)
 *   GET  /api/config             -> Sanitized current config for the Web Settings UI (secrets masked)
 *   POST /api/config             -> Validate & save settings to data/config.json
 *   GET  /api/geocode?q=...      -> Open-Meteo city search proxy for Weather Location picker
 *   POST /api/test-icloud        -> Verify Apple ID + App-Specific Password & list iCloud calendars
 *   GET  /screen/:id.png         -> Rotated 600x800 8-bit grayscale PNG for Kindle 3 `eips -g`
 *   GET  /screen/:id.sha         -> Short SHA-256 hash so Kindle avoids flashing unchanged screens
 *   GET  /preview/:id.png        -> Upright 8-bit grayscale PNG (600x800 portrait or 800x600 landscape)
 *   GET  /preview/:id.html       -> Raw HTML source for rapid layout tweaks
 */
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, sanitizeConfigForClient, saveConfigUpdate } from './config.js';
import { clearCalendarCache, testIcloudConnection } from './lib/icloud-caldav.js';
import { renderHtmlToEinkPng } from './lib/renderer.js';
import { clearWeatherCache } from './lib/weather.js';
import { getEnabledScreens, SCREEN_REGISTRY } from './screens/index.js';
import { renderPreviewStudioHtml } from './ui/preview-page.js';

const renderCache = new Map();
const inFlight = new Map();
const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 24;
const MAX_BODY_BYTES = 64 * 1024;

function pruneCache(nowMs) {
  for (const [k, v] of renderCache.entries()) {
    if (nowMs - v.renderedAt >= CACHE_TTL_MS * 2) {
      renderCache.delete(k);
    }
  }
  while (renderCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = renderCache.keys().next().value;
    renderCache.delete(oldestKey);
  }
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function assertJsonSameOrigin(req) {
  const ct = String(req.headers?.['content-type'] || '').toLowerCase();
  if (!ct.includes('application/json')) {
    throw Object.assign(new Error('Content-Type must be application/json'), { statusCode: 415 });
  }
  const origin = req.headers?.origin;
  const host = req.headers?.host;
  if (origin && host) {
    let originHost = '';
    try {
      originHost = new URL(origin).host.toLowerCase();
    } catch {
      throw Object.assign(new Error('Invalid Origin header'), { statusCode: 403 });
    }
    if (originHost !== String(host).toLowerCase()) {
      throw Object.assign(new Error('Cross-origin requests are not allowed'), { statusCode: 403 });
    }
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    if (req._mockBody !== undefined) {
      try {
        resolve(typeof req._mockBody === 'string' ? JSON.parse(req._mockBody) : req._mockBody);
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { statusCode: 400 }));
      }
      return;
    }
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        reject(Object.assign(new Error('Request body too large (max 64 KB)'), { statusCode: 413 }));
        return;
      }
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function parseTelemetry(url) {
  const batParam = url.searchParams.get('battery');
  const chgParam = url.searchParams.get('charging');
  const force = url.searchParams.get('force') === '1' || url.searchParams.get('force') === 'true';

  let battery = null;
  if (batParam !== null && batParam.trim() !== '') {
    const n = Number(batParam);
    if (Number.isFinite(n)) {
      battery = Math.max(0, Math.min(100, Math.round(n)));
    }
  }
  const charging = chgParam === '1' || chgParam === 'true';
  return { battery, charging, force };
}

function configFingerprint(cfg, screens) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({
      d: cfg.display,
      dm: cfg.demoMode,
      s: screens.map((x) => x.id),
      w: { lat: cfg.weather.latitude, lon: cfg.weather.longitude, u: cfg.weather.units, loc: cfg.weather.locationName },
      c: {
        days: cfg.calendar.daysAhead,
        ukBh: Boolean(cfg.calendar.ukBankHolidays),
        icloud: cfg.calendar.icloud?.enabled,
        appleId: cfg.calendar.icloud?.appleId,
        inc: cfg.calendar.icloud?.includeCalendars,
        exc: cfg.calendar.icloud?.excludeCalendars,
        feeds: (cfg.calendar.icsFeeds || []).filter((f) => f.enabled).map((f) => f.url),
      },
    }))
    .digest('hex')
    .slice(0, 12);
}

async function renderScreen(screenId, cfg, telemetry) {
  const screens = getEnabledScreens(cfg);
  const idx = screens.findIndex((s) => s.id === screenId);
  if (idx === -1) return null;

  const plugin = screens[idx];
  const fp = configFingerprint(cfg, screens);
  const cacheKey = `${screenId}|b=${telemetry.battery ?? ''}|c=${telemetry.charging ? 1 : 0}|fp=${fp}`;
  const nowMs = Date.now();

  if (!telemetry.force) {
    const cached = renderCache.get(cacheKey);
    if (cached && nowMs - cached.renderedAt < CACHE_TTL_MS) {
      renderCache.delete(cacheKey);
      renderCache.set(cacheKey, cached);
      return cached;
    }
    const existing = inFlight.get(cacheKey);
    if (existing) return existing;
  }

  const job = (async () => {
    const now = new Date();
    const html = await plugin.render({
      cfg,
      now,
      screenIndex: idx,
      totalScreens: screens.length,
      battery: telemetry.battery,
      charging: telemetry.charging,
      force: telemetry.force,
    });

    const rendered = await renderHtmlToEinkPng(html, {
      width: cfg.display.width,
      height: cfg.display.height,
      rotation: cfg.display.kindleRotation,
      quantizeLevels: cfg.display.quantizeLevels,
    });

    const entry = {
      html,
      previewPng: rendered.previewPng,
      kindlePng: rendered.kindlePng,
      hash: rendered.hash,
      renderedAt: Date.now(),
    };
    renderCache.delete(cacheKey);
    renderCache.set(cacheKey, entry);
    pruneCache(entry.renderedAt);
    return entry;
  })();

  if (!telemetry.force) {
    inFlight.set(cacheKey, job);
  }
  try {
    return await job;
  } finally {
    if (inFlight.get(cacheKey) === job) {
      inFlight.delete(cacheKey);
    }
  }
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const start = Date.now();
    let pathname = '/';
    const method = (req.method || 'GET').toUpperCase();

    try {
      const cfg = loadConfig();
      const screens = getEnabledScreens(cfg);
      const url = new URL(req.url || '/', 'http://localhost');
      pathname = url.pathname;

      if (pathname === '/health') {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('ok\n');
        return;
      }

      if (pathname === '/' || pathname === '/index.html') {
        const allScreens = [...SCREEN_REGISTRY.values()].map((s) => ({
          id: s.id,
          name: s.name,
          hotkey: s.hotkey || '',
        }));
        const html = renderPreviewStudioHtml({
          screens,
          allScreens,
          cfg: sanitizeConfigForClient(cfg),
        });
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(html);
        return;
      }

      if (pathname === '/api/screens.txt') {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(screens.map((s) => s.id).join('\n') + '\n');
        return;
      }

      // Plain key=value settings consumed by Kindle 3 BusyBox sh on each sync
      if (pathname === '/api/kindle-settings.txt') {
        const refreshSec = Math.max(60, Math.round((cfg.server.refreshMinutes || 10) * 60));
        const cycleSec = Math.max(0, Math.round((cfg.display.cycleMinutes || 0) * 60));
        const rot = cfg.display.kindleRotation ?? 0;
        const lines = [
          `screens=${screens.map((s) => s.id).join(' ')}`,
          `refresh_seconds=${refreshSec}`,
          `cycle_seconds=${cycleSec}`,
          `rotation=${rot}`,
        ];
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(lines.join('\n') + '\n');
        return;
      }

      if (pathname === '/api/screens') {
        sendJson(res, 200, {
          refreshMinutes: cfg.server.refreshMinutes,
          cycleMinutes: cfg.display.cycleMinutes || 0,
          rotation: cfg.display.kindleRotation,
          screens: screens.map((s, i) => ({
            index: i,
            id: s.id,
            name: s.name,
            hotkey: s.hotkey || '',
            pngUrl: `/screen/${s.id}.png`,
            shaUrl: `/screen/${s.id}.sha`,
          })),
        });
        return;
      }

      // Web UI Settings GET / POST
      if (pathname === '/api/config' && method === 'GET') {
        sendJson(res, 200, {
          config: sanitizeConfigForClient(cfg),
          availableScreens: [...SCREEN_REGISTRY.values()].map((s) => ({
            id: s.id,
            name: s.name,
            hotkey: s.hotkey || '',
          })),
        });
        return;
      }

      if (pathname === '/api/config' && method === 'POST') {
        try {
          assertJsonSameOrigin(req);
          const body = await readJsonBody(req);
          const updated = saveConfigUpdate(body, [...SCREEN_REGISTRY.keys()]);
          renderCache.clear();
          clearWeatherCache();
          clearCalendarCache();
          console.log(
            `[http] POST /api/config -> 200 (ori=${updated.display.orientation} rot=${updated.display.kindleRotation} ukBh=${updated.calendar.ukBankHolidays} screens=${updated.screens.join(',')})`
          );
          sendJson(res, 200, {
            ok: true,
            config: sanitizeConfigForClient(updated),
            screens: getEnabledScreens(updated).map((s) => ({ id: s.id, name: s.name, hotkey: s.hotkey || '' })),
          });
        } catch (err) {
          console.error(`[http] POST /api/config -> ${err.statusCode || 400}: ${err.message}`);
          sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
        }
        return;
      }

      // Open-Meteo city search proxy for Weather Location picker
      if (pathname === '/api/geocode' && method === 'GET') {
        const q = (url.searchParams.get('q') || '').trim();
        if (q.length < 2) {
          sendJson(res, 400, { ok: false, error: 'Enter at least 2 characters to search' });
          return;
        }
        try {
          const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=en&format=json`;
          const geoRes = await fetch(geoUrl, {
            headers: { 'User-Agent': 'kindle-dash/1.0' },
            signal: AbortSignal.timeout(8000),
          });
          if (!geoRes.ok) throw new Error(`Geocoding HTTP ${geoRes.status}`);
          const data = await geoRes.json();
          const results = (data.results || []).map((r) => ({
            name: r.name,
            admin1: r.admin1 || '',
            country: r.country || '',
            latitude: Number(r.latitude.toFixed(4)),
            longitude: Number(r.longitude.toFixed(4)),
            timezone: r.timezone || 'UTC',
          }));
          sendJson(res, 200, { ok: true, results });
        } catch (err) {
          sendJson(res, 502, { ok: false, error: `Location lookup failed: ${err.message}` });
        }
        return;
      }

      // Live iCloud CalDAV connection test + calendar name discovery
      if (pathname === '/api/test-icloud' && method === 'POST') {
        try {
          assertJsonSameOrigin(req);
          const body = await readJsonBody(req);
          const appleId = String(body.appleId || cfg.calendar.icloud?.appleId || '').trim();
          const appPassword = String(body.appPassword || cfg.calendar.icloud?.appPassword || '').trim();
          const calendars = await testIcloudConnection(appleId, appPassword);
          sendJson(res, 200, { ok: true, calendars });
        } catch (err) {
          console.error(`[http] POST /api/test-icloud -> ${err.statusCode || 400}: ${err.message}`);
          sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
        }
        return;
      }

      // Raw HTML preview: /preview/:id.html
      let m = pathname.match(/^\/preview\/([a-z0-9_-]+)\.html$/i);
      if (m) {
        const telemetry = parseTelemetry(url);
        const idx = screens.findIndex((s) => s.id === m[1]);
        if (idx === -1) {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          res.end(`Unknown screen: ${m[1]}\n`);
          return;
        }
        const html = await screens[idx].render({
          cfg,
          now: new Date(),
          screenIndex: idx,
          totalScreens: screens.length,
          battery: telemetry.battery,
          charging: telemetry.charging,
          force: telemetry.force,
        });
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(html);
        return;
      }

      // Upright grayscale PNG for browser preview: /preview/:id.png
      m = pathname.match(/^\/preview\/([a-z0-9_-]+)\.png$/i);
      if (m) {
        const telemetry = parseTelemetry(url);
        const entry = await renderScreen(m[1], cfg, telemetry);
        if (!entry) {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          res.end(`Unknown screen: ${m[1]}\n`);
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Length': entry.previewPng.length,
          'ETag': `"${entry.hash}"`,
          'Cache-Control': 'no-store',
        });
        res.end(entry.previewPng);
        console.log(`[http] GET ${pathname} -> ${entry.previewPng.length}B (${Date.now() - start}ms)`);
        return;
      }

      // Rotated 600x800 8-bit grayscale PNG for Kindle 3 eips -g: /screen/:id.png
      m = pathname.match(/^\/screen\/([a-z0-9_-]+)\.png$/i);
      if (m) {
        const telemetry = parseTelemetry(url);
        const entry = await renderScreen(m[1], cfg, telemetry);
        if (!entry) {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          res.end(`Unknown screen: ${m[1]}\n`);
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Length': entry.kindlePng.length,
          'ETag': `"${entry.hash}"`,
          'X-Screen-Hash': entry.hash,
          'Cache-Control': 'no-store',
        });
        res.end(entry.kindlePng);
        console.log(`[http] GET ${pathname} -> ${entry.kindlePng.length}B hash=${entry.hash} (${Date.now() - start}ms)`);
        return;
      }

      // Hash check endpoint so Kindle skips flashing if screen didn't change: /screen/:id.sha
      m = pathname.match(/^\/screen\/([a-z0-9_-]+)\.sha$/i);
      if (m) {
        const telemetry = parseTelemetry(url);
        const entry = await renderScreen(m[1], cfg, telemetry);
        if (!entry) {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          res.end(`Unknown screen: ${m[1]}\n`);
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(entry.hash + '\n');
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found\n');
    } catch (err) {
      console.error(`[http] Error handling ${method} ${pathname}:`, err);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end(`Server error: ${err.message}\n`);
    }
  });
}

// Start directly when executed as main entry point
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const cfg = loadConfig();
  const server = createServer();
  server.listen(cfg.server.port, cfg.server.host, () => {
    console.log('');
    console.log('  Kindle Wall Dashboard Server');
    console.log(`  Web Studio:  http://localhost:${cfg.server.port}/`);
    console.log(`  Kindle API:  http://<your-nas-ip>:${cfg.server.port}/api/kindle-settings.txt`);
    console.log(`  Screens:     ${getEnabledScreens(cfg).map((s) => s.id).join(', ')}`);
    console.log(`  Config:      ${cfg._configPath || 'defaults'}${cfg.demoMode ? ' (DEMO MODE)' : ''}`);
    console.log('');
  });
}
