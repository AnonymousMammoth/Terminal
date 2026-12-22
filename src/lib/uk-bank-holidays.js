/**
 * Official England & Wales Bank Holidays (2026–2028 built-in + live GOV.UK API sync).
 * Built-in dates guarantee instant offline accuracy; live sync from
 * https://www.gov.uk/bank-holidays.json automatically covers future years & special holidays.
 */
import { zonedWallTimeToUtc } from './ics-parser.js';

const GOV_UK_URL = 'https://www.gov.uk/bank-holidays.json';
const CACHE_TTL_MS = 24 * 3600_000;
const FAIL_COOLDOWN_MS = 15 * 60_000;

export const BUILTIN_ENGLAND_BANK_HOLIDAYS = [
  // 2026 — England & Wales
  { date: '2026-01-01', title: 'New Year’s Day' },
  { date: '2026-04-03', title: 'Good Friday' },
  { date: '2026-04-06', title: 'Easter Monday' },
  { date: '2026-05-04', title: 'Early May bank holiday' },
  { date: '2026-05-25', title: 'Spring bank holiday' },
  { date: '2026-08-31', title: 'Summer bank holiday' },
  { date: '2026-12-25', title: 'Christmas Day' },
  { date: '2026-12-28', title: 'Boxing Day (substitute day)' },

  // 2027 — England & Wales
  { date: '2027-01-01', title: 'New Year’s Day' },
  { date: '2027-03-26', title: 'Good Friday' },
  { date: '2027-03-29', title: 'Easter Monday' },
  { date: '2027-05-03', title: 'Early May bank holiday' },
  { date: '2027-05-31', title: 'Spring bank holiday' },
  { date: '2027-08-30', title: 'Summer bank holiday' },
  { date: '2027-12-27', title: 'Christmas Day (substitute day)' },
  { date: '2027-12-28', title: 'Boxing Day (substitute day)' },

  // 2028 — England & Wales
  { date: '2028-01-03', title: 'New Year’s Day (substitute day)' },
  { date: '2028-04-14', title: 'Good Friday' },
  { date: '2028-04-17', title: 'Easter Monday' },
  { date: '2028-05-01', title: 'Early May bank holiday' },
  { date: '2028-05-29', title: 'Spring bank holiday' },
  { date: '2028-08-28', title: 'Summer bank holiday' },
  { date: '2028-12-25', title: 'Christmas Day' },
  { date: '2028-12-26', title: 'Boxing Day' },
];

let govCache = {
  fetchedAt: 0,
  failedAt: 0,
  events: null,
};
let inFlightGov = null;

async function loadRawHolidayList({ allowRemote = true } = {}) {
  const now = Date.now();
  if (govCache.events && now - govCache.fetchedAt < CACHE_TTL_MS) {
    return govCache.events;
  }

  const buildBuiltin = () => BUILTIN_ENGLAND_BANK_HOLIDAYS.map((item) => ({ ...item }));

  if (!allowRemote || (govCache.failedAt && now - govCache.failedAt < FAIL_COOLDOWN_MS)) {
    return buildBuiltin();
  }

  if (inFlightGov) return inFlightGov;

  inFlightGov = (async () => {
    const byDate = new Map();
    for (const item of BUILTIN_ENGLAND_BANK_HOLIDAYS) {
      byDate.set(item.date, item.title);
    }

    try {
      const res = await fetch(GOV_UK_URL, {
        headers: { 'User-Agent': 'kindle-trmnl/1.0' },
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const json = await res.json();
        const ew = json?.['england-and-wales']?.events;
        if (Array.isArray(ew) && ew.length > 0) {
          for (const ev of ew) {
            if (typeof ev?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ev.date) && typeof ev?.title === 'string') {
              const title = ev.notes && /substitute/i.test(ev.notes) && !/substitute/i.test(ev.title)
                ? `${ev.title} (${ev.notes.toLowerCase()})`
                : ev.title;
              byDate.set(ev.date, title);
            }
          }
          const merged = [...byDate.entries()]
            .map(([date, title]) => ({ date, title }))
            .sort((a, b) => a.date.localeCompare(b.date));
          govCache = { fetchedAt: Date.now(), failedAt: 0, events: merged };
          return merged;
        }
      }
      govCache.failedAt = Date.now();
    } catch {
      // Offline or GOV.UK temporarily unavailable — back off for 15 min & keep built-in 2026–2028 list active
      govCache.failedAt = Date.now();
    }

    return [...byDate.entries()]
      .map(([date, title]) => ({ date, title }))
      .sort((a, b) => a.date.localeCompare(b.date));
  })();

  try {
    return await inFlightGov;
  } finally {
    inFlightGov = null;
  }
}

/**
 * Return England & Wales bank holiday all-day events overlapping [windowStart, windowEnd].
 */
export async function getUkBankHolidays({ timezone = 'Europe/London', windowStart, windowEnd, allowRemote = true }) {
  const list = await loadRawHolidayList({ allowRemote });
  const results = [];

  for (const item of list) {
    const [y, mo, d] = item.date.split('-').map(Number);
    const start = zonedWallTimeToUtc(y, mo, d, 0, 0, 0, timezone);
    const end = zonedWallTimeToUtc(y, mo, d + 1, 0, 0, 0, timezone);

    if (end.getTime() <= windowStart.getTime() || start.getTime() >= windowEnd.getTime()) {
      continue;
    }

    results.push({
      uid: `uk-bh-${item.date}`,
      title: item.title,
      location: '',
      calendar: 'Bank Holiday',
      start,
      end,
      allDay: true,
      daySpan: 1,
    });
  }

  return results;
}
