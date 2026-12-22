import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

const DEFAULTS = {
  server: {
    port: 8080,
    host: '0.0.0.0',
    refreshMinutes: 10,
  },
  display: {
    orientation: 'portrait', // 'portrait' (600x800) or 'landscape' (800x600)
    width: 600,
    height: 800,
    // 0   = Portrait upright (600x800, keyboard at bottom)
    // 180 = Portrait upside-down (600x800, keyboard at top)
    // 90  = Landscape with Kindle keyboard on the RIGHT (800x600 -> rotated 90° CW)
    // 270 = Landscape with Kindle keyboard on the LEFT  (800x600 -> rotated 270° CW)
    kindleRotation: 0,
    quantizeLevels: 16,
    timezone: process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    timeFormat: '24h', // '24h' or '12h'
    cycleMinutes: 0, // 0 = manual button switch only; >0 = auto-cycle every N minutes
  },
  screens: ['home', 'glance', 'overview', 'calendar', 'weather'],
  demoMode: false,
  weather: {
    locationName: 'London',
    latitude: 51.5074,
    longitude: -0.1278,
    units: 'metric', // 'metric' or 'imperial'
    cacheMinutes: 10,
  },
  calendar: {
    cacheMinutes: 5,
    daysAhead: 10,
    ukBankHolidays: false,
    icloud: {
      enabled: false,
      appleId: '',
      appPassword: '',
      includeCalendars: [],
      excludeCalendars: ['Reminders', 'Siri Suggestions'],
    },
    icsFeeds: [],
  },
};

let fileCache = {
  path: null,
  mtimeMs: -1,
  parsed: {},
};

function isReadableFile(p) {
  if (!p) return false;
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function deepMerge(target, source) {
  if (!source || typeof source !== 'object') return target;
  const out = { ...target };
  for (const key of Object.keys(source)) {
    const val = source[key];
    if (
      val &&
      typeof val === 'object' &&
      !Array.isArray(val) &&
      target[key] &&
      typeof target[key] === 'object' &&
      !Array.isArray(target[key])
    ) {
      out[key] = deepMerge(target[key], val);
    } else if (val !== undefined) {
      out[key] = val;
    }
  }
  return out;
}

function parseStrictNumber(val, label) {
  if (val === '' || val === null || val === undefined || typeof val === 'boolean') {
    throw new Error(`${label} is required`);
  }
  const n = Number(val);
  if (!Number.isFinite(n)) {
    throw new Error(`${label} must be a valid number`);
  }
  return n;
}

/**
 * Validate an ICS feed URL (blocks file:, data:, javascript:, loopback, and cloud-metadata SSRF targets).
 */
export function validateFeedUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (trimmed.length > 2048) {
    throw new Error('ICS feed URL is too long (max 2048 characters)');
  }
  const normalized = trimmed.replace(/^webcal:\/\//i, 'https://');
  let parsed;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error(`Invalid ICS feed URL: "${trimmed.slice(0, 60)}"`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`ICS feed URL must use https://, http://, or webcal:// (got ${parsed.protocol})`);
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    /^127\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^fe80:/i.test(host) ||
    host === 'metadata.google.internal'
  ) {
    throw new Error(`Blocked unsafe ICS feed host: ${host}`);
  }
  return trimmed;
}

export function resolveWritableConfigPath() {
  if (process.env.CONFIG_PATH) {
    try {
      if (fs.existsSync(process.env.CONFIG_PATH) && fs.statSync(process.env.CONFIG_PATH).isDirectory()) {
        return path.join(PROJECT_ROOT, 'data', 'config.json');
      }
    } catch {}
    return process.env.CONFIG_PATH;
  }
  return path.join(PROJECT_ROOT, 'data', 'config.json');
}

export function checkConfigWritable() {
  const target = resolveWritableConfigPath();
  const dir = path.dirname(target);
  try {
    if (fs.existsSync(target)) {
      fs.accessSync(target, fs.constants.W_OK);
    }
    if (fs.existsSync(dir)) {
      fs.accessSync(dir, fs.constants.W_OK);
    }
    return { writable: true, error: null };
  } catch (err) {
    return { writable: false, error: err.code || err.message };
  }
}

export function resolveConfigPath() {
  if (process.env.CONFIG_PATH) {
    if (isReadableFile(process.env.CONFIG_PATH)) {
      return process.env.CONFIG_PATH;
    }
    try {
      if (fs.existsSync(process.env.CONFIG_PATH) && fs.statSync(process.env.CONFIG_PATH).isDirectory()) {
        console.error(
          `[config] CONFIG_PATH (${process.env.CONFIG_PATH}) is a directory, not a file. Falling back to defaults.`
        );
      }
    } catch {}
  }

  const dataConfig = path.join(PROJECT_ROOT, 'data', 'config.json');
  if (isReadableFile(dataConfig)) return dataConfig;

  const localConfig = path.join(PROJECT_ROOT, 'config.json');
  if (isReadableFile(localConfig)) return localConfig;

  const exampleConfig = path.join(PROJECT_ROOT, 'config.example.json');
  if (isReadableFile(exampleConfig)) return exampleConfig;

  return null;
}

function readJsonCached(configPath) {
  if (!configPath) return {};
  try {
    const stat = fs.statSync(configPath);
    if (fileCache.path === configPath && fileCache.mtimeMs === stat.mtimeMs) {
      return fileCache.parsed;
    }
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    fileCache = { path: configPath, mtimeMs: stat.mtimeMs, parsed };
    return parsed;
  } catch (err) {
    console.error(`[config] Failed to parse ${configPath} (keeping last good config):`, err.message);
    return fileCache.path === configPath ? fileCache.parsed : {};
  }
}

function normalizeDisplayOrientation(display) {
  // Infer orientation cleanly for legacy config files that only had width/height/kindleRotation
  let orientation = display.orientation;
  if (orientation !== 'portrait' && orientation !== 'landscape') {
    orientation = Number(display.height) > Number(display.width) || display.kindleRotation === 0 || display.kindleRotation === 180
      ? 'portrait'
      : 'landscape';
  }
  display.orientation = orientation;
  if (orientation === 'portrait') {
    display.width = 600;
    display.height = 800;
    if (display.kindleRotation !== 0 && display.kindleRotation !== 180) {
      display.kindleRotation = 0;
    }
  } else {
    display.width = 800;
    display.height = 600;
    if (display.kindleRotation !== 90 && display.kindleRotation !== 270) {
      display.kindleRotation = 90;
    }
  }
  return display;
}

export function loadConfig() {
  const configPath = resolveConfigPath();
  const fileCfg = readJsonCached(configPath);
  const cfg = deepMerge(DEFAULTS, fileCfg);

  // If an older config file omitted `orientation` explicitly, derive it from its saved rotation/dimensions
  if (fileCfg?.display && fileCfg.display.orientation === undefined) {
    if (fileCfg.display.kindleRotation === 90 || fileCfg.display.kindleRotation === 270 || Number(fileCfg.display.width) > Number(fileCfg.display.height)) {
      cfg.display.orientation = 'landscape';
    } else if (fileCfg.display.kindleRotation === 0 || fileCfg.display.kindleRotation === 180 || Number(fileCfg.display.height) > Number(fileCfg.display.width)) {
      cfg.display.orientation = 'portrait';
    }
  }

  // Explicit environment overrides (TZ is fallback only so config.json timezone is respected)
  if (process.env.PORT && process.env.PORT.trim() !== '') {
    const p = Number(process.env.PORT);
    if (Number.isFinite(p) && p > 0) cfg.server.port = p;
  }
  if (process.env.HOST && process.env.HOST.trim() !== '') cfg.server.host = process.env.HOST.trim();
  if (process.env.DISPLAY_TIMEZONE && process.env.DISPLAY_TIMEZONE.trim() !== '') {
    cfg.display.timezone = process.env.DISPLAY_TIMEZONE.trim();
  }
  const envOri = (process.env.DISPLAY_ORIENTATION || '').trim().toLowerCase();
  if (envOri === 'portrait' || envOri === 'landscape') {
    cfg.display.orientation = envOri;
  }
  if (process.env.KINDLE_ROTATION !== undefined && process.env.KINDLE_ROTATION.trim() !== '') {
    const r = ((Number(process.env.KINDLE_ROTATION) % 360) + 360) % 360;
    if ([0, 90, 180, 270].includes(r)) {
      cfg.display.kindleRotation = r;
      if (!process.env.DISPLAY_ORIENTATION) {
        cfg.display.orientation = (r === 0 || r === 180) ? 'portrait' : 'landscape';
      }
    }
  }
  normalizeDisplayOrientation(cfg.display);
  if (process.env.DEMO_MODE === 'true' || process.env.DEMO_MODE === '1') cfg.demoMode = true;
  if (process.env.DEMO_MODE === 'false' || process.env.DEMO_MODE === '0') cfg.demoMode = false;

  const envAppleId = process.env.ICLOUD_APPLE_ID?.trim();
  const envAppPass = process.env.ICLOUD_APP_PASSWORD?.trim();
  if (envAppleId) cfg.calendar.icloud.appleId = envAppleId;
  if (envAppPass) cfg.calendar.icloud.appPassword = envAppPass;
  if (envAppleId && envAppPass) cfg.calendar.icloud.enabled = true;

  if (process.env.WEATHER_CITY) cfg.weather.locationName = process.env.WEATHER_CITY;
  if (process.env.WEATHER_LAT && process.env.WEATHER_LAT.trim() !== '') cfg.weather.latitude = Number(process.env.WEATHER_LAT);
  if (process.env.WEATHER_LON && process.env.WEATHER_LON.trim() !== '') cfg.weather.longitude = Number(process.env.WEATHER_LON);
  if (process.env.WEATHER_UNITS) cfg.weather.units = process.env.WEATHER_UNITS;

  cfg._configPath = configPath;
  return cfg;
}

function getActiveEnvOverrides() {
  const demoRaw = (process.env.DEMO_MODE || '').trim().toLowerCase();
  const demoMode = demoRaw === 'true' || demoRaw === '1' || demoRaw === 'false' || demoRaw === '0';
  const timezone = Boolean(process.env.DISPLAY_TIMEZONE && process.env.DISPLAY_TIMEZONE.trim() !== '');
  const envOri = (process.env.DISPLAY_ORIENTATION || '').trim().toLowerCase();
  const hasOri = envOri === 'portrait' || envOri === 'landscape';
  let hasRot = false;
  if (process.env.KINDLE_ROTATION !== undefined && process.env.KINDLE_ROTATION.trim() !== '') {
    const r = ((Number(process.env.KINDLE_ROTATION) % 360) + 360) % 360;
    hasRot = [0, 90, 180, 270].includes(r);
  }
  const icloudAppleId = Boolean(process.env.ICLOUD_APPLE_ID?.trim());
  const icloudAppPassword = Boolean(process.env.ICLOUD_APP_PASSWORD?.trim());
  const icloudEnabled = icloudAppleId && icloudAppPassword;
  const weatherLocation = Boolean(process.env.WEATHER_CITY && process.env.WEATHER_CITY.trim() !== '');
  const weatherLat = Boolean(process.env.WEATHER_LAT && process.env.WEATHER_LAT.trim() !== '');
  const weatherLon = Boolean(process.env.WEATHER_LON && process.env.WEATHER_LON.trim() !== '');
  const weatherUnits = Boolean(process.env.WEATHER_UNITS && process.env.WEATHER_UNITS.trim() !== '');

  return {
    demoMode,
    timezone,
    orientation: hasOri || hasRot,
    icloud: icloudAppleId || icloudAppPassword,
    icloudAppleId,
    icloudAppPassword,
    icloudEnabled,
    weatherLocation,
    weatherLat,
    weatherLon,
    weatherUnits,
  };
}

/**
 * Strip secret fields before sending config to the browser Settings UI.
 */
export function sanitizeConfigForClient(cfg) {
  const writeCheck = checkConfigWritable();
  const envOverrides = getActiveEnvOverrides();
  return {
    server: {
      port: cfg.server.port,
      refreshMinutes: cfg.server.refreshMinutes,
    },
    display: {
      orientation: cfg.display.orientation,
      width: cfg.display.width,
      height: cfg.display.height,
      kindleRotation: cfg.display.kindleRotation,
      quantizeLevels: cfg.display.quantizeLevels,
      timezone: cfg.display.timezone,
      timeFormat: cfg.display.timeFormat,
      cycleMinutes: cfg.display.cycleMinutes || 0,
    },
    screens: Array.isArray(cfg.screens) ? [...cfg.screens] : ['home', 'glance', 'overview', 'calendar', 'weather'],
    demoMode: Boolean(cfg.demoMode),
    weather: {
      locationName: cfg.weather.locationName,
      latitude: cfg.weather.latitude,
      longitude: cfg.weather.longitude,
      units: cfg.weather.units,
      cacheMinutes: cfg.weather.cacheMinutes,
    },
    calendar: {
      cacheMinutes: cfg.calendar.cacheMinutes,
      daysAhead: cfg.calendar.daysAhead,
      ukBankHolidays: Boolean(cfg.calendar.ukBankHolidays),
      icloud: {
        enabled: Boolean(cfg.calendar.icloud?.enabled),
        appleId: envOverrides.icloudAppleId ? '' : (cfg.calendar.icloud?.appleId || ''),
        hasAppleIdEnv: envOverrides.icloudAppleId,
        appPassword: '', // Never expose saved password to the browser
        hasAppPassword: Boolean(cfg.calendar.icloud?.appPassword),
        includeCalendars: Array.isArray(cfg.calendar.icloud?.includeCalendars) ? cfg.calendar.icloud.includeCalendars : [],
        excludeCalendars: Array.isArray(cfg.calendar.icloud?.excludeCalendars) ? cfg.calendar.icloud.excludeCalendars : [],
      },
      icsFeeds: Array.isArray(cfg.calendar.icsFeeds)
        ? cfg.calendar.icsFeeds.map((f) => ({
            name: String(f.name || ''),
            url: String(f.url || ''),
            enabled: Boolean(f.enabled),
          }))
        : [],
    },
    meta: {
      configPath: resolveWritableConfigPath(),
      writable: writeCheck.writable,
      writeError: writeCheck.error,
      envOverrides,
    },
  };
}

/**
 * Validate and atomically save user settings from the Web UI into data/config.json.
 * Reads ONLY from the on-disk file + DEFAULTS (never env-merged loadConfig()),
 * ensuring env-var secrets (ICLOUD_APP_PASSWORD) and DEMO_MODE=true are never leaked to disk.
 */
export function saveConfigUpdate(payload, validScreenIds = ['home', 'glance', 'overview', 'calendar', 'weather']) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 });
  }

  const targetPath = resolveWritableConfigPath();
  let diskFile = {};
  if (isReadableFile(targetPath)) {
    try {
      diskFile = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
    } catch {
      diskFile = {};
    }
  } else {
    const existing = resolveConfigPath();
    if (existing && existing !== targetPath && isReadableFile(existing)) {
      try {
        diskFile = JSON.parse(fs.readFileSync(existing, 'utf8'));
      } catch {
        diskFile = {};
      }
    }
  }

  const base = deepMerge(DEFAULTS, diskFile);
  // Preserve legacy landscape config files that omitted display.orientation
  if (diskFile?.display && diskFile.display.orientation === undefined) {
    if (
      diskFile.display.kindleRotation === 90 ||
      diskFile.display.kindleRotation === 270 ||
      Number(diskFile.display.width) > Number(diskFile.display.height)
    ) {
      base.display.orientation = 'landscape';
    } else if (
      diskFile.display.kindleRotation === 0 ||
      diskFile.display.kindleRotation === 180 ||
      Number(diskFile.display.height) > Number(diskFile.display.width)
    ) {
      base.display.orientation = 'portrait';
    }
  }
  normalizeDisplayOrientation(base.display);
  const next = {
    server: { ...base.server },
    display: { ...base.display },
    screens: Array.isArray(base.screens) ? [...base.screens] : ['home', 'glance', 'overview', 'calendar', 'weather'],
    demoMode: Boolean(base.demoMode),
    weather: { ...base.weather },
    calendar: {
      ...base.calendar,
      icloud: { ...base.calendar.icloud },
      icsFeeds: Array.isArray(base.calendar.icsFeeds) ? [...base.calendar.icsFeeds] : [],
    },
  };

  const envOv = getActiveEnvOverrides();

  const fail = (msg) => {
    throw Object.assign(new Error(msg), { statusCode: 400 });
  };

  try {
    if (payload.server && payload.server.refreshMinutes !== undefined) {
      const rm = Math.round(parseStrictNumber(payload.server.refreshMinutes, 'Refresh interval'));
      if (rm < 1 || rm > 1440) fail('Refresh interval must be between 1 and 1440 minutes');
      next.server.refreshMinutes = rm;
    }

    if (payload.display && typeof payload.display === 'object') {
      if (!envOv.orientation) {
        if (payload.display.orientation !== undefined) {
          const ori = String(payload.display.orientation).trim().toLowerCase();
          if (ori !== 'portrait' && ori !== 'landscape') fail('Orientation must be "portrait" or "landscape"');
          next.display.orientation = ori;
        }
        if (payload.display.kindleRotation !== undefined) {
          const rot = parseStrictNumber(payload.display.kindleRotation, 'Rotation');
          if (![0, 90, 180, 270].includes(rot)) fail('Rotation must be 0, 90, 180, or 270');
          next.display.kindleRotation = rot;
          if (payload.display.orientation === undefined) {
            next.display.orientation = (rot === 0 || rot === 180) ? 'portrait' : 'landscape';
          }
        }
      }
      normalizeDisplayOrientation(next.display);
      if (!envOv.timezone && payload.display.timezone !== undefined) {
        const tz = String(payload.display.timezone).trim();
        if (!tz) fail('Timezone is required');
        try {
          Intl.DateTimeFormat('en-US', { timeZone: tz });
        } catch {
          fail(`Invalid IANA timezone: "${tz}"`);
        }
        next.display.timezone = tz;
      }
      if (payload.display.timeFormat !== undefined) {
        next.display.timeFormat = payload.display.timeFormat === '12h' ? '12h' : '24h';
      }
      if (payload.display.cycleMinutes !== undefined) {
        const cm = Math.round(parseStrictNumber(payload.display.cycleMinutes, 'Auto-cycle interval'));
        if (cm < 0 || cm > 1440) fail('Auto-cycle interval must be 0 (off) to 1440 minutes');
        next.display.cycleMinutes = cm;
      }
    }
    normalizeDisplayOrientation(next.display);

    if (Array.isArray(payload.screens)) {
      const filtered = payload.screens.filter((id) => validScreenIds.includes(id));
      if (filtered.length === 0) fail('At least one screen must be enabled');
      next.screens = [...new Set(filtered)];
    }

    if (!envOv.demoMode && payload.demoMode !== undefined) {
      next.demoMode = Boolean(payload.demoMode);
    }

    if (payload.weather && typeof payload.weather === 'object') {
      if (!envOv.weatherLocation && payload.weather.locationName !== undefined) {
        next.weather.locationName = String(payload.weather.locationName).trim().slice(0, 80) || 'Home';
      }
      if (!envOv.weatherLat && payload.weather.latitude !== undefined) {
        const lat = parseStrictNumber(payload.weather.latitude, 'Latitude');
        if (lat < -90 || lat > 90) fail('Latitude must be between -90 and 90');
        next.weather.latitude = lat;
      }
      if (!envOv.weatherLon && payload.weather.longitude !== undefined) {
        const lon = parseStrictNumber(payload.weather.longitude, 'Longitude');
        if (lon < -180 || lon > 180) fail('Longitude must be between -180 and 180');
        next.weather.longitude = lon;
      }
      if (!envOv.weatherUnits && payload.weather.units !== undefined) {
        next.weather.units = payload.weather.units === 'imperial' ? 'imperial' : 'metric';
      }
    }

    if (payload.calendar && typeof payload.calendar === 'object') {
      if (payload.calendar.daysAhead !== undefined) {
        const da = Math.round(parseStrictNumber(payload.calendar.daysAhead, 'Days ahead'));
        if (da < 1 || da > 31) fail('Days ahead must be between 1 and 31');
        next.calendar.daysAhead = da;
      }
      if (payload.calendar.ukBankHolidays !== undefined) {
        next.calendar.ukBankHolidays = Boolean(payload.calendar.ukBankHolidays);
      }
      if (payload.calendar.icloud && typeof payload.calendar.icloud === 'object') {
        const ic = payload.calendar.icloud;
        if (!envOv.icloudEnabled && ic.enabled !== undefined) next.calendar.icloud.enabled = Boolean(ic.enabled);
        if (!envOv.icloudAppleId && ic.appleId !== undefined) next.calendar.icloud.appleId = String(ic.appleId).trim().slice(0, 160);
        if (!envOv.icloudAppPassword) {
          // Check newly typed password BEFORE clearAppPassword so typing a new one always wins
          if (typeof ic.appPassword === 'string' && ic.appPassword.trim() !== '') {
            next.calendar.icloud.appPassword = ic.appPassword.trim().slice(0, 128);
          } else if (ic.clearAppPassword === true) {
            next.calendar.icloud.appPassword = '';
          }
        }
        if (Array.isArray(ic.includeCalendars)) {
          next.calendar.icloud.includeCalendars = ic.includeCalendars
            .map((s) => String(s).trim().slice(0, 100))
            .filter(Boolean)
            .slice(0, 50);
        }
        if (Array.isArray(ic.excludeCalendars)) {
          next.calendar.icloud.excludeCalendars = ic.excludeCalendars
            .map((s) => String(s).trim().slice(0, 100))
            .filter(Boolean)
            .slice(0, 50);
        }
      }
      if (Array.isArray(payload.calendar.icsFeeds)) {
        if (payload.calendar.icsFeeds.length > 20) {
          fail('Maximum 20 ICS feeds allowed');
        }
        next.calendar.icsFeeds = payload.calendar.icsFeeds
          .map((f) => {
            const rawUrl = String(f?.url || '').trim();
            if (!rawUrl) return null;
            const validated = validateFeedUrl(rawUrl);
            return {
              name: String(f?.name || 'Calendar').trim().slice(0, 60) || 'Calendar',
              url: validated,
              enabled: Boolean(f?.enabled),
            };
          })
          .filter(Boolean);
      }
    }
  } catch (err) {
    if (!err.statusCode) err.statusCode = 400;
    throw err;
  }

  const dir = path.dirname(targetPath);
  const tmpPath = `${targetPath}.tmp.${process.pid}`;
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try { fs.unlinkSync(tmpPath); } catch {}
    if (err.code === 'EACCES' || err.code === 'EPERM' || err.code === 'EROFS') {
      throw Object.assign(
        new Error(
          `Cannot write ${targetPath} (${err.code}). Ensure ./data is writable on your NAS or set PUID/PGID in docker-compose.yml.`
        ),
        { statusCode: 500 }
      );
    }
    throw Object.assign(new Error(`Failed to save config: ${err.message}`), { statusCode: 500 });
  }

  fileCache = { path: null, mtimeMs: -1, parsed: {} };
  return loadConfig();
}
