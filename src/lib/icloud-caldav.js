/**
 * Native iCloud CalDAV client + Public .ics / webcal:// feed fetcher.
 * Zero external dependencies — uses Node 20+ built-in fetch().
 *
 * Handles Apple iCloud CalDAV quirks cleanly:
 *   - Manual cross-origin redirect handling (caldav.icloud.com -> pXX-caldav.icloud.com)
 *     so Authorization header & PROPFIND/REPORT method+body are never stripped by Fetch.
 *   - Proper CDATA extraction & single-pass XML entity decoding.
 *   - Strict <resourcetype> calendar detection & RFC 4791 404-propstat handling.
 */
import crypto from 'node:crypto';
import { validateFeedUrl } from '../config.js';
import { parseIcsEvents, zonedWallTimeToUtc } from './ics-parser.js';
import { getUkBankHolidays } from './uk-bank-holidays.js';

const ICLOUD_CALDAV_ROOT = 'https://caldav.icloud.com/';

let cache = {
  key: '',
  fetchedAt: 0,
  data: null,
};

const FORCE_COALESCE_MS = 20_000;
const inFlightCalendar = new Map();

export function clearCalendarCache() {
  cache = { key: '', fetchedAt: 0, data: null };
}

let discoveredHome = {
  key: '',
  homeUrl: '',
  calendars: [],
  discoveredAt: 0,
};

function decodeXmlEntities(str) {
  return str.replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g, (match, ent) => {
    if (ent === 'lt') return '<';
    if (ent === 'gt') return '>';
    if (ent === 'amp') return '&';
    if (ent === 'quot') return '"';
    if (ent === 'apos') return "'";
    if (ent.startsWith('#x') || ent.startsWith('#X')) {
      const cp = parseInt(ent.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
    }
    if (ent.startsWith('#')) {
      const cp = parseInt(ent.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
    }
    return match;
  });
}

/**
 * Unwrap XML element text that may contain <![CDATA[...]]> blocks or entity-encoded text.
 */
function unwrapXmlText(raw) {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed.includes('<![CDATA[')) {
    return decodeXmlEntities(trimmed);
  }
  let out = '';
  let pos = 0;
  while (pos < trimmed.length) {
    const start = trimmed.indexOf('<![CDATA[', pos);
    if (start === -1) {
      out += decodeXmlEntities(trimmed.slice(pos));
      break;
    }
    if (start > pos) {
      out += decodeXmlEntities(trimmed.slice(pos, start));
    }
    const end = trimmed.indexOf(']]>', start + 9);
    if (end === -1) {
      out += trimmed.slice(start + 9);
      break;
    }
    out += trimmed.slice(start + 9, end);
    pos = end + 3;
  }
  return out.trim();
}

function extractTagRaw(xml, localTag) {
  // Exclude self-closing tags (<tag/>) so empty tags never swallow following elements
  const re = new RegExp(
    `<(?:[a-zA-Z0-9_-]+:)?${localTag}(?:\\s[^>]*)?(?<!\\/)>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${localTag}>`,
    'i'
  );
  const m = xml.match(re);
  return m ? m[1] : null;
}

function extractTagContent(xml, localTag) {
  const raw = extractTagRaw(xml, localTag);
  return raw !== null ? unwrapXmlText(raw) : null;
}

function extractAllTagsRaw(xml, localTag) {
  const re = new RegExp(
    `<(?:[a-zA-Z0-9_-]+:)?${localTag}(?:\\s[^>]*)?(?<!\\/)>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${localTag}>`,
    'gi'
  );
  const out = [];
  let m;
  while ((m = re.exec(xml)) !== null) {
    out.push(m[1]);
  }
  return out;
}

function resolveHref(baseUrl, href) {
  if (!href) return null;
  // Always pass through new URL() so default :443 port and relative paths normalize identically
  return new URL(href.trim(), baseUrl).toString();
}

function normalizeUrlForCompare(url) {
  return url.replace(/\/+$/, '');
}

function formatCaldavUtc(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    date.getUTCFullYear() +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    'T' +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    'Z'
  );
}

/**
 * Execute a WebDAV/CalDAV request with manual redirect handling so Node 20 Undici
 * does NOT strip the Authorization header on Apple's caldav.icloud.com -> pXX-caldav.icloud.com redirect.
 */
async function davRequest(startUrl, { method, depth = '0', authHeader, body }) {
  let currentUrl = startUrl;

  for (let hop = 0; hop < 6; hop++) {
    const parsed = new URL(currentUrl);
    const headers = {
      Depth: depth,
      'Content-Type': 'application/xml; charset=utf-8',
      'User-Agent': 'kindle-trmnl/1.0',
    };
    if (authHeader) headers.Authorization = authHeader;

    const res = await fetch(currentUrl, {
      method,
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
    });

    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get('location');
      if (!loc) {
        throw new Error(`CalDAV redirect (${res.status}) without Location header from ${currentUrl}`);
      }
      const next = new URL(loc, currentUrl);
      const safeForAuth =
        next.protocol === 'https:' &&
        (next.origin === parsed.origin || next.hostname === 'icloud.com' || next.hostname.endsWith('.icloud.com'));
      if (!safeForAuth) {
        throw new Error(`Refusing to forward iCloud credentials to unexpected host: ${next.origin}`);
      }
      // Consume/discard redirect body to avoid leaking sockets
      try { await res.arrayBuffer(); } catch {}
      currentUrl = next.toString();
      continue;
    }

    const text = await res.text();
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        `iCloud auth failed (HTTP ${res.status}) — verify your Apple ID email and App-Specific Password from account.apple.com`
      );
    }
    if (!res.ok && res.status !== 207) {
      throw new Error(`CalDAV ${method} ${currentUrl} failed with HTTP ${res.status}`);
    }
    return { url: currentUrl, status: res.status, text };
  }

  throw new Error(`Too many CalDAV redirects starting from ${startUrl}`);
}

async function discoverIcloudCalendars(appleId, appPassword) {
  const key = crypto.createHash('sha256').update(`${appleId}:${appPassword}`).digest('hex');
  const now = Date.now();
  if (discoveredHome.key === key && discoveredHome.calendars.length > 0 && now - discoveredHome.discoveredAt < 6 * 3600_000) {
    return discoveredHome.calendars;
  }

  const authHeader = 'Basic ' + Buffer.from(`${appleId}:${appPassword}`).toString('base64');

  // Step 1: Discover current-user-principal
  const step1 = await davRequest(ICLOUD_CALDAV_ROOT, {
    method: 'PROPFIND',
    depth: '0',
    authHeader,
    body: `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:">
  <d:prop><d:current-user-principal/></d:prop>
</d:propfind>`,
  });

  const principalBlock = extractTagRaw(step1.text, 'current-user-principal');
  const principalHref = principalBlock ? extractTagContent(principalBlock, 'href') : null;
  if (!principalHref) {
    throw new Error('iCloud CalDAV: could not discover user principal (check Apple ID & App-Specific Password)');
  }
  const principalUrl = resolveHref(step1.url, principalHref);

  // Step 2: Discover calendar-home-set
  const step2 = await davRequest(principalUrl, {
    method: 'PROPFIND',
    depth: '0',
    authHeader,
    body: `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop><c:calendar-home-set/></d:prop>
</d:propfind>`,
  });

  const homeBlock = extractTagRaw(step2.text, 'calendar-home-set');
  const homeHref = homeBlock ? extractTagContent(homeBlock, 'href') : null;
  if (!homeHref) {
    throw new Error('iCloud CalDAV: could not discover calendar-home-set');
  }
  const homeUrl = resolveHref(step2.url, homeHref);

  // Step 3: Enumerate calendars
  const step3 = await davRequest(homeUrl, {
    method: 'PROPFIND',
    depth: '1',
    authHeader,
    body: `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <d:resourcetype/>
    <d:displayname/>
    <c:supported-calendar-component-set/>
  </d:prop>
</d:propfind>`,
  });

  const responses = extractAllTagsRaw(step3.text, 'response');
  const calendars = [];
  const normHome = normalizeUrlForCompare(homeUrl);

  for (const resp of responses) {
    const href = extractTagContent(resp, 'href');
    if (!href) continue;

    // Strictly check <calendar> inside <resourcetype> (avoids matching <calendar-color> / <calendar-home-set>)
    const resourceType = extractTagRaw(resp, 'resourcetype') || '';
    const isCalendar = /<(?:[a-zA-Z0-9_-]+:)?calendar(?:\s[^>]*)?\/?>/i.test(resourceType);
    if (!isCalendar) continue;

    // Per RFC 4791, absence of supported-calendar-component-set (or empty 404 propstat) means all components supported.
    // Only filter out collections that explicitly declare <comp name="..."> WITHOUT VEVENT (e.g. VTODO-only Reminders).
    const compSet = extractTagRaw(resp, 'supported-calendar-component-set') || '';
    const hasExplicitComps = /<(?:[a-zA-Z0-9_-]+:)?comp\b/i.test(compSet);
    if (hasExplicitComps && !/name=["']VEVENT["']/i.test(compSet)) continue;

    const displayName = extractTagContent(resp, 'displayname') || 'iCloud';
    const fullUrl = resolveHref(step3.url, href);
    if (normalizeUrlForCompare(fullUrl) === normHome) continue;

    calendars.push({ name: displayName, url: fullUrl });
  }

  discoveredHome = { key, homeUrl, calendars, discoveredAt: now };
  return calendars;
}

async function fetchIcloudEvents(icloudCfg, { windowStart, windowEnd, timezone }) {
  const { appleId, appPassword, includeCalendars = [], excludeCalendars = [] } = icloudCfg;
  if (!appleId || !appPassword) {
    throw new Error('iCloud enabled, but appleId or appPassword is missing');
  }

  const authHeader = 'Basic ' + Buffer.from(`${appleId}:${appPassword}`).toString('base64');
  const allCals = await discoverIcloudCalendars(appleId, appPassword);

  const includeLower = includeCalendars.map((s) => s.toLowerCase());
  const excludeLower = excludeCalendars.map((s) => s.toLowerCase());

  const targetCals = allCals.filter((c) => {
    const lower = c.name.toLowerCase();
    if (includeLower.length > 0 && !includeLower.includes(lower)) return false;
    if (excludeLower.includes(lower)) return false;
    return true;
  });

  const startStr = formatCaldavUtc(windowStart);
  const endStr = formatCaldavUtc(windowEnd);
  const reportBody = `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <d:getetag/>
    <c:calendar-data/>
  </d:prop>
  <c:filter>
    <c:comp-filter name="VCALENDAR">
      <c:comp-filter name="VEVENT">
        <c:time-range start="${startStr}" end="${endStr}"/>
      </c:comp-filter>
    </c:comp-filter>
  </c:filter>
</c:calendar-query>`;

  const events = [];
  const activeNames = [];
  const calErrors = [];
  let lastErr = null;

  for (const cal of targetCals) {
    try {
      const rep = await davRequest(cal.url, {
        method: 'REPORT',
        depth: '1',
        authHeader,
        body: reportBody,
      });
      activeNames.push(cal.name);
      const icsBlobs = extractAllTagsRaw(rep.text, 'calendar-data');
      for (const blob of icsBlobs) {
        const icsText = unwrapXmlText(blob);
        const parsed = parseIcsEvents(icsText, {
          calendarName: cal.name,
          timezone,
          windowStart,
          windowEnd,
        });
        events.push(...parsed);
      }
    } catch (err) {
      lastErr = err;
      calErrors.push(`iCloud "${cal.name}": ${err.message}`);
      console.error(`[caldav] Error reading calendar "${cal.name}":`, err.message);
    }
  }

  // If every calendar REPORT failed (e.g., revoked App-Specific Password or outage),
  // clear cached discovery and rethrow so getCalendarData preserves stale cache / shows ERROR.
  if (targetCals.length > 0 && activeNames.length === 0 && lastErr) {
    discoveredHome = { key: '', homeUrl: '', calendars: [], discoveredAt: 0 };
    throw lastErr;
  }

  return { events, calendars: activeNames, errors: calErrors };
}

async function readTextLimited(res, maxBytes = 5 * 1024 * 1024) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error(`ICS feed exceeded ${Math.round(maxBytes / (1024 * 1024))} MB size limit`);
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function fetchPublicIcsFeed(feed, { windowStart, windowEnd, timezone }) {
  let currentUrl = validateFeedUrl(feed.url).replace(/^webcal:\/\//i, 'https://');

  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(currentUrl, {
      headers: { 'User-Agent': 'kindle-trmnl/1.0' },
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
    });

    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get('location');
      if (!loc) throw new Error(`ICS feed "${feed.name}" redirected without Location header`);
      try { await res.arrayBuffer(); } catch {}
      const resolved = new URL(loc, currentUrl).toString();
      currentUrl = validateFeedUrl(resolved).replace(/^webcal:\/\//i, 'https://');
      continue;
    }

    if (!res.ok) {
      throw new Error(`ICS feed "${feed.name}" failed with HTTP ${res.status}`);
    }
    const text = await readTextLimited(res);
    return parseIcsEvents(text, {
      calendarName: feed.name || 'Calendar',
      timezone,
      windowStart,
      windowEnd,
    });
  }

  throw new Error(`ICS feed "${feed.name}" exceeded redirect limit`);
}

/**
 * Generate clean realistic sample events anchored to "today" in the user's timezone,
 * so the dashboard looks sharp immediately before iCloud credentials are added.
 */
export function buildDemoCalendarData(timezone) {
  const now = new Date();
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = {};
  for (const p of dtf.formatToParts(now)) parts[p.type] = Number(p.value);
  const { year: y, month: mo, day: d } = parts;

  const at = (dayOffset, h, mi = 0) => {
    const dt = new Date(Date.UTC(y, mo - 1, d + dayOffset));
    return zonedWallTimeToUtc(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate(), h, mi, 0, timezone);
  };

  const allDay = (dayOffset) => {
    const start = at(dayOffset, 0, 0);
    const end = at(dayOffset + 1, 0, 0);
    return { start, end, allDay: true };
  };

  return {
    source: 'Demo Calendar (configure iCloud in config.json)',
    isDemo: true,
    calendars: ['Personal', 'Work', 'Family'],
    events: [
      {
        uid: 'demo-0',
        title: 'Bin Collection (Recycling)',
        location: '',
        calendar: 'Home',
        ...allDay(0),
      },
      {
        uid: 'demo-1',
        title: 'Morning Stand-up & Sprint Sync',
        location: 'Zoom',
        calendar: 'Work',
        start: at(0, 9, 30),
        end: at(0, 10, 0),
        allDay: false,
      },
      {
        uid: 'demo-2',
        title: 'Dentist Checkup',
        location: 'High Street Dental',
        calendar: 'Personal',
        start: at(0, 11, 30),
        end: at(0, 12, 15),
        allDay: false,
      },
      {
        uid: 'demo-3',
        title: 'Design Review — Q1 Roadmap',
        location: 'Studio B',
        calendar: 'Work',
        start: at(0, 14, 0),
        end: at(0, 15, 0),
        allDay: false,
      },
      {
        uid: 'demo-4',
        title: 'Pick up Groceries',
        location: 'Waitrose',
        calendar: 'Family',
        start: at(0, 17, 45),
        end: at(0, 18, 30),
        allDay: false,
      },
      {
        uid: 'demo-5',
        title: 'Dinner with Sarah & Tom',
        location: 'The Olive Tree',
        calendar: 'Family',
        start: at(0, 19, 30),
        end: at(0, 21, 30),
        allDay: false,
      },
      {
        uid: 'demo-6',
        title: 'Gym — Upper Body',
        location: 'PureGym',
        calendar: 'Personal',
        start: at(1, 7, 30),
        end: at(1, 8, 30),
        allDay: false,
      },
      {
        uid: 'demo-7',
        title: 'Product Architecture Deep Dive',
        location: 'Meeting Room 3',
        calendar: 'Work',
        start: at(1, 10, 30),
        end: at(1, 12, 0),
        allDay: false,
      },
      {
        uid: 'demo-8',
        title: 'Car MOT Due',
        location: 'Kwik Fit',
        calendar: 'Home',
        start: at(2, 9, 0),
        end: at(2, 10, 30),
        allDay: false,
      },
      {
        uid: 'demo-9',
        title: 'Alex’s Birthday',
        location: '',
        calendar: 'Family',
        ...allDay(3),
      },
      {
        uid: 'demo-10',
        title: 'Weekend Farmers Market',
        location: 'Town Square',
        calendar: 'Family',
        start: at(4, 10, 0),
        end: at(4, 12, 0),
        allDay: false,
      },
      {
        uid: 'demo-11',
        title: 'Sunday Roast at Mum’s',
        location: 'Bristol',
        calendar: 'Family',
        start: at(5, 13, 0),
        end: at(5, 16, 0),
        allDay: false,
      },
    ],
  };
}

/**
 * Source-aware event deduplication:
 * - Preserves separate appointments that share identical title & start time across calendars or UIDs.
 * - Deduplicates identical same-source UIDs, and avoids duplicating built-in UK Bank Holidays
 *   when the user's own calendar already contains the same all-day holiday on that date.
 */
export function dedupeCalendarEvents(allEvents) {
  const seenUid = new Set();
  const seenNonBhAllDay = new Set();
  const deduped = [];

  // Pass 1: keep all non-"Bank Holiday" events (deduped only by calendar + uid)
  for (const ev of allEvents) {
    if (ev.calendar === 'Bank Holiday') continue;
    const uidKey = `${ev.calendar}|${ev.uid}`;
    if (seenUid.has(uidKey)) continue;
    seenUid.add(uidKey);
    deduped.push(ev);
    if (ev.allDay) {
      const normTitle = ev.title.toLowerCase().replace(/[’']/g, "'").trim();
      seenNonBhAllDay.add(`${normTitle}|${ev.start.getTime()}`);
    }
  }

  // Pass 2: add built-in UK Bank Holidays unless already present as an all-day event with same title & date
  for (const ev of allEvents) {
    if (ev.calendar !== 'Bank Holiday') continue;
    const uidKey = `${ev.calendar}|${ev.uid}`;
    if (seenUid.has(uidKey)) continue;
    const normTitle = ev.title.toLowerCase().replace(/[’']/g, "'").trim();
    if (ev.allDay && seenNonBhAllDay.has(`${normTitle}|${ev.start.getTime()}`)) continue;
    seenUid.add(uidKey);
    deduped.push(ev);
  }

  deduped.sort((a, b) => {
    const diff = a.start.getTime() - b.start.getTime();
    if (diff !== 0) return diff;
    if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
  return deduped;
}

export async function getCalendarData(cfg, { force = false } = {}) {
  const timezone = cfg.display.timezone;
  const cacheMs = (cfg.calendar.cacheMinutes || 5) * 60_000;
  const now = Date.now();
  const daysAhead = cfg.calendar.daysAhead || 10;
  const windowStart = new Date(now - 24 * 3600_000);
  const windowEnd = new Date(now + (daysAhead + 1) * 24 * 3600_000);

  const icloudEnabled = Boolean(cfg.calendar.icloud?.enabled);
  const hasIcloud = Boolean(icloudEnabled && cfg.calendar.icloud.appleId && cfg.calendar.icloud.appPassword);
  const activeFeeds = (cfg.calendar.icsFeeds || []).filter((f) => f.enabled && f.url);
  const includeUkHolidays = Boolean(cfg.calendar.ukBankHolidays);

  if (cfg.demoMode || (!icloudEnabled && activeFeeds.length === 0 && !includeUkHolidays)) {
    const demo = buildDemoCalendarData(timezone);
    if (includeUkHolidays) {
      const holidays = await getUkBankHolidays({ timezone, windowStart, windowEnd, allowRemote: !cfg.demoMode });
      demo.events = dedupeCalendarEvents([...demo.events, ...holidays]);
      if (!demo.calendars.includes('Bank Holiday')) demo.calendars.push('Bank Holiday');
    }
    return demo;
  }

  const cacheKey = crypto
    .createHash('sha256')
    .update(JSON.stringify({
      tz: timezone,
      days: daysAhead,
      ukBankHolidays: includeUkHolidays,
      icloud: cfg.calendar.icloud,
      feeds: activeFeeds,
    }))
    .digest('hex');

  if (cache.data && cache.key === cacheKey && cache.data.status === 'ok') {
    const age = now - cache.fetchedAt;
    if ((!force && age < cacheMs) || (force && age < FORCE_COALESCE_MS)) {
      return cache.data;
    }
  }

  if (inFlightCalendar.has(cacheKey)) {
    return inFlightCalendar.get(cacheKey);
  }

  const job = (async () => {
    const allEvents = [];
    const calendarNames = [];
    const errors = [];

    if (icloudEnabled && !hasIcloud) {
      errors.push('iCloud enabled, but Apple ID or App-Specific Password is missing');
    } else if (hasIcloud) {
      try {
        const res = await fetchIcloudEvents(cfg.calendar.icloud, { windowStart, windowEnd, timezone });
        allEvents.push(...res.events);
        calendarNames.push(...res.calendars);
        if (Array.isArray(res.errors) && res.errors.length > 0) {
          errors.push(...res.errors);
        }
      } catch (err) {
        console.error('[calendar] iCloud CalDAV error:', err.message);
        errors.push(`iCloud: ${err.message}`);
      }
    }

    for (const feed of activeFeeds) {
      try {
        const evs = await fetchPublicIcsFeed(feed, { windowStart, windowEnd, timezone });
        allEvents.push(...evs);
        calendarNames.push(feed.name || 'ICS');
      } catch (err) {
        console.error(`[calendar] Feed error (${feed.name}):`, err.message);
        errors.push(`${feed.name}: ${err.message}`);
      }
    }

    if (includeUkHolidays) {
      try {
        const holidays = await getUkBankHolidays({ timezone, windowStart, windowEnd });
        allEvents.push(...holidays);
        calendarNames.push('Bank Holiday');
      } catch (err) {
        console.error('[calendar] UK Bank Holidays error:', err.message);
      }
    }

    // If any live source failed and we have a healthy cached snapshot for the same config,
    // keep showing that complete cached snapshot (marked CACHED) instead of a degraded partial list!
    if (errors.length > 0 && cache.data && cache.key === cacheKey && cache.data.status === 'ok') {
      return { ...cache.data, status: 'cached', warning: errors[0] };
    }

    const deduped = dedupeCalendarEvents(allEvents);

    const data = {
      source: icloudEnabled ? 'iCloud Calendar' : activeFeeds.length > 0 ? 'ICS Feeds' : 'England Bank Holidays',
      isDemo: false,
      status: errors.length > 0 && deduped.length === 0 ? 'error' : errors.length > 0 ? 'partial' : 'ok',
      calendars: [...new Set(calendarNames)],
      events: deduped,
      warning: errors.length > 0 ? errors[0] : null,
    };

    // Only cache healthy results so degraded/partial fetches never poison subsequent reads
    if (errors.length === 0) {
      cache = { key: cacheKey, fetchedAt: Date.now(), data };
    }
    return data;
  })();

  inFlightCalendar.set(cacheKey, job);
  try {
    return await job;
  } finally {
    if (inFlightCalendar.get(cacheKey) === job) {
      inFlightCalendar.delete(cacheKey);
    }
  }
}

export async function testIcloudConnection(appleId, appPassword) {
  if (!appleId || !appPassword) {
    throw new Error('Both Apple ID email and App-Specific Password are required');
  }
  // Force a fresh discovery when testing credentials
  discoveredHome = { key: '', homeUrl: '', calendars: [], discoveredAt: 0 };
  const calendars = await discoverIcloudCalendars(appleId.trim(), appPassword.trim());
  return calendars.map((c) => c.name);
}

export { decodeXmlEntities, unwrapXmlText, extractTagRaw, extractTagContent };
