/**
 * Zero-dependency RFC 5545 iCalendar (.ics) parser + RRULE recurrence expander.
 * Supports iCloud CalDAV VEVENTs, public .ics feeds, timezones (TZID / UTC / floating),
 * DST-safe all-day & multi-day events, multi-value BYMONTHDAY/BYDAY, YEARLY floating
 * holidays (BYMONTH+BYDAY), WKST, EXDATE exclusions, and RECURRENCE-ID overrides.
 */

const DAY_MAP = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

const WINDOWS_TZ_MAP = {
  'GMT Standard Time': 'Europe/London',
  'W. Europe Standard Time': 'Europe/Berlin',
  'Romance Standard Time': 'Europe/Paris',
  'Central Europe Standard Time': 'Europe/Prague',
  'Eastern Standard Time': 'America/New_York',
  'Central Standard Time': 'America/Chicago',
  'Mountain Standard Time': 'America/Denver',
  'Pacific Standard Time': 'America/Los_Angeles',
  'AUS Eastern Standard Time': 'Australia/Sydney',
  'UTC': 'UTC',
};

const dtfCache = new Map();

function getPartsFormatter(timeZone) {
  let fmt = dtfCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    dtfCache.set(timeZone, fmt);
  }
  return fmt;
}

export function normalizeTz(tzid, fallbackTz) {
  if (!tzid) return fallbackTz;
  let cleaned = tzid.replace(/^"|"$/g, '').trim();
  // Handle libical/Apple/Mozilla TZIDs like /apple.com/20231001_1/Europe/London or /freeassociation.sourceforge.net/Tzfile/America/New_York
  const ianaMatch = cleaned.match(/((?:Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)\/[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)?)$/);
  if (ianaMatch) {
    cleaned = ianaMatch[1];
  } else {
    cleaned = cleaned.replace(/^\/[^/]+\/[^/]+\//, '').replace(/^\/[^/]+\//, '');
  }
  const mapped = WINDOWS_TZ_MAP[cleaned] || cleaned;
  try {
    getPartsFormatter(mapped);
    return mapped;
  } catch {
    return fallbackTz;
  }
}

function unfoldLines(icsText) {
  return icsText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n[ \t]/g, '')
    .split('\n');
}

function unescapeIcsText(str) {
  if (!str) return '';
  return str
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

/**
 * Convert wall-clock components in an IANA timezone to a UTC Date accurately across DST.
 */
export function zonedWallTimeToUtc(year, month, day, hour, minute, second, timeZone) {
  const guessUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  if (!timeZone || timeZone === 'UTC') {
    return new Date(guessUtc);
  }

  const dtf = getPartsFormatter(timeZone);
  const getOffsetMs = (utcMs) => {
    const parts = {};
    for (const p of dtf.formatToParts(new Date(utcMs))) {
      parts[p.type] = Number(p.value);
    }
    const asUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour === 24 ? 0 : parts.hour,
      parts.minute,
      parts.second
    );
    return asUtc - utcMs;
  };

  const off1 = getOffsetMs(guessUtc);
  const adjusted = guessUtc - off1;
  const off2 = getOffsetMs(adjusted);
  return new Date(guessUtc - off2);
}

export function getLocalParts(date, tz) {
  const dtf = getPartsFormatter(tz);
  const p = {};
  for (const part of dtf.formatToParts(date)) {
    p[part.type] = Number(part.value);
  }
  return {
    y: p.year,
    mo: p.month,
    d: p.day,
    h: p.hour === 24 ? 0 : p.hour,
    mi: p.minute,
    s: p.second,
  };
}

function formatYmd(y, mo, d) {
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function parseIcsDate(value, params, defaultTz) {
  const clean = value.trim();
  const isDateOnly = params.VALUE === 'DATE' || /^\d{8}$/.test(clean);

  if (isDateOnly) {
    const m = clean.match(/^(\d{4})(\d{2})(\d{2})/);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    return {
      date: zonedWallTimeToUtc(y, mo, d, 0, 0, 0, defaultTz),
      allDay: true,
      ymd: formatYmd(y, mo, d),
      parts: { y, mo, d, h: 0, mi: 0, s: 0 },
      tz: defaultTz,
    };
  }

  const m = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const h = Number(m[4]);
  const mi = Number(m[5]);
  const s = Number(m[6]);
  const isUtc = m[7] === 'Z';
  const tz = isUtc ? 'UTC' : normalizeTz(params.TZID, defaultTz);

  return {
    date: isUtc ? new Date(Date.UTC(y, mo - 1, d, h, mi, s)) : zonedWallTimeToUtc(y, mo, d, h, mi, s, tz),
    allDay: false,
    ymd: formatYmd(y, mo, d),
    parts: { y, mo, d, h, mi, s },
    tz,
  };
}

function parseDurationMs(str) {
  if (!str) return 0;
  const m = str.match(/^(-?)P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return 0;
  const sign = m[1] === '-' ? -1 : 1;
  const weeks = Number(m[2] || 0);
  const days = Number(m[3] || 0);
  const hours = Number(m[4] || 0);
  const mins = Number(m[5] || 0);
  const secs = Number(m[6] || 0);
  return sign * (((weeks * 7 + days) * 86400) + hours * 3600 + mins * 60 + secs) * 1000;
}

function parseDurationDays(str) {
  if (!str) return 1;
  const m = str.match(/^P(?:(\d+)W)?(?:(\d+)D)?/);
  if (!m) return 1;
  const days = Number(m[1] || 0) * 7 + Number(m[2] || 0);
  return Math.max(1, days);
}

function parsePropLine(line) {
  let inQuotes = false;
  let colonIdx = -1;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') inQuotes = !inQuotes;
    else if (line[i] === ':' && !inQuotes) {
      colonIdx = i;
      break;
    }
  }
  if (colonIdx === -1) return null;

  const left = line.slice(0, colonIdx);
  const value = line.slice(colonIdx + 1);
  const segs = left.split(';');
  const name = segs[0].toUpperCase();
  const params = {};
  for (let i = 1; i < segs.length; i++) {
    const eq = segs[i].indexOf('=');
    if (eq > 0) {
      const k = segs[i].slice(0, eq).toUpperCase();
      const v = segs[i].slice(eq + 1).replace(/^"|"$/g, '');
      params[k] = v;
    }
  }
  return { name, params, value };
}

function parseRRule(rruleStr) {
  const rule = {};
  for (const part of rruleStr.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    rule[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1).trim();
  }
  return rule;
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function dayOfWeek(year, month, day) {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/**
 * Resolve BYDAY specs (e.g. "MO,FR" or "-1MO" or "2TU,4TU") within a given (year, month).
 */
function resolveMonthlyByDays(year, month, byDayStr) {
  const maxD = daysInMonth(year, month);
  const daySet = new Set();

  for (const spec of byDayStr.split(',')) {
    const m = spec.trim().match(/^(-?\d+)?([A-Z]{2})$/);
    if (!m) continue;
    const targetDow = DAY_MAP[m[2]];
    if (targetDow === undefined) continue;

    const matches = [];
    for (let d = 1; d <= maxD; d++) {
      if (dayOfWeek(year, month, d) === targetDow) matches.push(d);
    }

    if (m[1]) {
      const nth = Number(m[1]);
      const chosen = nth > 0 ? matches[nth - 1] : matches[matches.length + nth];
      if (chosen) daySet.add(chosen);
    } else {
      // Un-prefixed BYDAY (e.g. "MO") means EVERY Monday in the month per RFC 5545
      for (const d of matches) daySet.add(d);
    }
  }

  return [...daySet].sort((a, b) => a - b);
}

function resolveByMonthDay(maxD, byMonthDayStr) {
  const set = new Set();
  for (const rawNum of byMonthDayStr.split(',')) {
    const n = Number(rawNum.trim());
    if (!Number.isFinite(n) || n === 0) continue;
    const d = n > 0 ? n : maxD + 1 + n;
    if (d >= 1 && d <= maxD) set.add(d);
  }
  return [...set].sort((a, b) => a - b);
}

function applyBySetPos(items, bySetPosStr) {
  if (!bySetPosStr || items.length === 0) return items;
  const chosen = [];
  const seen = new Set();
  for (const raw of bySetPosStr.split(',')) {
    const pos = Number(raw.trim());
    if (!Number.isFinite(pos) || pos === 0) continue;
    const idx = pos > 0 ? pos - 1 : items.length + pos;
    if (idx >= 0 && idx < items.length && !seen.has(idx)) {
      seen.add(idx);
      chosen.push(items[idx]);
    }
  }
  return chosen;
}

/**
 * Resolve BYDAY across an entire year (used when FREQ=YEARLY has BYDAY without BYMONTH).
 * Returns sorted [{ mo, d }] pairs.
 */
function resolveYearlyByDays(year, byDayStr) {
  const allDaysInYear = [];
  for (let mo = 1; mo <= 12; mo++) {
    const maxD = daysInMonth(year, mo);
    for (let d = 1; d <= maxD; d++) {
      allDaysInYear.push({ mo, d, dow: dayOfWeek(year, mo, d) });
    }
  }

  const picked = new Map();
  for (const spec of byDayStr.split(',')) {
    const m = spec.trim().match(/^(-?\d+)?([A-Z]{2})$/);
    if (!m) continue;
    const targetDow = DAY_MAP[m[2]];
    if (targetDow === undefined) continue;

    const matches = allDaysInYear.filter((x) => x.dow === targetDow);
    if (m[1]) {
      const nth = Number(m[1]);
      const item = nth > 0 ? matches[nth - 1] : matches[matches.length + nth];
      if (item) picked.set(item.mo * 100 + item.d, { mo: item.mo, d: item.d });
    } else {
      for (const item of matches) picked.set(item.mo * 100 + item.d, { mo: item.mo, d: item.d });
    }
  }
  return [...picked.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
}

/**
 * Expand a recurring VEVENT's RRULE into start occurrences overlapping [windowStart, windowEnd].
 */
function expandRRule(ev, windowStart, windowEnd, defaultTz) {
  const rule = parseRRule(ev.rrule);
  const freq = rule.FREQ;
  if (!freq) return [{ date: ev.start.date, parts: ev.start.parts }];

  const interval = Math.max(1, Number(rule.INTERVAL || 1));
  const count = rule.COUNT ? Number(rule.COUNT) : Infinity;
  const tz = ev.start.tz || defaultTz;

  let until = Infinity;
  if (rule.UNTIL) {
    const parsedUntil = parseIcsDate(rule.UNTIL, {}, tz);
    if (parsedUntil) {
      if (parsedUntil.allDay) {
        // End of local day (DST-safe: start of next local day minus 1ms)
        const nextDay = zonedWallTimeToUtc(
          parsedUntil.parts.y,
          parsedUntil.parts.mo,
          parsedUntil.parts.d + 1,
          0, 0, 0,
          tz
        );
        until = nextDay.getTime() - 1;
      } else {
        until = parsedUntil.date.getTime();
      }
    }
  }

  const maxTime = Math.min(windowEnd.getTime(), until);
  const minTime = windowStart.getTime() - Math.max(ev.durationMs, ev.allDay ? ev.daySpan * 90000_000 : 0);
  const base = ev.start.parts;
  const occurrences = [];

  const makeOcc = (y, mo, d) => ({
    date: zonedWallTimeToUtc(y, mo, d, base.h, base.mi, base.s, tz),
    parts: { y, mo, d, h: base.h, mi: base.mi, s: base.s },
  });

  let emitted = 0;
  const MAX_ITERATIONS = 5000;

  if (freq === 'DAILY') {
    const startDay = Date.UTC(base.y, base.mo - 1, base.d);
    let step = 0;
    if (!Number.isFinite(count) && startDay < minTime - 86400000 * 2) {
      const daysDiff = Math.floor((minTime - startDay) / 86400000);
      step = Math.max(0, Math.floor(daysDiff / interval) - 1);
    }
    for (let iter = 0; iter < MAX_ITERATIONS && emitted < count; iter++, step++) {
      const cur = new Date(startDay + step * interval * 86400000);
      const occ = makeOcc(cur.getUTCFullYear(), cur.getUTCMonth() + 1, cur.getUTCDate());
      const t = occ.date.getTime();
      if (t > maxTime) break;
      emitted++;
      if (t >= minTime) occurrences.push(occ);
    }
  } else if (freq === 'WEEKLY') {
    const wkst = rule.WKST && DAY_MAP[rule.WKST] !== undefined ? DAY_MAP[rule.WKST] : 1; // RFC 5545 default: MO
    const byDays = rule.BYDAY
      ? rule.BYDAY.split(',').map((s) => DAY_MAP[s.trim().slice(-2)]).filter((d) => d !== undefined)
      : [dayOfWeek(base.y, base.mo, base.d)];
    // Order days relative to WKST so emitted order is strictly chronological within each week
    const offsets = [...new Set(byDays.map((dow) => (dow - wkst + 7) % 7))].sort((a, b) => a - b);

    const startDayUtc = Date.UTC(base.y, base.mo - 1, base.d);
    const startOffset = (dayOfWeek(base.y, base.mo, base.d) - wkst + 7) % 7;
    const week0Start = startDayUtc - startOffset * 86400000;

    let weekStep = 0;
    if (!Number.isFinite(count) && week0Start < minTime - 86400000 * 14) {
      const weeksDiff = Math.floor((minTime - week0Start) / (7 * 86400000));
      weekStep = Math.max(0, Math.floor(weeksDiff / interval) - 1);
    }

    for (let iter = 0; iter < MAX_ITERATIONS && emitted < count; iter++, weekStep++) {
      const weekStart = week0Start + weekStep * interval * 7 * 86400000;
      if (weekStart > maxTime + 86400000 * 7) break;
      for (const off of offsets) {
        const cur = new Date(weekStart + off * 86400000);
        const occ = makeOcc(cur.getUTCFullYear(), cur.getUTCMonth() + 1, cur.getUTCDate());
        const t = occ.date.getTime();
        if (t < ev.start.date.getTime()) continue;
        if (t > maxTime || emitted >= count) break;
        emitted++;
        if (t >= minTime) occurrences.push(occ);
      }
    }
  } else if (freq === 'MONTHLY') {
    for (let step = 0; step < MAX_ITERATIONS && emitted < count; step++) {
      const totalMonths = (base.y * 12 + (base.mo - 1)) + step * interval;
      const y = Math.floor(totalMonths / 12);
      const mo = (totalMonths % 12) + 1;
      const maxD = daysInMonth(y, mo);

      let targetDays = [];
      if (rule.BYDAY && rule.BYMONTHDAY) {
        const byDaySet = new Set(resolveMonthlyByDays(y, mo, rule.BYDAY));
        targetDays = resolveByMonthDay(maxD, rule.BYMONTHDAY).filter((d) => byDaySet.has(d));
      } else if (rule.BYDAY) {
        targetDays = resolveMonthlyByDays(y, mo, rule.BYDAY);
      } else if (rule.BYMONTHDAY) {
        targetDays = resolveByMonthDay(maxD, rule.BYMONTHDAY);
      } else if (base.d <= maxD) {
        targetDays = [base.d];
      }

      if (rule.BYSETPOS) {
        targetDays = applyBySetPos(targetDays, rule.BYSETPOS);
      }

      if (Date.UTC(y, mo - 1, 1) > maxTime + 86400000 * 2) break;

      for (const targetDay of targetDays) {
        const occ = makeOcc(y, mo, targetDay);
        const t = occ.date.getTime();
        if (t < ev.start.date.getTime()) continue;
        if (t > maxTime || emitted >= count) break;
        emitted++;
        if (t >= minTime) occurrences.push(occ);
      }
    }
  } else if (freq === 'YEARLY') {
    const hasByMonth = Boolean(rule.BYMONTH);
    const months = hasByMonth
      ? [...new Set(rule.BYMONTH.split(',').map((s) => Number(s.trim())).filter((m) => m >= 1 && m <= 12))].sort((a, b) => a - b)
      : [base.mo];

    let stopYearly = false;
    for (let step = 0; step < 300 && emitted < count && !stopYearly; step++) {
      const y = base.y + step * interval;
      if (Date.UTC(y, 0, 1) > maxTime + 86400000 * 2) break;

      let yearCandidates = [];
      if (!hasByMonth && rule.BYDAY) {
        yearCandidates = resolveYearlyByDays(y, rule.BYDAY);
        if (rule.BYMONTHDAY) {
          yearCandidates = yearCandidates.filter(({ mo, d }) => {
            const allowed = new Set(resolveByMonthDay(daysInMonth(y, mo), rule.BYMONTHDAY));
            return allowed.has(d);
          });
        }
      } else {
        for (const mo of months) {
          const maxD = daysInMonth(y, mo);
          let targetDays = [];
          if (rule.BYDAY && rule.BYMONTHDAY) {
            const byDaySet = new Set(resolveMonthlyByDays(y, mo, rule.BYDAY));
            targetDays = resolveByMonthDay(maxD, rule.BYMONTHDAY).filter((d) => byDaySet.has(d));
          } else if (rule.BYDAY) {
            targetDays = resolveMonthlyByDays(y, mo, rule.BYDAY);
          } else if (rule.BYMONTHDAY) {
            targetDays = resolveByMonthDay(maxD, rule.BYMONTHDAY);
          } else if (base.d <= maxD) {
            targetDays = [base.d];
          }
          for (const d of targetDays) yearCandidates.push({ mo, d });
        }
      }

      if (rule.BYSETPOS) {
        yearCandidates = applyBySetPos(yearCandidates, rule.BYSETPOS);
      }

      for (const { mo, d: targetDay } of yearCandidates) {
        const occ = makeOcc(y, mo, targetDay);
        const t = occ.date.getTime();
        if (t < ev.start.date.getTime()) continue;
        if (t > maxTime || emitted >= count) {
          stopYearly = true;
          break;
        }
        emitted++;
        if (t >= minTime) occurrences.push(occ);
      }
    }
  } else {
    return [{ date: ev.start.date, parts: ev.start.parts }];
  }

  return occurrences;
}

/**
 * Parse raw ICS text and return normalized event instances overlapping [windowStart, windowEnd].
 */
export function parseIcsEvents(icsText, { calendarName = 'Calendar', timezone = 'UTC', windowStart, windowEnd }) {
  const lines = unfoldLines(icsText);
  const rawEvents = [];
  let current = null;
  let inAlarm = false;

  for (const line of lines) {
    if (!line) continue;
    if (line === 'BEGIN:VALARM') { inAlarm = true; continue; }
    if (line === 'END:VALARM') { inAlarm = false; continue; }
    if (inAlarm) continue;

    if (line === 'BEGIN:VEVENT') {
      current = { exdateProps: [], rdateProps: [] };
      continue;
    }
    if (line === 'END:VEVENT') {
      if (current && current.dtstart) {
        rawEvents.push(current);
      }
      current = null;
      continue;
    }
    if (!current) continue;

    const prop = parsePropLine(line);
    if (!prop) continue;

    switch (prop.name) {
      case 'UID': current.uid = prop.value.trim(); break;
      case 'SUMMARY': current.summary = unescapeIcsText(prop.value); break;
      case 'LOCATION': current.location = unescapeIcsText(prop.value); break;
      case 'STATUS': current.status = prop.value.trim().toUpperCase(); break;
      case 'DTSTART': current.dtstart = prop; break;
      case 'DTEND': current.dtend = prop; break;
      case 'DURATION': current.duration = prop.value.trim(); break;
      case 'RRULE': current.rrule = prop.value.trim(); break;
      case 'RDATE': current.rdateProps.push(prop); break;
      case 'RECURRENCE-ID': current.recurrenceId = prop; break;
      case 'EXDATE': current.exdateProps.push(prop); break;
    }
  }

  // Collect master DTSTART timezone per UID so floating RECURRENCE-IDs resolve in the master TZ
  const masterTzByUid = new Map();
  for (const raw of rawEvents) {
    if (raw.uid && !raw.recurrenceId && raw.dtstart) {
      const s = parseIcsDate(raw.dtstart.value, raw.dtstart.params, timezone);
      if (s) masterTzByUid.set(raw.uid, s.tz);
    }
  }

  // Track RECURRENCE-ID overrides so we don't emit duplicates for modified instances
  const overrideKeys = new Set();
  const overrideDateOnlyKeys = new Set();
  for (const raw of rawEvents) {
    if (raw.recurrenceId && raw.uid) {
      const recTz = masterTzByUid.get(raw.uid) || timezone;
      const rec = parseIcsDate(raw.recurrenceId.value, raw.recurrenceId.params, recTz);
      if (rec) {
        overrideKeys.add(`${raw.uid}::${rec.date.getTime()}`);
        const lp = getLocalParts(rec.date, timezone);
        const localYmd = formatYmd(lp.y, lp.mo, lp.d);
        if (rec.allDay) {
          overrideDateOnlyKeys.add(`${raw.uid}::${rec.ymd}`);
          overrideDateOnlyKeys.add(`${raw.uid}::${localYmd}`);
        } else {
          overrideKeys.add(`${raw.uid}::${localYmd}`);
          overrideKeys.add(`${raw.uid}::${rec.ymd}`);
        }
      }
    }
  }

  const results = [];

  for (const raw of rawEvents) {
    if (raw.status === 'CANCELLED') continue;
    const start = parseIcsDate(raw.dtstart.value, raw.dtstart.params, timezone);
    if (!start) continue;

    let daySpan = 1;
    let endDate = null;

    if (start.allDay) {
      if (raw.dtend) {
        const end = parseIcsDate(raw.dtend.value, raw.dtend.params, timezone);
        if (end) {
          const sUtc = Date.UTC(start.parts.y, start.parts.mo - 1, start.parts.d);
          const eUtc = Date.UTC(end.parts.y, end.parts.mo - 1, end.parts.d);
          daySpan = Math.max(1, Math.round((eUtc - sUtc) / 86400000));
          endDate = zonedWallTimeToUtc(start.parts.y, start.parts.mo, start.parts.d + daySpan, 0, 0, 0, timezone);
        }
      } else if (raw.duration) {
        daySpan = parseDurationDays(raw.duration);
        endDate = zonedWallTimeToUtc(start.parts.y, start.parts.mo, start.parts.d + daySpan, 0, 0, 0, timezone);
      }
      if (!endDate) {
        endDate = zonedWallTimeToUtc(start.parts.y, start.parts.mo, start.parts.d + 1, 0, 0, 0, timezone);
      }
    } else {
      if (raw.dtend) {
        const end = parseIcsDate(raw.dtend.value, raw.dtend.params, start.tz);
        endDate = end ? end.date : null;
      }
      if (!endDate && raw.duration) {
        endDate = new Date(start.date.getTime() + parseDurationMs(raw.duration));
      }
      if (!endDate) {
        endDate = new Date(start.date.getTime() + 3600000);
      }
    }

    const durationMs = Math.max(0, endDate.getTime() - start.date.getTime());

    // Defer EXDATE parsing until start.tz is known; support both timestamp & VALUE=DATE matching
    const exdateMs = new Set();
    const exdateYmds = new Set();
    const exdateDateOnlyYmds = new Set();
    for (const exProp of raw.exdateProps) {
      for (const item of exProp.value.split(',')) {
        const parsed = parseIcsDate(item, exProp.params, start.tz);
        if (parsed) {
          exdateMs.add(parsed.date.getTime());
          exdateYmds.add(parsed.ymd);
          const lp = getLocalParts(parsed.date, timezone);
          const localYmd = formatYmd(lp.y, lp.mo, lp.d);
          exdateYmds.add(localYmd);
          if (parsed.allDay) {
            exdateDateOnlyYmds.add(parsed.ymd);
            exdateDateOnlyYmds.add(localYmd);
          }
        }
      }
    }

    const evObj = {
      uid: raw.uid || `${calendarName}-${start.date.getTime()}`,
      summary: raw.summary || '(Untitled Event)',
      location: raw.location || '',
      calendarName,
      start,
      durationMs,
      daySpan,
      allDay: start.allDay,
      rrule: raw.rrule || null,
      isOverride: Boolean(raw.recurrenceId),
    };

    const occs = evObj.rrule
      ? expandRRule(evObj, windowStart, windowEnd, timezone)
      : [{ date: start.date, parts: start.parts }];

    // Merge RDATE additions (deduped by start timestamp)
    if (raw.rdateProps.length > 0) {
      const seenOccMs = new Set(occs.map((o) => o.date.getTime()));
      for (const rProp of raw.rdateProps) {
        for (const item of rProp.value.split(',')) {
          const parsed = parseIcsDate(item, rProp.params, start.tz);
          if (parsed && !seenOccMs.has(parsed.date.getTime())) {
            seenOccMs.add(parsed.date.getTime());
            occs.push({ date: parsed.date, parts: parsed.parts });
          }
        }
      }
    }

    for (const occ of occs) {
      const occStart = occ.date;
      const occMs = occStart.getTime();
      const occYmd = formatYmd(occ.parts.y, occ.parts.mo, occ.parts.d);
      const lp = getLocalParts(occStart, timezone);
      const localYmd = formatYmd(lp.y, lp.mo, lp.d);

      if (
        exdateMs.has(occMs) ||
        exdateDateOnlyYmds.has(occYmd) ||
        exdateDateOnlyYmds.has(localYmd) ||
        (evObj.allDay && (exdateYmds.has(occYmd) || exdateYmds.has(localYmd)))
      ) {
        continue;
      }

      if (!evObj.isOverride && (evObj.rrule || raw.rdateProps.length > 0)) {
        if (
          overrideKeys.has(`${evObj.uid}::${occMs}`) ||
          overrideDateOnlyKeys.has(`${evObj.uid}::${occYmd}`) ||
          overrideDateOnlyKeys.has(`${evObj.uid}::${localYmd}`) ||
          (evObj.allDay && (overrideKeys.has(`${evObj.uid}::${occYmd}`) || overrideKeys.has(`${evObj.uid}::${localYmd}`)))
        ) {
          continue;
        }
      }

      // DST-safe all-day end boundary
      const occEnd = evObj.allDay
        ? zonedWallTimeToUtc(occ.parts.y, occ.parts.mo, occ.parts.d + evObj.daySpan, 0, 0, 0, timezone)
        : new Date(occMs + durationMs);

      if (occEnd.getTime() <= windowStart.getTime() || occStart.getTime() >= windowEnd.getTime()) {
        continue;
      }

      results.push({
        uid: `${evObj.uid}@${occMs}`,
        title: evObj.summary,
        location: evObj.location,
        calendar: calendarName,
        start: occStart,
        end: occEnd,
        allDay: evObj.allDay,
        daySpan: evObj.allDay ? evObj.daySpan : 1,
      });
    }
  }

  return results;
}
