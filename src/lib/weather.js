/**
 * Open-Meteo weather fetcher (free, zero API key required).
 * Includes config-fingerprinted caching, WMO weather code mapping,
 * 12h/24h formatting, and graceful offline/demo fallback.
 */

let weatherCache = {
  key: '',
  fetchedAt: 0,
  data: null,
};

const FORCE_COALESCE_MS = 20_000;
const inFlightWeather = new Map();

export function clearWeatherCache() {
  weatherCache = { key: '', fetchedAt: 0, data: null };
}

const WMO_LABELS = {
  0: { label: 'Clear Sky', icon: 'sun' },
  1: { label: 'Mainly Clear', icon: 'sun' },
  2: { label: 'Partly Cloudy', icon: 'partly-cloudy' },
  3: { label: 'Overcast', icon: 'cloudy' },
  45: { label: 'Foggy', icon: 'fog' },
  48: { label: 'Rime Fog', icon: 'fog' },
  51: { label: 'Light Drizzle', icon: 'drizzle' },
  53: { label: 'Drizzle', icon: 'drizzle' },
  55: { label: 'Dense Drizzle', icon: 'rain' },
  56: { label: 'Freezing Drizzle', icon: 'drizzle' },
  57: { label: 'Freezing Drizzle', icon: 'rain' },
  61: { label: 'Light Rain', icon: 'rain' },
  63: { label: 'Moderate Rain', icon: 'rain' },
  65: { label: 'Heavy Rain', icon: 'heavy-rain' },
  66: { label: 'Freezing Rain', icon: 'rain' },
  67: { label: 'Heavy Freezing Rain', icon: 'heavy-rain' },
  71: { label: 'Light Snow', icon: 'snow' },
  73: { label: 'Snow', icon: 'snow' },
  75: { label: 'Heavy Snow', icon: 'snow' },
  77: { label: 'Snow Grains', icon: 'snow' },
  80: { label: 'Rain Showers', icon: 'rain' },
  81: { label: 'Moderate Showers', icon: 'rain' },
  82: { label: 'Violent Showers', icon: 'heavy-rain' },
  85: { label: 'Snow Showers', icon: 'snow' },
  86: { label: 'Heavy Snow Showers', icon: 'snow' },
  95: { label: 'Thunderstorm', icon: 'thunder' },
  96: { label: 'Thunder & Hail', icon: 'thunder' },
  99: { label: 'Severe Storm', icon: 'thunder' },
};

export function describeWmo(code, isDay = true) {
  const info = WMO_LABELS[code] || { label: 'Cloudy', icon: 'cloudy' };
  let icon = info.icon;
  if (!isDay && icon === 'sun') icon = 'moon';
  if (!isDay && icon === 'partly-cloudy') icon = 'partly-cloudy-night';
  return { label: info.label, icon };
}

function compassDirection(deg) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round((((Number(deg || 0) % 360) + 360) % 360) / 45) % 8];
}

function formatHourShort(hour24, timeFormat) {
  if (timeFormat === '12h') {
    const h = hour24 % 12 || 12;
    return `${h}${hour24 < 12 ? 'a' : 'p'}`;
  }
  return `${String(hour24).padStart(2, '0')}h`;
}

function formatClockIso(isoStr, timeFormat) {
  if (!isoStr) return '--:--';
  const m = isoStr.match(/T(\d{2}):(\d{2})/);
  if (!m) return '--:--';
  const h = Number(m[1]);
  const mi = m[2];
  if (timeFormat === '12h') {
    const h12 = h % 12 || 12;
    return `${h12}:${mi}${h < 12 ? 'a' : 'p'}`;
  }
  return `${m[1]}:${mi}`;
}

export function buildDemoWeatherData(cfg) {
  const tz = cfg.display.timezone || 'UTC';
  const tf = cfg.display.timeFormat || '24h';
  const metric = cfg.weather.units !== 'imperial';
  const tempUnit = metric ? '°C' : '°F';
  const speedUnit = metric ? 'km/h' : 'mph';
  const t = (c) => (metric ? c : Math.round((c * 9) / 5 + 32));

  const now = new Date();
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
  });
  const parts = {};
  for (const p of dtf.formatToParts(now)) parts[p.type] = Number(p.value);
  const baseHour = parts.hour === 24 ? 0 : parts.hour;

  const hourly = [];
  const curve = [9, 10, 11, 12, 12, 11, 10, 9, 8, 8, 7, 7, 6, 6, 7, 8, 9, 11];
  const precip = [5, 10, 15, 25, 45, 60, 40, 20, 10, 5, 5, 10, 15, 10, 5, 5, 10, 15];
  const codes = [2, 2, 2, 3, 61, 61, 51, 3, 2, 1, 1, 2, 2, 2, 1, 1, 2, 2];

  for (let i = 0; i < 18; i++) {
    const h = (baseHour + i) % 24;
    hourly.push({
      hourLabel: `${String(h).padStart(2, '0')}:00`,
      shortLabel: formatHourShort(h, tf),
      temp: t(curve[i]),
      precipProb: precip[i],
      ...describeWmo(codes[i], h >= 7 && h < 19),
    });
  }

  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dailySpec = [
    { code: 2, hi: 12, lo: 6, rain: 45 },
    { code: 61, hi: 10, lo: 5, rain: 75 },
    { code: 1, hi: 13, lo: 4, rain: 10 },
    { code: 2, hi: 11, lo: 5, rain: 20 },
    { code: 3, hi: 9, lo: 4, rain: 35 },
  ];

  const daily = dailySpec.map((d, idx) => {
    const dow = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + idx)).getUTCDay();
    return {
      dayName: idx === 0 ? 'Today' : dayNames[dow],
      high: t(d.hi),
      low: t(d.lo),
      precipProb: d.rain,
      ...describeWmo(d.code, true),
    };
  });

  return {
    isDemo: true,
    status: 'demo',
    locationName: cfg.weather.locationName || 'London',
    tempUnit,
    speedUnit,
    current: {
      temp: t(10),
      feelsLike: t(8),
      humidity: 72,
      windSpeed: metric ? 16 : 10,
      windDir: 'SW',
      uvIndex: 2,
      precipProb: 25,
      high: t(12),
      low: t(6),
      sunrise: formatClockIso('2026-12-21T08:04', tf),
      sunset: formatClockIso('2026-12-21T15:54', tf),
      ...describeWmo(2, true),
    },
    hourly,
    daily,
  };
}

export async function getWeatherData(cfg, { force = false } = {}) {
  if (cfg.demoMode) {
    return buildDemoWeatherData(cfg);
  }

  const tz = cfg.display.timezone || 'auto';
  const tf = cfg.display.timeFormat || '24h';
  const metric = cfg.weather.units !== 'imperial';
  const cacheMs = (cfg.weather.cacheMinutes || 10) * 60_000;
  const now = Date.now();
  const cacheKey = `${cfg.weather.latitude}|${cfg.weather.longitude}|${cfg.weather.units}|${tz}|${tf}|${cfg.weather.locationName}`;

  if (weatherCache.data && weatherCache.key === cacheKey && weatherCache.data.status === 'ok') {
    const age = now - weatherCache.fetchedAt;
    if ((!force && age < cacheMs) || (force && age < FORCE_COALESCE_MS)) {
      return weatherCache.data;
    }
  }

  if (inFlightWeather.has(cacheKey)) {
    return inFlightWeather.get(cacheKey);
  }

  const tempUnit = metric ? '°C' : '°F';
  const speedUnit = metric ? 'km/h' : 'mph';
  const locationLabel = cfg.weather.locationName || `${Number(cfg.weather.latitude).toFixed(2)}, ${Number(cfg.weather.longitude).toFixed(2)}`;

  const params = new URLSearchParams({
    latitude: String(cfg.weather.latitude),
    longitude: String(cfg.weather.longitude),
    timezone: tz,
    temperature_unit: metric ? 'celsius' : 'fahrenheit',
    wind_speed_unit: metric ? 'kmh' : 'mph',
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,wind_speed_10m,wind_direction_10m',
    hourly: 'temperature_2m,precipitation_probability,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max',
    forecast_days: '6',
  });

  const job = (async () => {
    try {
      const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'kindle-trmnl/1.0' },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) {
        throw new Error(`Open-Meteo HTTP ${res.status}`);
      }
      const json = await res.json();

      const cur = json?.current;
      if (!cur || typeof cur.temperature_2m !== 'number' || !Number.isFinite(cur.temperature_2m)) {
        throw new Error('Invalid Open-Meteo response (missing current temperature)');
      }
      const isDay = cur.is_day !== 0;
      const curDesc = describeWmo(cur.weather_code, isDay);

      const curHourPrefix = String(cur.time || '').slice(0, 13);
      const hourlyTimes = json.hourly?.time || [];
      let startIdx = curHourPrefix ? hourlyTimes.findIndex((t) => t.startsWith(curHourPrefix)) : 0;
      if (startIdx < 0) startIdx = 0;

      const hourly = [];
      for (let i = startIdx; i < Math.min(startIdx + 18, hourlyTimes.length); i++) {
        const hh = Number(hourlyTimes[i].slice(11, 13));
        hourly.push({
          hourLabel: `${String(hh).padStart(2, '0')}:00`,
          shortLabel: formatHourShort(hh, tf),
          temp: Math.round(json.hourly.temperature_2m?.[i] ?? cur.temperature_2m),
          precipProb: Math.round(json.hourly.precipitation_probability?.[i] ?? 0),
          ...describeWmo(json.hourly.weather_code?.[i], json.hourly.is_day?.[i] !== 0),
        });
      }

      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const dailyTimes = json.daily?.time || [];
      const daily = [];
      for (let i = 0; i < Math.min(5, dailyTimes.length); i++) {
        const [yy, mm, dd] = dailyTimes[i].split('-').map(Number);
        const dow = new Date(Date.UTC(yy, mm - 1, dd)).getUTCDay();
        daily.push({
          dayName: i === 0 ? 'Today' : dayNames[dow],
          high: Math.round(json.daily.temperature_2m_max?.[i] ?? cur.temperature_2m),
          low: Math.round(json.daily.temperature_2m_min?.[i] ?? cur.temperature_2m),
          precipProb: Math.round(json.daily.precipitation_probability_max?.[i] ?? 0),
          ...describeWmo(json.daily.weather_code?.[i], true),
        });
      }

      const data = {
        isDemo: false,
        status: 'ok',
        unavailable: false,
        locationName: locationLabel,
        tempUnit,
        speedUnit,
        current: {
          temp: Math.round(cur.temperature_2m),
          feelsLike: Math.round(cur.apparent_temperature ?? cur.temperature_2m),
          humidity: Math.round(cur.relative_humidity_2m ?? 0),
          windSpeed: Math.round(cur.wind_speed_10m ?? 0),
          windDir: compassDirection(cur.wind_direction_10m),
          uvIndex: Math.round((json.daily?.uv_index_max?.[0] ?? 0) * 10) / 10,
          precipProb: Math.round(json.daily?.precipitation_probability_max?.[0] ?? 0),
          high: Math.round(json.daily?.temperature_2m_max?.[0] ?? cur.temperature_2m),
          low: Math.round(json.daily?.temperature_2m_min?.[0] ?? cur.temperature_2m),
          sunrise: formatClockIso(json.daily?.sunrise?.[0], tf),
          sunset: formatClockIso(json.daily?.sunset?.[0], tf),
          ...curDesc,
        },
        hourly,
        daily,
      };

      weatherCache = { key: cacheKey, fetchedAt: Date.now(), data };
      return data;
    } catch (err) {
      console.error('[weather] Fetch failed:', err.message);
      if (weatherCache.data && weatherCache.key === cacheKey) {
        return { ...weatherCache.data, status: 'cached', unavailable: false, warning: 'Offline (cached)' };
      }
      return {
        isDemo: false,
        status: 'error',
        unavailable: true,
        locationName: locationLabel,
        tempUnit,
        speedUnit,
        warning: 'Weather offline — check NAS network',
        current: null,
        hourly: [],
        daily: [],
      };
    }
  })();

  inFlightWeather.set(cacheKey, job);
  try {
    return await job;
  } finally {
    if (inFlightWeather.get(cacheKey) === job) {
      inFlightWeather.delete(cacheKey);
    }
  }
}
