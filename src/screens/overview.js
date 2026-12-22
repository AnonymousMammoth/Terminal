/**
 * E-ink Combined Daily Overview screen.
 * Blends live Local Weather with BOTH Today's schedule AND upcoming events over the next `daysAhead` days.
 *   - Portrait  (600x800): Wall-poster vertical layout — Big Date -> Weather Hero + 12h Sparkline + 3-Day Strip
 *                          -> Today's Schedule + Coming Up (next N days).
 *   - Landscape (800x600): Two-column split — Today + Coming Up on left, Weather + Sparkline + 3-day on right.
 */
import { getCalendarData } from '../lib/icloud-caldav.js';
import { getLocalParts } from '../lib/ics-parser.js';
import { getWeatherData } from '../lib/weather.js';
import { weatherIconSvg } from '../lib/weather-icons.js';
import { escapeHtml, formatTime, renderEinkShell } from '../ui/eink-theme.js';

function formatYmd(y, mo, d) {
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function addDaysYmd(y, mo, d, delta) {
  const dt = new Date(Date.UTC(y, mo - 1, d + delta));
  return formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function getEventDayKeys(ev, timezone) {
  const startLp = getLocalParts(ev.start, timezone);
  if (ev.allDay) {
    const span = Math.max(1, Math.min(31, ev.daySpan || 1));
    const keys = [];
    for (let i = 0; i < span; i++) keys.push(addDaysYmd(startLp.y, startLp.mo, startLp.d, i));
    return keys;
  }
  return [formatYmd(startLp.y, startLp.mo, startLp.d)];
}

function formatCompactDayBadge(dayKey, tomorrowKey) {
  if (dayKey === tomorrowKey) return 'TOMORROW';
  const [y, mo, d] = dayKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
    .format(dt)
    .replace(/,/g, '')
    .toUpperCase();
}

function selectActiveSlice(events, nowMs, maxCount) {
  if (events.length <= maxCount) return events;
  const allDay = events.filter((e) => e.allDay);
  const timed = events.filter((e) => !e.allDay);
  const keepAllDay = allDay.slice(0, 1);
  const slots = Math.max(1, maxCount - keepAllDay.length);
  const firstActive = timed.findIndex((e) => e.end.getTime() >= nowMs);
  if (firstActive <= 1) return [...keepAllDay, ...timed.slice(0, slots)];
  const start = firstActive === -1
    ? Math.max(0, timed.length - slots)
    : Math.min(firstActive - 1, Math.max(0, timed.length - slots));
  return [...keepAllDay, ...timed.slice(start, start + slots)];
}

function miniSparklineSvg(hourly, W = 264, H = 74) {
  const slice = (hourly || []).slice(0, 12);
  if (slice.length < 2) return '';

  const padX = 18;
  const padT = 18;
  const padB = 18;
  const plotW = W - padX * 2;
  const plotH = H - padT - padB;
  const temps = slice.map((h) => h.temp);
  const minT = Math.min(...temps);
  const maxT = Math.max(...temps);
  const span = Math.max(3, maxT - minT);

  const xAt = (i) => padX + (i / (slice.length - 1)) * plotW;
  const yAt = (t) => padT + plotH - ((t - minT) / span) * plotH;

  const pts = slice.map((h, i) => `${xAt(i).toFixed(1)},${yAt(h.temp).toFixed(1)}`).join(' ');
  const last = slice.length - 1;
  const markerIndices = [...new Set([0, Math.round(last / 3), Math.round((last * 2) / 3), last])];
  const labels = markerIndices.map((i) => {
    const x = xAt(i);
    const y = yAt(slice[i].temp);
    return `
      <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.8" fill="#FFFFFF" stroke="#000000" stroke-width="2.6"/>
      <text x="${x.toFixed(1)}" y="${(y - 7.5).toFixed(1)}" text-anchor="middle" font-size="12.5" font-weight="900" fill="#000">${slice[i].temp}°</text>
      <text x="${x.toFixed(1)}" y="${H - 2}" text-anchor="middle" font-size="11" font-weight="900" fill="#000" font-family="JetBrains Mono, monospace">${escapeHtml(slice[i].shortLabel)}</text>
    `;
  }).join('');

  return `
    <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
      <line x1="${padX}" y1="${padT + plotH}" x2="${W - padX}" y2="${padT + plotH}" stroke="#444444" stroke-width="1.4"/>
      <polyline points="${pts}" fill="none" stroke="#000000" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
      ${labels}
    </svg>
  `;
}

const OVERVIEW_CSS = `
  /* ===== Shared agenda rows ===== */
  .ov-port svg,
  .ov-grid svg {
    display: block;
  }
  .ov-item {
    display: grid;
    grid-template-columns: 82px 1fr auto;
    align-items: center;
    gap: 10px;
    padding: 7.5px 0;
    border-bottom: 1.4px solid #888888;
  }
  .ov-item:last-child { border-bottom: none; }
  .ov-item.is-now {
    background: #EFEFEF;
    border: 2px solid #000000;
    margin: 2px 0;
    padding: 7.5px 8px;
    border-radius: 6px;
  }
  .ov-item.is-past { opacity: 0.64; }
  .ov-time-col {
    display: flex;
    flex-direction: column;
    line-height: 1.2;
  }
  .ov-time {
    font-family: "JetBrains Mono", monospace;
    font-size: 16px;
    font-weight: 900;
    white-space: nowrap;
  }
  .ov-up-date {
    font-family: "JetBrains Mono", monospace;
    font-size: 12px;
    font-weight: 900;
    color: #000000;
    letter-spacing: 0.02em;
    white-space: nowrap;
  }
  .ov-up-subtime {
    font-family: "JetBrains Mono", monospace;
    font-size: 13px;
    font-weight: 800;
    color: #111111;
    margin-top: 2px;
    white-space: nowrap;
  }
  .ov-title {
    font-size: 17.5px;
    font-weight: 900;
    letter-spacing: -0.015em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ov-loc {
    font-size: 13.5px;
    color: #111111;
    font-weight: 700;
    margin-top: 1px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ov-day-sub {
    font-family: "JetBrains Mono", monospace;
    font-size: 11px;
    font-weight: 900;
    color: #000000;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    padding: 2px 6px;
    border: 1.6px solid #111111;
    border-radius: 4px;
    max-width: 108px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    display: inline-block;
  }
  .ov-section-divider {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 9px 0 3px 0;
  }
  .ov-section-divider::after {
    content: "";
    flex: 1;
    height: 2px;
    background: #000000;
  }
  .ov-clear-today {
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: #F4F4F4;
    border: 1.8px dashed #333333;
    border-radius: 7px;
    padding: 8px 12px;
    margin: 3px 0 4px 0;
    font-size: 13.5px;
    font-weight: 800;
    color: #000000;
  }

  /* ===== Landscape (800x600) ===== */
  .ov-grid {
    display: grid;
    grid-template-columns: 1fr 302px;
    gap: 20px;
    height: 100%;
  }
  .ov-left {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .ov-date-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    padding-bottom: 10px;
    border-bottom: 2.5px solid #000000;
    margin-bottom: 8px;
  }
  .ov-big-date {
    font-size: 32px;
    font-weight: 900;
    letter-spacing: -0.03em;
  }
  .ov-list {
    display: flex;
    flex-direction: column;
    flex: 1;
    overflow: hidden;
  }
  .ov-right {
    border-left: 2.5px solid #000000;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .ov-wx-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 10px;
    border-bottom: 2px solid #000000;
  }
  .ov-wx-temp {
    font-size: 56px;
    font-weight: 900;
    letter-spacing: -0.04em;
    line-height: 0.95;
  }
  .ov-wx-cond {
    font-size: 16.5px;
    font-weight: 900;
    margin-top: 4px;
  }
  .ov-wx-hl {
    font-size: 13px;
    font-weight: 800;
    color: #111111;
    margin-top: 2px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ov-wx-pills {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin: 10px 0;
  }
  .ov-stat-box {
    border: 2px solid #000000;
    border-radius: 6px;
    padding: 6px 9px;
  }
  .ov-stat-val {
    font-size: 16px;
    font-weight: 900;
    margin-top: 2px;
  }
  .ov-spark-box {
    border: 2px solid #000000;
    border-radius: 8px;
    padding: 8px 8px 4px 8px;
  }
  .ov-forecast {
    display: flex;
    flex-direction: column;
    border-top: 2px solid #000000;
    padding-top: 6px;
  }
  .ov-f-row {
    display: grid;
    grid-template-columns: 56px 28px 1fr auto;
    align-items: center;
    gap: 8px;
    padding: 5px 0;
    border-bottom: 1.4px solid #888888;
    font-size: 14px;
    font-weight: 800;
  }
  .ov-f-row:last-child { border-bottom: none; }
  .ov-f-cond {
    font-size: 12.5px;
    font-weight: 700;
    color: #111111;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* ===== Portrait (600x800 Wall Poster Layout) ===== */
  .ov-port {
    display: flex;
    flex-direction: column;
    height: 100%;
    gap: 11px;
  }
  .ov-p-head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    padding-bottom: 9px;
    border-bottom: 3px solid #000000;
  }
  .ov-p-kicker {
    font-size: 15px;
    font-weight: 900;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: #000000;
    margin-bottom: 2px;
  }
  .ov-p-date {
    font-size: 38px;
    font-weight: 900;
    letter-spacing: -0.03em;
    line-height: 0.98;
    white-space: nowrap;
  }
  .ov-p-loc {
    max-width: 210px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ov-p-wx-card {
    border: 2.6px solid #000000;
    border-radius: 12px;
    padding: 12px 16px 10px 16px;
    display: flex;
    flex-direction: column;
    gap: 9px;
  }
  .ov-p-wx-top {
    display: grid;
    grid-template-columns: 1fr 246px;
    gap: 14px;
    align-items: center;
  }
  .ov-p-hero {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }
  .ov-p-hero > div {
    min-width: 0;
  }
  .ov-p-temp {
    font-size: 58px;
    font-weight: 900;
    letter-spacing: -0.04em;
    line-height: 0.92;
  }
  .ov-p-cond {
    font-size: 17.5px;
    font-weight: 900;
    margin-top: 4px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ov-p-hl {
    font-size: 13.5px;
    font-weight: 800;
    color: #111111;
    margin-top: 2px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ov-p-spark {
    border-left: 1.8px solid #666666;
    padding-left: 12px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .ov-p-wx-strip {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
    border-top: 2px solid #000000;
    padding-top: 8px;
  }
  .ov-p-daychip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: #F4F4F4;
    border: 1.8px solid #333333;
    border-radius: 7px;
    padding: 5px 9px;
    font-size: 14.5px;
    font-weight: 900;
  }
  .ov-p-agenda {
    flex: 1;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .ov-p-agenda-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 6px;
    border-bottom: 2.5px solid #000000;
    margin-bottom: 4px;
  }
  .ov-p-agenda .ov-item {
    padding-top: 6.5px;
    padding-bottom: 6.5px;
  }
  .ov-p-agenda .ov-title {
    font-size: 18.5px;
  }
  .ov-p-cal-names {
    max-width: 240px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
`;

export default {
  id: 'overview',
  name: 'Daily Overview',
  icon: 'overview',
  hotkey: 'O',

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
    const tomorrowKey = addDaysYmd(lp.y, lp.mo, lp.d, 1);
    const maxDayKey = addDaysYmd(lp.y, lp.mo, lp.d, daysAhead);
    const nowMs = now.getTime();

    const weekdayLong = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long' }).format(now);
    const monthLong = new Intl.DateTimeFormat('en-GB', { timeZone: tz, month: 'long' }).format(now);
    const dateTitle = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(now);

    const todayEvents = [];
    const upcomingEvents = [];

    for (const ev of cal.events) {
      const keys = getEventDayKeys(ev, tz);
      const ongoingFromYesterday = !ev.allDay && keys[0] < todayKey && ev.end.getTime() > nowMs;
      if (keys.includes(todayKey) || ongoingFromYesterday) {
        todayEvents.push(ev);
      } else {
        const firstFutureKey = keys.find((k) => k > todayKey && k <= maxDayKey);
        if (firstFutureKey) {
          upcomingEvents.push({ ...ev, dayKey: firstFutureKey });
        }
      }
    }

    let nextMarked = false;

    const renderTodayItem = (ev) => {
      const isPast = !ev.allDay && ev.end.getTime() < nowMs;
      const isNow = !ev.allDay && ev.start.getTime() <= nowMs && ev.end.getTime() >= nowMs;
      let isNext = false;
      if (!ev.allDay && !isPast && !isNow && !nextMarked) {
        isNext = true;
        nextMarked = true;
      }
      const cls = isNow ? ' is-now' : isPast ? ' is-past' : '';
      const badge = isNow
        ? '<span class="pill-solid">NOW</span>'
        : isNext
          ? '<span class="pill-outline">NEXT</span>'
          : `<span class="ov-day-sub">${escapeHtml(ev.calendar)}</span>`;

      return `
        <div class="ov-item${cls}">
          <div class="ov-time-col">
            <span class="ov-time">${ev.allDay ? 'ALL DAY' : escapeHtml(formatTime(ev.start, tz, tf, { compact: true }))}</span>
          </div>
          <div style="min-width:0;">
            <div class="ov-title">${escapeHtml(ev.title)}</div>
            ${ev.location ? `<div class="ov-loc">${escapeHtml(ev.location)}</div>` : ''}
          </div>
          <div>${badge}</div>
        </div>
      `;
    };

    const renderUpcomingItem = (ev) => {
      const dayLabel = formatCompactDayBadge(ev.dayKey, tomorrowKey);
      const timeLabel = ev.allDay ? 'ALL DAY' : formatTime(ev.start, tz, tf, { compact: true });
      return `
        <div class="ov-item">
          <div class="ov-time-col">
            <span class="ov-up-date">${escapeHtml(dayLabel)}</span>
            <span class="ov-up-subtime">${escapeHtml(timeLabel)}</span>
          </div>
          <div style="min-width:0;">
            <div class="ov-title">${escapeHtml(ev.title)}</div>
            ${ev.location ? `<div class="ov-loc">${escapeHtml(ev.location)}</div>` : ''}
          </div>
          <div><span class="ov-day-sub">${escapeHtml(ev.calendar)}</span></div>
        </div>
      `;
    };

    // Smart slot allocation: always show upcoming events (next N days) in remaining space
    const maxTotalRows = isPortrait ? 7 : 6;
    const maxTodayRows = upcomingEvents.length > 0 ? Math.min(4, maxTotalRows - 2) : maxTotalRows;
    const showToday = selectActiveSlice(todayEvents, nowMs, maxTodayRows);
    const slotsForUpcoming = todayEvents.length === 0
      ? Math.max(1, maxTotalRows - 1)
      : Math.max(0, maxTotalRows - showToday.length);
    const showUpcoming = upcomingEvents.slice(0, slotsForUpcoming);
    const hiddenUpcoming = Math.max(0, upcomingEvents.length - showUpcoming.length);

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

    const agendaRowsHtml = `
      ${showToday.length > 0
        ? showToday.map(renderTodayItem).join('')
        : `<div class="ov-clear-today">
            <span>${calError ? escapeHtml(cal.warning || 'Calendar sync error — check config') : 'Clear schedule today'}</span>
            <span class="mono" style="font-size:11px;">${calError ? 'SYNC ERROR' : `${upcomingEvents.length} UPCOMING`}</span>
          </div>`}
      ${showUpcoming.length > 0 ? `
        <div class="ov-section-divider"><span class="section-label">Coming Up · Next ${daysAhead} Days${hiddenUpcoming > 0 ? ` (+${hiddenUpcoming})` : ''}</span></div>
        ${showUpcoming.map(renderUpcomingItem).join('')}
      ` : (todayEvents.length === 0 ? `<div style="padding:18px 0;font-size:13.5px;color:#555;font-weight:600;">${calError ? 'Some or all calendars failed to sync — press R to retry.' : `No upcoming events in the next ${daysAhead} days.`}</div>` : '')}
    `;

    let bodyHtml;

    if (isPortrait) {
      const dayChips = (wx.daily || []).slice(1, 4).map((d) => `
        <div class="ov-p-daychip">
          <span style="display:inline-flex;align-items:center;gap:5px;">
            <span>${escapeHtml(d.dayName)}</span>
            ${weatherIconSvg(d.icon, 22)}
          </span>
          <span class="mono">${d.high}°<span style="color:#666;">/${d.low}°</span></span>
        </div>
      `).join('');

      bodyHtml = `
        <div class="ov-port">
          <header class="ov-p-head">
            <div>
              <div class="ov-p-kicker">${escapeHtml(weekdayLong)}</div>
              <div class="ov-p-date">${lp.d} ${escapeHtml(monthLong)}</div>
            </div>
            <div style="display:flex;flex-direction:column;align-items:flex-end;gap:5px;max-width:225px;flex-shrink:0;">
              <span class="pill-solid">${todayEvents.length} TODAY · ${upcomingEvents.length} UPCOMING</span>
              <span class="section-label ov-p-loc">${escapeHtml(wx.locationName)}</span>
            </div>
          </header>

          <section class="ov-p-wx-card">
            ${wxOffline ? `
              <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 4px;">
                <div>
                  <div class="ov-p-temp mono">--°</div>
                  <div class="ov-p-cond">Weather Unavailable</div>
                  <div class="ov-p-hl">${escapeHtml(wx.warning || 'Open-Meteo unreachable — press R to retry')}</div>
                </div>
                <span class="pill-solid">OFFLINE</span>
              </div>
            ` : `
              <div class="ov-p-wx-top">
                <div class="ov-p-hero">
                  <div style="flex-shrink:0;">${weatherIconSvg(c.icon, 74)}</div>
                  <div>
                    <div class="ov-p-temp">${c.temp}°</div>
                    <div class="ov-p-cond">${escapeHtml(c.label)}</div>
                    <div class="ov-p-hl">H ${c.high}° · L ${c.low}° · Rain ${c.precipProb}%</div>
                  </div>
                </div>
                <div class="ov-p-spark">
                  <div class="section-label">Next 12h · Wind ${c.windSpeed} ${escapeHtml(wx.speedUnit)}</div>
                  ${miniSparklineSvg(wx.hourly, 232, 72)}
                </div>
              </div>
              <div class="ov-p-wx-strip">
                ${dayChips}
              </div>
            `}
          </section>

          <section class="ov-p-agenda">
            <div class="ov-p-agenda-head">
              <span class="section-label">Schedule &amp; Upcoming</span>
              <span class="section-label ov-p-cal-names">${escapeHtml(cal.calendars.slice(0, 3).join(' · '))}</span>
            </div>
            <div class="ov-list">
              ${agendaRowsHtml}
            </div>
          </section>
        </div>
      `;
    } else {
      const forecastRows = (wx.daily || []).slice(1, 4).map((d) => `
        <div class="ov-f-row">
          <span>${escapeHtml(d.dayName)}</span>
          <span>${weatherIconSvg(d.icon, 24)}</span>
          <span class="ov-f-cond">${escapeHtml(d.label)}</span>
          <span class="mono">${d.high}° / <span style="color:#666;">${d.low}°</span></span>
        </div>
      `).join('');

      bodyHtml = `
        <div class="ov-grid">
          <section class="ov-left">
            <div class="ov-date-head">
              <span class="ov-big-date">${escapeHtml(dateTitle)}</span>
              <span class="pill-solid">${todayEvents.length} TODAY · ${upcomingEvents.length} UPCOMING</span>
            </div>
            <div class="ov-list">
              ${agendaRowsHtml}
            </div>
          </section>

          <aside class="ov-right">
            ${wxOffline ? `
              <div style="flex:1;display:flex;flex-direction:column;justify-content:center;gap:8px;">
                <span class="pill-solid" style="align-self:flex-start;">OFFLINE</span>
                <div class="ov-wx-temp mono">--°</div>
                <div class="ov-wx-cond">Weather Unavailable</div>
                <div class="ov-wx-hl">${escapeHtml(wx.warning || 'Open-Meteo unreachable — press R to retry')}</div>
              </div>
            ` : `
              <div>
                <div class="ov-wx-top">
                  <div style="min-width:0;">
                    <div class="ov-wx-temp">${c.temp}°</div>
                    <div class="ov-wx-cond">${escapeHtml(c.label)}</div>
                    <div class="ov-wx-hl">${escapeHtml(wx.locationName)} · H ${c.high}° L ${c.low}°</div>
                  </div>
                  <div style="flex-shrink:0;">${weatherIconSvg(c.icon, 66)}</div>
                </div>

                <div class="ov-wx-pills">
                  <div class="ov-stat-box">
                    <div class="section-label">Rain Risk</div>
                    <div class="ov-stat-val mono">${c.precipProb}%</div>
                  </div>
                  <div class="ov-stat-box">
                    <div class="section-label">Wind</div>
                    <div class="ov-stat-val mono">${c.windSpeed} ${escapeHtml(wx.speedUnit)}</div>
                  </div>
                </div>
              </div>

              <div class="ov-spark-box">
                <div class="section-label" style="margin-bottom:2px;">Next 12 Hours</div>
                ${miniSparklineSvg(wx.hourly, 264, 74)}
              </div>

              <div class="ov-forecast">
                ${forecastRows}
              </div>
            `}
          </aside>
        </div>
      `;
    }

    return renderEinkShell({
      title: 'Daily Overview',
      subtitle: wx.locationName,
      icon: 'overview',
      bodyHtml,
      extraCss: OVERVIEW_CSS,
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
