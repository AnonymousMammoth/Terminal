/**
 * E-ink "Big Glance" Wall Display Screen.
 * Ultra-bold, high-contrast layout engineered for effortless reading from across a room on a 6" e-ink screen:
 *   - Giant weekday + date header paired with crisp weather icon + current temperature
 *   - 7-day rolling week strip starting today (solid circle on today + up to 3 event dots under busy days)
 *   - Inverted black TODAY spotlight banner (current/next timed event, or all-day / clear status)
 *   - Large day-grouped COMING UP rows (supporting multiple stacked events per day + calendar source tags + "+N MORE")
 *   - Also includes a clean Landscape (800x600) layout.
 */
import { getCalendarData } from '../lib/icloud-caldav.js';
import { getLocalParts } from '../lib/ics-parser.js';
import { getWeatherData } from '../lib/weather.js';
import { weatherIconSvg } from '../lib/weather-icons.js';
import { escapeHtml, formatTime, renderEinkShell } from '../ui/eink-theme.js';

function formatYmd(y, mo, d) {
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function addDaysParts(y, mo, d, delta) {
  const dt = new Date(Date.UTC(y, mo - 1, d + delta, 12, 0, 0));
  return {
    y: dt.getUTCFullYear(),
    mo: dt.getUTCMonth() + 1,
    d: dt.getUTCDate(),
    key: formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()),
    wkShort: new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short' })
      .format(dt)
      .slice(0, 3)
      .toUpperCase(),
  };
}

function parseYmdUtcDay(ymd) {
  const [y, mo, d] = ymd.split('-').map(Number);
  return Math.floor(Date.UTC(y, mo - 1, d, 12, 0, 0) / 86_400_000);
}

function getEventDayKeys(ev, timezone, minKey, maxKey) {
  const startLp = getLocalParts(ev.start, timezone);
  const startKey = formatYmd(startLp.y, startLp.mo, startLp.d);
  const startDay = parseYmdUtcDay(startKey);
  const minDay = parseYmdUtcDay(minKey);
  const maxDay = parseYmdUtcDay(maxKey);

  if (ev.allDay) {
    const span = Math.max(1, ev.daySpan || 1);
    const endDay = startDay + span - 1;
    const lo = Math.max(startDay, minDay);
    const hi = Math.min(endDay, maxDay);
    const keys = [];
    for (let day = lo; day <= hi; day++) {
      keys.push(addDaysParts(startLp.y, startLp.mo, startLp.d, day - startDay).key);
    }
    return { startKey, keys };
  }

  let endDay = startDay;
  if (ev.end && ev.end.getTime() > ev.start.getTime()) {
    const endLp = getLocalParts(new Date(ev.end.getTime() - 1), timezone);
    endDay = Math.max(startDay, parseYmdUtcDay(formatYmd(endLp.y, endLp.mo, endLp.d)));
  }
  const lo = Math.max(startDay, minDay);
  const hi = Math.min(endDay, maxDay);
  const keys = [];
  for (let day = lo; day <= hi; day++) {
    keys.push(addDaysParts(startLp.y, startLp.mo, startLp.d, day - startDay).key);
  }
  return { startKey, keys };
}

/**
 * Format title with slightly smaller parenthetical suffix (e.g. "Boxing Day (substitute day)")
 * so long official holiday names stay bold and readable without truncating prematurely.
 */
function formatStyledTitle(title, extraParen = '') {
  const raw = String(title || '');
  const m = raw.match(/^(.*?)(\s*\([^)]{2,36}\))$/);
  const baseHtml = m && m[1].trim()
    ? `${escapeHtml(m[1])}<span class="gl-paren">${escapeHtml(m[2])}</span>`
    : escapeHtml(raw);
  return extraParen
    ? `${baseHtml}<span class="gl-paren">${escapeHtml(extraParen)}</span>`
    : baseHtml;
}

function pickSpotlightEvent(todayTimed, todayAllDay, nowMs) {
  // Prefer an active NOW timed event, then the next upcoming timed event, then first all-day, then last past timed
  const activeNow = todayTimed.find((e) => e.start.getTime() <= nowMs && e.end.getTime() >= nowMs);
  if (activeNow) return { ev: activeNow, mode: 'now' };

  const nextTimed = todayTimed.find((e) => e.start.getTime() > nowMs);
  if (nextTimed) return { ev: nextTimed, mode: 'next' };

  if (todayAllDay.length > 0) return { ev: todayAllDay[0], mode: 'allday' };

  if (todayTimed.length > 0) return { ev: todayTimed[todayTimed.length - 1], mode: 'past' };

  return null;
}

const GLANCE_CSS = `
  .gl-port svg,
  .gl-land svg {
    display: block;
  }

  /* ===== Shared Elements ===== */
  .gl-paren {
    font-size: 0.72em;
    font-weight: 800;
  }

  .gl-week-strip {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    align-items: start;
    text-align: center;
    padding: 8px 0 10px 0;
    border-bottom: 3px solid #000000;
    flex-shrink: 0;
  }
  .gl-wday {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
  }
  .gl-wday-name {
    font-size: 16px;
    font-weight: 900;
    letter-spacing: 0.03em;
    color: #000000;
    line-height: 1;
  }
  .gl-wday-num {
    width: 56px;
    height: 56px;
    line-height: 56px;
    font-size: 36px;
    font-weight: 900;
    letter-spacing: -0.03em;
    color: #000000;
    border-radius: 50%;
  }
  .gl-wday.is-today .gl-wday-num {
    background: #000000;
    color: #FFFFFF;
  }
  .gl-wday-dots {
    height: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
  }
  .gl-wday-dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: #000000;
  }

  /* Inverted Black TODAY Spotlight */
  .gl-today-card {
    background: #000000;
    color: #FFFFFF;
    border-radius: 7px;
    padding: 13px 16px;
    display: flex;
    align-items: center;
    gap: 15px;
    flex-shrink: 0;
    min-height: 88px;
    overflow: hidden;
  }
  .gl-today-card.is-clear {
    background: #F4F4F4;
    color: #000000;
    border: 2.5px solid #000000;
    min-height: 72px;
    padding: 11px 16px;
  }
  .gl-today-left {
    display: flex;
    flex-direction: column;
    justify-content: center;
    border-right: 2.5px solid #FFFFFF;
    padding-right: 15px;
    flex-shrink: 0;
    min-width: 116px;
  }
  .gl-today-card.is-clear .gl-today-left {
    border-right-color: #000000;
    min-width: 96px;
  }
  .gl-today-kicker {
    font-size: 14.5px;
    font-weight: 900;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    line-height: 1.1;
  }
  .gl-today-time {
    font-family: "JetBrains Mono", monospace;
    font-size: 33px;
    font-weight: 900;
    letter-spacing: -0.03em;
    line-height: 1.04;
    margin-top: 2px;
    white-space: nowrap;
  }
  .gl-today-time.is-allday {
    font-size: 22px;
    margin-top: 4px;
  }
  .gl-today-body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 3px;
  }
  .gl-today-title {
    font-size: 30px;
    font-weight: 900;
    letter-spacing: -0.025em;
    line-height: 1.12;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .gl-today-card.is-clear .gl-today-title {
    font-size: 24px;
  }
  .gl-today-sub {
    font-size: 14px;
    font-weight: 700;
    color: #E8E8E8;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .gl-today-card.is-clear .gl-today-sub {
    color: #1A1A1A;
  }
  .gl-today-extras {
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1.5px solid #555555;
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
    min-width: 0;
  }
  .gl-today-extra-row {
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-size: 13.5px;
    font-weight: 700;
    color: #EAEAEA;
    min-width: 0;
  }
  .gl-today-extra-time {
    font-family: "JetBrains Mono", monospace;
    font-size: 12.5px;
    font-weight: 800;
    color: #FFFFFF;
    flex-shrink: 0;
    min-width: 58px;
    white-space: nowrap;
  }
  .gl-today-extra-title {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
    flex: 1;
  }

  /* Coming Up Section */
  .gl-up-section {
    flex: 1 1 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .gl-up-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    padding: 2px 0 6px 0;
    border-bottom: 3px solid #000000;
    flex-shrink: 0;
  }
  .gl-up-head-title {
    font-size: 18px;
    font-weight: 900;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: #000000;
  }
  .gl-up-head-more {
    font-family: "JetBrains Mono", monospace;
    font-size: 16px;
    font-weight: 900;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    color: #000000;
  }
  .gl-up-list {
    display: flex;
    flex-direction: column;
    flex: 1;
    overflow: hidden;
  }
  .gl-day-row {
    display: grid;
    grid-template-columns: 64px 1fr;
    align-items: center;
    gap: 10px;
    padding: 15px 0;
    border-bottom: 2px solid #000000;
  }
  .gl-day-row:last-child {
    border-bottom: none;
  }
  .gl-day-row.is-multi {
    padding: 12px 0;
  }
  .gl-day-badge {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    line-height: 1;
  }
  .gl-day-wk {
    font-size: 16.5px;
    font-weight: 900;
    letter-spacing: 0.04em;
    color: #000000;
    margin-bottom: 2px;
  }
  .gl-day-num {
    font-size: 42px;
    font-weight: 900;
    letter-spacing: -0.04em;
    line-height: 0.94;
    color: #000000;
  }
  .gl-day-events {
    display: flex;
    flex-direction: column;
    gap: 7px;
    min-width: 0;
  }
  .gl-ev-line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-width: 0;
  }
  .gl-ev-main {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
    flex: 1;
  }
  .gl-ev-time {
    font-family: "JetBrains Mono", monospace;
    font-size: 16.5px;
    font-weight: 900;
    color: #000000;
    flex-shrink: 0;
    white-space: nowrap;
    min-width: 60px;
  }
  .gl-ev-time.is-allday {
    font-size: 13px;
    letter-spacing: -0.02em;
  }
  .gl-ev-title {
    font-size: 27.5px;
    font-weight: 900;
    letter-spacing: -0.025em;
    line-height: 1.12;
    color: #000000;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }
  .gl-day-row.is-multi .gl-ev-title {
    font-size: 23.5px;
  }
  .gl-cal-pill {
    font-family: "JetBrains Mono", monospace;
    font-size: 11px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: #000000;
    border: 1.8px solid #111111;
    border-radius: 5px;
    padding: 3px 7px;
    max-width: 114px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex-shrink: 0;
  }

  /* ===== Portrait (600x800) ===== */
  .gl-port {
    display: flex;
    flex-direction: column;
    height: 100%;
    gap: 10px;
  }
  .gl-p-head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 10px;
    border-bottom: 3px solid #000000;
    flex-shrink: 0;
  }
  .gl-p-date-col {
    min-width: 0;
  }
  .gl-p-weekday {
    font-size: 19px;
    font-weight: 900;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: #000000;
    line-height: 1.05;
    margin-bottom: 2px;
  }
  .gl-p-date {
    font-size: 42px;
    font-weight: 900;
    letter-spacing: -0.035em;
    line-height: 0.98;
    color: #000000;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .gl-p-wx {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
    padding-bottom: 1px;
  }
  .gl-p-temp {
    font-size: 46px;
    font-weight: 900;
    letter-spacing: -0.04em;
    line-height: 0.92;
    color: #000000;
    white-space: nowrap;
  }
  .gl-p-temp.is-offline {
    font-size: 36px;
  }

  /* ===== Landscape (800x600) ===== */
  .gl-land {
    display: flex;
    flex-direction: column;
    height: 100%;
    gap: 10px;
  }
  .gl-l-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding-bottom: 8px;
    border-bottom: 3px solid #000000;
    flex-shrink: 0;
  }
  .gl-l-date {
    font-size: 36px;
    font-weight: 900;
    letter-spacing: -0.03em;
    line-height: 1;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .gl-l-body {
    display: grid;
    grid-template-columns: 310px 1fr;
    gap: 18px;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  .gl-l-left {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }
  .gl-l-left .gl-week-strip {
    padding: 4px 0 8px 0;
    border-bottom-width: 2px;
  }
  .gl-l-left .gl-wday-name { font-size: 12.5px; }
  .gl-l-left .gl-wday-num { width: 38px; height: 38px; line-height: 38px; font-size: 22px; }
  .gl-l-left .gl-wday-dot { width: 6px; height: 6px; }
  .gl-l-left .gl-today-card {
    flex: 1;
    flex-direction: column;
    align-items: stretch;
    justify-content: flex-start;
    gap: 12px;
    padding: 16px;
    overflow: hidden;
  }
  .gl-l-left .gl-today-left {
    border-right: none;
    border-bottom: 2px solid #FFFFFF;
    padding-right: 0;
    padding-bottom: 10px;
    width: 100%;
    min-width: 0;
  }
  .gl-l-left .gl-today-card.is-clear .gl-today-left {
    border-bottom-color: #000000;
  }
  .gl-l-left .gl-today-body {
    flex: 0 1 auto;
    width: 100%;
    min-width: 0;
    gap: 6px;
  }
  .gl-l-left .gl-today-title {
    white-space: normal;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    font-size: 25px;
  }
  .gl-l-left .gl-today-sub {
    white-space: normal;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    line-height: 1.3;
  }
  .gl-l-right {
    border-left: 2.5px solid #000000;
    padding-left: 16px;
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow: hidden;
  }
  .gl-l-right .gl-day-row {
    grid-template-columns: 62px 1fr;
    padding: 10px 0;
  }
  .gl-l-right .gl-day-wk { font-size: 13.5px; }
  .gl-l-right .gl-day-num { font-size: 32px; }
  .gl-l-right .gl-ev-time { font-size: 14.5px; min-width: 54px; }
  .gl-l-right .gl-ev-time.is-allday { font-size: 11.5px; }
  .gl-l-right .gl-ev-title { font-size: 20.5px; }
  .gl-l-right .gl-day-row.is-multi .gl-ev-title { font-size: 18px; }
  .gl-l-right .gl-cal-pill { font-size: 10.5px; padding: 2px 6px; max-width: 96px; }
`;

export default {
  id: 'glance',
  name: 'Big Glance',
  icon: 'glance',
  hotkey: 'G',

  async render({ cfg, now, screenIndex, totalScreens, battery, charging, force }) {
    const tz = cfg.display.timezone;
    const tf = cfg.display.timeFormat;
    const daysAhead = Number(cfg.calendar.daysAhead || 10);
    const isPortrait = cfg.display.orientation === 'portrait' || cfg.display.height > cfg.display.width;
    const width = isPortrait ? 600 : 800;
    const height = isPortrait ? 800 : 600;

    const [cal, wx] = await Promise.all([
      getCalendarData(cfg, { force }),
      getWeatherData(cfg, { force }),
    ]);

    const lp = getLocalParts(now, tz);
    const todayKey = formatYmd(lp.y, lp.mo, lp.d);
    const maxDayKey = addDaysParts(lp.y, lp.mo, lp.d, daysAhead).key;
    const weekEndKey = addDaysParts(lp.y, lp.mo, lp.d, 6).key;
    const visibleMaxKey = maxDayKey > weekEndKey ? maxDayKey : weekEndKey;
    const nowMs = now.getTime();

    const weekdayLong = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long' }).format(now);
    const monthLong = new Intl.DateTimeFormat('en-GB', { timeZone: tz, month: 'long' }).format(now);
    const monthShort = new Intl.DateTimeFormat('en-GB', { timeZone: tz, month: 'short' }).format(now);

    const todayAllDay = [];
    const todayTimed = [];
    const upcomingByDay = new Map();
    const dayCounts = new Map();

    for (const ev of cal.events) {
      const { startKey, keys } = getEventDayKeys(ev, tz, todayKey, visibleMaxKey);
      for (const dk of keys) {
        dayCounts.set(dk, (dayCounts.get(dk) || 0) + 1);
      }

      if (ev.allDay) {
        if (keys.includes(todayKey)) {
          todayAllDay.push(ev);
        } else {
          const firstFuture = keys.find((k) => k > todayKey && k <= maxDayKey);
          if (firstFuture) {
            if (!upcomingByDay.has(firstFuture)) upcomingByDay.set(firstFuture, []);
            upcomingByDay.get(firstFuture).push(ev);
          }
        }
      } else {
        const ongoingFromYesterday = startKey < todayKey && ev.end.getTime() > nowMs;
        if (startKey === todayKey || ongoingFromYesterday) {
          todayTimed.push(ev);
        } else if (startKey > todayKey && startKey <= maxDayKey) {
          if (!upcomingByDay.has(startKey)) upcomingByDay.set(startKey, []);
          upcomingByDay.get(startKey).push(ev);
        }
      }
    }

    const totalToday = todayAllDay.length + todayTimed.length;
    const sortedDays = [...upcomingByDay.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    const totalUpcoming = sortedDays.reduce((acc, [, evs]) => acc + evs.length, 0);

    const c = wx.current;
    const wxOffline = Boolean(wx.unavailable || !c);
    const calError = cal.status === 'error' || cal.status === 'partial';
    const badgeText = (cal.isDemo || wx.isDemo)
      ? 'DEMO'
      : (calError || wx.status === 'error')
        ? 'ERROR'
        : (cal.status === 'cached' || wx.status === 'cached')
          ? 'CACHED'
          : '';

    // 7-day rolling week strip starting today
    const weekStripDays = Array.from({ length: 7 }, (_, i) => {
      const info = addDaysParts(lp.y, lp.mo, lp.d, i);
      const count = dayCounts.get(info.key) || 0;
      const dotCount = i === 0 ? 0 : Math.min(3, count);
      const dotsHtml = Array.from({ length: dotCount }, () => '<i class="gl-wday-dot"></i>').join('');
      return `
        <div class="gl-wday${i === 0 ? ' is-today' : ''}">
          <span class="gl-wday-name">${escapeHtml(info.wkShort)}</span>
          <span class="gl-wday-num">${info.d}</span>
          <span class="gl-wday-dots">${dotsHtml}</span>
        </div>
      `;
    }).join('');

    const weekStripHtml = `<section class="gl-week-strip">${weekStripDays}</section>`;

    // Inverted TODAY spotlight card
    const spotlight = pickSpotlightEvent(todayTimed, todayAllDay, nowMs);
    let todayCardHtml;

    if (calError && totalToday === 0) {
      todayCardHtml = `
        <section class="gl-today-card">
          <div class="gl-today-left">
            <span class="gl-today-kicker">ALERT</span>
            <span class="gl-today-time is-allday">ERROR</span>
          </div>
          <div class="gl-today-body">
            <div class="gl-today-title">Calendar Sync Error</div>
            <div class="gl-today-sub">${escapeHtml(cal.warning || 'Check iCloud credentials in Web Studio')}</div>
          </div>
        </section>
      `;
    } else if (spotlight) {
      const { ev, mode } = spotlight;
      const kicker = mode === 'now' ? 'NOW' : mode === 'past' ? 'EARLIER' : 'TODAY';
      const evStartLp = getLocalParts(ev.start, tz);
      const ongoingFromPrior = !ev.allDay && formatYmd(evStartLp.y, evStartLp.mo, evStartLp.d) < todayKey;
      const isCompactTimeLabel = ev.allDay || ongoingFromPrior;
      const timeText = ev.allDay
        ? 'ALL DAY'
        : ongoingFromPrior
          ? 'CONT.'
          : formatTime(ev.start, tz, tf, { compact: true });
      const otherEvents = [
        ...todayTimed.filter((e) => e !== ev && e.end.getTime() >= nowMs),
        ...todayAllDay.filter((e) => e !== ev),
        ...todayTimed.filter((e) => e !== ev && e.end.getTime() < nowMs),
      ];
      const extraTodayCount = otherEvents.length;
      const otherEv = otherEvents[0] || null;
      const subParts = [];
      if (calError) subParts.push('Sync partial — check Settings');
      if (ev.location) subParts.push(ev.location);
      if (!calError && isPortrait && extraTodayCount > 0 && otherEv) {
        const oTime = otherEv.allDay ? 'All day' : formatTime(otherEv.start, tz, tf, { compact: true });
        subParts.push(`+${extraTodayCount} more · ${oTime} ${otherEv.title}`);
      } else if (!calError && ev.calendar) {
        subParts.push(ev.calendar);
      }

      const landExtrasHtml = (!isPortrait && extraTodayCount > 0)
        ? `<div class="gl-today-extras">
            ${otherEvents.slice(0, 3).map((oe) => {
              const ot = oe.allDay ? 'ALL DAY' : formatTime(oe.start, tz, tf, { compact: true });
              return `<div class="gl-today-extra-row"><span class="gl-today-extra-time">${escapeHtml(ot)}</span><span class="gl-today-extra-title">${escapeHtml(oe.title)}</span></div>`;
            }).join('')}
            ${extraTodayCount > 3 ? `<div class="gl-today-extra-row"><span class="gl-today-extra-time">+${extraTodayCount - 3}</span><span class="gl-today-extra-title">more today</span></div>` : ''}
          </div>`
        : '';

      todayCardHtml = `
        <section class="gl-today-card">
          <div class="gl-today-left">
            <span class="gl-today-kicker">${kicker}</span>
            <span class="gl-today-time${isCompactTimeLabel ? ' is-allday' : ''}">${escapeHtml(timeText)}</span>
          </div>
          <div class="gl-today-body">
            <div class="gl-today-title">${formatStyledTitle(ev.title)}</div>
            ${subParts.length > 0 ? `<div class="gl-today-sub">${escapeHtml(subParts.join(' · '))}</div>` : ''}
            ${landExtrasHtml}
          </div>
        </section>
      `;
    } else {
      const wxMeta = !wxOffline
        ? `${c.label} · H ${c.high}° L ${c.low}° · Rain ${c.precipProb}%`
        : (wx.warning || 'Weather offline');
      todayCardHtml = `
        <section class="gl-today-card is-clear">
          <div class="gl-today-left">
            <span class="gl-today-kicker">TODAY</span>
            <span class="gl-today-time is-allday">CLEAR</span>
          </div>
          <div class="gl-today-body">
            <div class="gl-today-title">Nothing scheduled today</div>
            <div class="gl-today-sub">${escapeHtml(wxMeta)}</div>
          </div>
        </section>
      `;
    }

    // Pixel-budgeted COMING UP day rows so giant titles never clip
    const availUpPx = isPortrait
      ? (spotlight || (calError && totalToday === 0) ? 376 : 392)
      : 382;
    let usedUpPx = 0;
    let shownUpcoming = 0;
    const dayRowsHtml = [];

    for (const [dayKey, evs] of sortedDays) {
      const maxPerDay = evs.length >= 2 ? 2 : 1;
      const singleCost = isPortrait ? 88 : 70;
      const multiCost = isPortrait ? 95 : 86;

      let takeCount = maxPerDay;
      let cost = takeCount === 2 ? multiCost : singleCost;
      if (usedUpPx + cost > availUpPx) {
        if (takeCount === 2 && usedUpPx + singleCost <= availUpPx) {
          takeCount = 1;
          cost = singleCost;
        } else {
          break;
        }
      }

      const [yy, mo, dd] = dayKey.split('-').map(Number);
      const dt = new Date(Date.UTC(yy, mo - 1, dd, 12, 0, 0));
      const wkLabel = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short' })
        .format(dt)
        .slice(0, 3)
        .toUpperCase();

      const slice = evs.slice(0, takeCount);
      shownUpcoming += slice.length;
      usedUpPx += cost;

      const isMulti = slice.length > 1;
      const linesHtml = slice.map((ev) => {
        const timeBadge = ev.allDay
          ? '<span class="gl-ev-time is-allday">ALL DAY</span>'
          : `<span class="gl-ev-time">${escapeHtml(formatTime(ev.start, tz, tf, { compact: true }))}</span>`;
        const spanTag = ev.allDay && ev.daySpan > 1 ? ` (${ev.daySpan}d)` : '';
        return `
          <div class="gl-ev-line">
            <div class="gl-ev-main">
              ${timeBadge}
              <span class="gl-ev-title">${formatStyledTitle(ev.title, spanTag)}</span>
            </div>
            ${ev.calendar ? `<span class="gl-cal-pill">${escapeHtml(ev.calendar)}</span>` : ''}
          </div>
        `;
      }).join('');

      dayRowsHtml.push(`
        <div class="gl-day-row${isMulti ? ' is-multi' : ''}">
          <div class="gl-day-badge">
            <span class="gl-day-wk">${escapeHtml(wkLabel)}</span>
            <span class="gl-day-num">${dd}</span>
          </div>
          <div class="gl-day-events">
            ${linesHtml}
          </div>
        </div>
      `);
    }

    const hiddenUpcoming = Math.max(0, totalUpcoming - shownUpcoming);
    const upRightLabel = hiddenUpcoming > 0
      ? `+${hiddenUpcoming} MORE`
      : `NEXT ${daysAhead}D`;

    const comingUpHtml = `
      <section class="gl-up-section">
        <div class="gl-up-head">
          <span class="gl-up-head-title">Coming Up</span>
          <span class="gl-up-head-more">${escapeHtml(upRightLabel)}</span>
        </div>
        <div class="gl-up-list">
          ${dayRowsHtml.length > 0
            ? dayRowsHtml.join('')
            : `<div style="padding:24px 0;font-size:18px;font-weight:800;color:#333;">${calError ? 'Calendar sync error — press center button to retry.' : `No upcoming events in the next ${daysAhead} days.`}</div>`}
        </div>
      </section>
    `;

    const weatherHeaderHtml = wxOffline
      ? `<div class="gl-p-wx">
          <span class="gl-p-temp is-offline mono">--${escapeHtml(wx.tempUnit || '°C')}</span>
          <span class="pill-solid">OFFLINE</span>
        </div>`
      : `<div class="gl-p-wx">
          ${weatherIconSvg(c.icon, isPortrait ? 58 : 48)}
          <span class="gl-p-temp">${c.temp}${escapeHtml(wx.tempUnit || '°C')}</span>
        </div>`;

    let bodyHtml;
    if (isPortrait) {
      bodyHtml = `
        <div class="gl-port">
          <header class="gl-p-head">
            <div class="gl-p-date-col">
              <div class="gl-p-weekday">${escapeHtml(weekdayLong)}</div>
              <div class="gl-p-date">${lp.d} ${escapeHtml(monthLong)}</div>
            </div>
            ${weatherHeaderHtml}
          </header>

          ${weekStripHtml}
          ${todayCardHtml}
          ${comingUpHtml}
        </div>
      `;
    } else {
      bodyHtml = `
        <div class="gl-land">
          <header class="gl-l-head">
            <div class="gl-l-date">${escapeHtml(weekdayLong)}, ${lp.d} ${escapeHtml(monthShort)}</div>
            ${weatherHeaderHtml}
          </header>
          <div class="gl-l-body">
            <div class="gl-l-left">
              ${weekStripHtml}
              ${todayCardHtml}
            </div>
            <div class="gl-l-right">
              ${comingUpHtml}
            </div>
          </div>
        </div>
      `;
    }

    return renderEinkShell({
      title: 'Big Glance',
      subtitle: wx.locationName,
      icon: 'glance',
      bodyHtml,
      extraCss: GLANCE_CSS,
      width,
      height,
      screenIndex,
      totalScreens,
      updatedLabel: formatTime(now, tz, tf, { compact: true }),
      battery,
      charging,
      badgeText,
    });
  },
};
