/**
 * E-ink "All-in-One" Wall Hub Screen ("One Page to Rule Them All").
 * Designed to work as your single permanent wall display — combining:
 *   - Date masthead + today/upcoming counters
 *   - Full Local Weather card: current hero, Wind/Rain/Humidity/Daylight bar,
 *     12-hour temperature + rain probability SVG chart, and 4-day (Portrait) / 3-day (Landscape) outlook
 *   - Today's Schedule (adaptive: full timeline on busy days; compact 1-line status + next-event countdown on clear days)
 *   - Mini Month Calendar(s) with event dots (current month on busy days; current + next month on clear days in Portrait)
 *   - Coming Up over the next `daysAhead` days (pixel-budgeted so rows never clip)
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

function diffDaysYmd(aKey, bKey) {
  const [ay, amo, ad] = aKey.split('-').map(Number);
  const [by, bmo, bd] = bKey.split('-').map(Number);
  return Math.round((Date.UTC(by, bmo - 1, bd) - Date.UTC(ay, amo - 1, ad)) / 86_400_000);
}

function getEventDayKeys(ev, timezone) {
  const startLp = getLocalParts(ev.start, timezone);
  if (ev.allDay) {
    const span = Math.max(1, Math.min(31, ev.daySpan || 1));
    const keys = [];
    for (let i = 0; i < span; i++) {
      keys.push(addDaysYmd(startLp.y, startLp.mo, startLp.d, i));
    }
    return keys;
  }
  return [formatYmd(startLp.y, startLp.mo, startLp.d)];
}

function formatDayGroupLabel(dayKey, tomorrowKey) {
  const [y, mo, d] = dayKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d, 12, 0, 0));
  const shortDate = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
    .format(dt)
    .replace(/,/g, '')
    .toUpperCase();
  return dayKey === tomorrowKey ? `TOMORROW · ${shortDate}` : shortDate;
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

function selectActiveTimed(events, nowMs, maxVisible) {
  if (events.length <= maxVisible) {
    return { visible: events, hiddenCount: 0 };
  }
  const firstActive = events.findIndex((e) => e.end.getTime() >= nowMs);
  let start = 0;
  if (firstActive === -1) {
    start = Math.max(0, events.length - maxVisible);
  } else if (firstActive > 1) {
    start = Math.min(firstActive - 1, Math.max(0, events.length - maxVisible));
  }
  const visible = events.slice(start, start + maxVisible);
  return { visible, hiddenCount: Math.max(0, events.length - visible.length) };
}

function renderMiniMonth(year, month, todayKey, eventDaySet, { showLegend = false } = {}) {
  const monthLabel = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(new Date(Date.UTC(year, month - 1, 15)));

  const firstDow = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const totalDays = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const cells = [];
  for (let i = 0; i < firstDow; i++) {
    cells.push('<div class="hm-cal-cell empty"></div>');
  }
  for (let d = 1; d <= totalDays; d++) {
    const key = formatYmd(year, month, d);
    const isToday = key === todayKey;
    const hasEvent = eventDaySet.has(key);
    cells.push(`
      <div class="hm-cal-cell${isToday ? ' today' : ''}">
        <span>${d}</span>
        ${hasEvent && !isToday ? '<i class="hm-cal-dot"></i>' : ''}
      </div>
    `);
  }

  return `
    <div class="hm-month">
      <div class="hm-month-head">
        <span class="hm-month-title">${escapeHtml(monthLabel)}</span>
        ${showLegend ? '<span class="hm-month-key">● EVENT</span>' : ''}
      </div>
      <div class="hm-cal-grid hm-cal-wk">
        <div>M</div><div>T</div><div>W</div><div>T</div><div>F</div><div>S</div><div>S</div>
      </div>
      <div class="hm-cal-grid hm-cal-days">
        ${cells.join('')}
      </div>
    </div>
  `;
}

function renderTempRainSparkline(hourly, W = 232, H = 64, patternId = 'hmRainHatch') {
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

  const barW = Math.max(7, Math.floor(plotW / slice.length) - 5);
  const rainBars = slice
    .map((h, i) => {
      if (!h.precipProb || h.precipProb < 15) return '';
      const bh = Math.max(3, Math.round((h.precipProb / 100) * (plotH * 0.72)));
      const x = xAt(i) - barW / 2;
      const y = padT + plotH - bh;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW}" height="${bh}" rx="1.5" fill="url(#${patternId})" stroke="#555555" stroke-width="0.8"/>`;
    })
    .join('');

  const pts = slice.map((h, i) => `${xAt(i).toFixed(1)},${yAt(h.temp).toFixed(1)}`).join(' ');
  const last = slice.length - 1;
  const markerIndices = [...new Set([0, Math.round(last / 3), Math.round((last * 2) / 3), last])];
  const labels = markerIndices
    .map((i) => {
      const x = xAt(i);
      const y = yAt(slice[i].temp);
      return `
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.8" fill="#FFFFFF" stroke="#000000" stroke-width="2.6"/>
        <text x="${x.toFixed(1)}" y="${(y - 7.5).toFixed(1)}" text-anchor="middle" font-size="12.5" font-weight="900" fill="#000000" font-family="Inter, sans-serif">${slice[i].temp}°</text>
        <text x="${x.toFixed(1)}" y="${H - 2}" text-anchor="middle" font-size="11" font-weight="900" fill="#000000" font-family="JetBrains Mono, monospace">${escapeHtml(slice[i].shortLabel)}</text>
      `;
    })
    .join('');

  return `
    <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <pattern id="${patternId}" width="4" height="4" patternUnits="userSpaceOnUse">
          <rect width="4" height="4" fill="#EFEFEF"/>
          <circle cx="1.5" cy="1.5" r="0.8" fill="#555555"/>
        </pattern>
      </defs>
      <line x1="${padX}" y1="${padT + plotH}" x2="${W - padX}" y2="${padT + plotH}" stroke="#333333" stroke-width="1.4"/>
      ${rainBars}
      <polyline points="${pts}" fill="none" stroke="#000000" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
      ${labels}
    </svg>
  `;
}

const HOME_CSS = `
  .hm-port svg,
  .hm-land svg {
    display: block;
  }

  /* ===== Mini Month (compact, fits 6-week months cleanly in <= 186px) ===== */
  .hm-month {
    border: 2px solid #000000;
    border-radius: 8px;
    padding: 6px 8px 6px 8px;
  }
  .hm-month-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 4px;
  }
  .hm-month-title {
    font-size: 14.5px;
    font-weight: 900;
    letter-spacing: -0.01em;
  }
  .hm-month-key {
    font-family: "JetBrains Mono", monospace;
    font-size: 10.5px;
    font-weight: 900;
    color: #000000;
    letter-spacing: 0.03em;
  }
  .hm-cal-grid {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    text-align: center;
  }
  .hm-cal-wk {
    font-family: "JetBrains Mono", monospace;
    font-size: 11.5px;
    font-weight: 900;
    color: #000000;
    padding-bottom: 3px;
    border-bottom: 1.5px solid #666666;
    margin-bottom: 2px;
  }
  .hm-cal-days {
    row-gap: 1px;
  }
  .hm-cal-cell {
    height: 21px;
    padding-bottom: 2px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-size: 14px;
    font-weight: 900;
    position: relative;
  }
  .hm-cal-cell.today {
    padding-bottom: 0;
  }
  .hm-cal-cell.today span {
    width: 21px;
    height: 21px;
    line-height: 21px;
    border-radius: 50%;
    background: #000000;
    color: #FFFFFF;
    font-weight: 900;
    font-size: 12.5px;
  }
  .hm-cal-dot {
    width: 4.5px;
    height: 4.5px;
    border-radius: 50%;
    background: #000000;
    position: absolute;
    bottom: 0;
  }

  /* ===== Shared Today & Upcoming rows ===== */
  .hm-sec-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 5px;
    border-bottom: 2.5px solid #000000;
    margin-bottom: 3px;
  }
  .hm-sec-sub {
    max-width: 245px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .hm-allday-row {
    display: flex;
    flex-wrap: nowrap;
    gap: 6px;
    margin: 2px 0 4px 0;
    overflow: hidden;
  }
  .hm-allday-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: #000000;
    color: #FFFFFF;
    padding: 3.5px 9px;
    border-radius: 4px;
    font-size: 13px;
    font-weight: 700;
    min-width: 0;
    max-width: 100%;
  }
  .hm-allday-tag {
    font-family: "JetBrains Mono", monospace;
    font-size: 10.5px;
    font-weight: 800;
    border-right: 1px solid #777777;
    padding-right: 6px;
    flex-shrink: 0;
  }
  .hm-ellipsis {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .hm-trow {
    display: grid;
    grid-template-columns: 74px 1fr auto;
    align-items: center;
    gap: 8px;
    padding: 5px 0;
    border-bottom: 1.4px solid #888888;
  }
  .hm-trow:last-child { border-bottom: none; }
  .hm-trow.is-now {
    background: #EFEFEF;
    border: 2px solid #000000;
    margin: 2px 0;
    padding: 5px 8px;
    border-radius: 6px;
  }
  .hm-trow.is-past { opacity: 0.64; }
  .hm-time {
    font-family: "JetBrains Mono", monospace;
    font-size: 15.5px;
    font-weight: 900;
    white-space: nowrap;
  }
  .hm-time.is-allday {
    font-size: 13.5px;
    letter-spacing: -0.02em;
  }
  .hm-title {
    font-size: 18px;
    font-weight: 900;
    letter-spacing: -0.015em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .hm-loc {
    font-size: 13px;
    font-weight: 700;
    color: #111111;
    margin-top: 1px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .hm-cal-tag {
    font-family: "JetBrains Mono", monospace;
    font-size: 11px;
    font-weight: 900;
    text-transform: uppercase;
    color: #000000;
    padding: 2px 6px;
    border: 1.6px solid #111111;
    border-radius: 4px;
    max-width: 108px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    display: inline-block;
  }
  .hm-clear-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    background: #F4F4F4;
    border: 2.2px solid #000000;
    border-radius: 8px;
    padding: 8px 12px;
    flex-shrink: 0;
  }
  .hm-clear-left {
    font-size: 15.5px;
    font-weight: 900;
    color: #000000;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .hm-clear-next {
    font-family: "JetBrains Mono", monospace;
    font-size: 13px;
    font-weight: 900;
    color: #000000;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }

  /* ===== Portrait (600x800 Wall Hub) ===== */
  .hm-port {
    display: flex;
    flex-direction: column;
    height: 100%;
    gap: 8px;
  }
  .hm-p-head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 10px;
    padding-bottom: 7px;
    border-bottom: 3px solid #000000;
    flex-shrink: 0;
  }
  .hm-p-kicker {
    font-size: 15px;
    font-weight: 900;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: #000000;
    margin-bottom: 2px;
  }
  .hm-p-date {
    font-size: 38px;
    font-weight: 900;
    letter-spacing: -0.03em;
    line-height: 0.98;
    white-space: nowrap;
  }
  .hm-p-head-right {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 4px;
    flex-shrink: 0;
    max-width: 245px;
  }
  .hm-p-loc {
    max-width: 235px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .hm-p-wx {
    border: 2.6px solid #000000;
    border-radius: 10px;
    padding: 7px 13px 7px 13px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    flex-shrink: 0;
  }
  .hm-p-wx-top {
    display: grid;
    grid-template-columns: 1fr 244px;
    gap: 11px;
    align-items: center;
  }
  .hm-p-hero {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .hm-p-hero-text {
    min-width: 0;
  }
  .hm-p-temp-row {
    display: flex;
    align-items: baseline;
    gap: 4px;
  }
  .hm-p-temp {
    font-size: 56px;
    font-weight: 900;
    letter-spacing: -0.04em;
    line-height: 0.9;
  }
  .hm-p-unit {
    font-size: 20px;
    font-weight: 900;
    color: #000000;
  }
  .hm-p-cond {
    font-size: 17.5px;
    font-weight: 900;
    margin-top: 3px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .hm-p-hl {
    font-size: 13.5px;
    font-weight: 800;
    color: #111111;
    margin-top: 2px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .hm-p-spark {
    border-left: 1.8px solid #666666;
    padding-left: 10px;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .hm-p-wx-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    border-top: 1.5px solid #888888;
    padding-top: 5px;
    font-family: "JetBrains Mono", monospace;
    font-size: 12px;
    font-weight: 900;
    color: #000000;
    white-space: nowrap;
  }
  .hm-p-wx-days {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 6px;
    border-top: 2px solid #000000;
    padding-top: 7px;
  }
  .hm-p-dchip {
    background: #F4F4F4;
    border: 1.8px solid #333333;
    border-radius: 6px;
    padding: 4px 7px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .hm-p-dchip-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 3px;
    font-size: 14px;
    font-weight: 900;
  }
  .hm-p-dchip-bot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-family: "JetBrains Mono", monospace;
    font-size: 13.5px;
    font-weight: 900;
  }
  .hm-p-drain {
    font-size: 11px;
    font-weight: 900;
    color: #000000;
  }
  .hm-p-today {
    flex: 1 1 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .hm-p-bottom {
    border-top: 3px solid #000000;
    padding-top: 8px;
    display: grid;
    grid-template-columns: 222px 1fr;
    gap: 13px;
    overflow: hidden;
  }
  .hm-p-bottom.is-busy {
    flex: 0 0 212px;
    height: 212px;
  }
  .hm-p-bottom.is-clear {
    flex: 1 1 0;
    min-height: 222px;
  }
  .hm-p-months {
    display: flex;
    flex-direction: column;
    gap: 7px;
    overflow: hidden;
  }
  .hm-p-upcoming {
    border-left: 2px solid #444444;
    padding-left: 12px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    min-width: 0;
  }
  .hm-up-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 4px;
    border-bottom: 2.2px solid #000000;
    margin-bottom: 7px;
    flex-shrink: 0;
  }
  .hm-up-group {
    margin-bottom: 7px;
  }
  .hm-up-group:last-child { margin-bottom: 0; }
  .hm-up-day {
    font-family: "JetBrains Mono", monospace;
    font-size: 13px;
    font-weight: 900;
    letter-spacing: 0.03em;
    color: #000000;
    margin-bottom: 2px;
  }
  .hm-up-row {
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-size: 16.5px;
    line-height: 1.3;
    margin-bottom: 3px;
  }
  .hm-up-row:last-child { margin-bottom: 0; }
  .hm-up-time {
    font-family: "JetBrains Mono", monospace;
    font-size: 13.5px;
    font-weight: 900;
    color: #000000;
    width: 58px;
    flex-shrink: 0;
    white-space: nowrap;
  }
  .hm-up-time.is-allday {
    font-size: 12px;
    letter-spacing: -0.02em;
  }
  .hm-up-title {
    font-weight: 900;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex: 1;
    min-width: 0;
  }
  .hm-p-bottom.is-clear .hm-up-group {
    margin-bottom: 10px;
  }
  .hm-p-bottom.is-clear .hm-up-day {
    font-size: 13.5px;
    margin-bottom: 3px;
  }
  .hm-p-bottom.is-clear .hm-up-row {
    font-size: 17.5px;
    margin-bottom: 4px;
  }
  .hm-p-bottom.is-clear .hm-up-time {
    font-size: 14px;
    width: 60px;
  }
  .hm-p-bottom.is-clear .hm-up-time.is-allday {
    font-size: 12.5px;
  }

  /* ===== Landscape (800x600 Wall Hub) ===== */
  .hm-land {
    display: grid;
    grid-template-columns: 1fr 312px;
    gap: 18px;
    height: 100%;
  }
  .hm-l-left {
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow: hidden;
  }
  .hm-l-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 8px;
    border-bottom: 2.5px solid #000000;
    margin-bottom: 7px;
    flex-shrink: 0;
  }
  .hm-l-date {
    font-size: 29px;
    font-weight: 900;
    letter-spacing: -0.03em;
  }
  .hm-l-list {
    display: flex;
    flex-direction: column;
    flex: 1;
    overflow: hidden;
  }
  .hm-l-more {
    font-family: "JetBrains Mono", monospace;
    font-size: 11px;
    font-weight: 800;
    color: #111111;
    padding: 3px 0 1px 0;
  }
  .hm-l-divider {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 7px 0 3px 0;
  }
  .hm-l-divider::after {
    content: "";
    flex: 1;
    height: 2px;
    background: #000000;
  }
  .hm-l-uprow {
    display: grid;
    grid-template-columns: 78px 1fr auto;
    align-items: center;
    gap: 8px;
    padding: 5.5px 0;
    border-bottom: 1.4px solid #888888;
  }
  .hm-l-uprow:last-child { border-bottom: none; }
  .hm-l-upday {
    font-family: "JetBrains Mono", monospace;
    font-size: 11px;
    font-weight: 900;
    color: #000000;
    white-space: nowrap;
  }
  .hm-l-uptime {
    font-family: "JetBrains Mono", monospace;
    font-size: 11px;
    font-weight: 800;
    color: #222222;
    margin-top: 1px;
    white-space: nowrap;
  }
  .hm-l-right {
    border-left: 2.5px solid #000000;
    padding-left: 16px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 7px;
    overflow: hidden;
  }
  .hm-l-wx-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 6px;
    border-bottom: 2px solid #000000;
  }
  .hm-l-temp {
    font-size: 46px;
    font-weight: 900;
    letter-spacing: -0.04em;
    line-height: 0.92;
  }
  .hm-l-cond {
    font-size: 14.5px;
    font-weight: 900;
    margin-top: 3px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .hm-l-meta {
    font-family: "JetBrains Mono", monospace;
    font-size: 11px;
    font-weight: 800;
    color: #111111;
    margin-top: 2px;
    white-space: nowrap;
  }
  .hm-l-spark {
    border: 1.8px solid #000000;
    border-radius: 7px;
    padding: 5px 6px 3px 6px;
  }
  .hm-l-days {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 5px;
  }
  .hm-l-dchip {
    background: #F4F4F4;
    border: 1px solid #CCCCCC;
    border-radius: 5px;
    padding: 3px 6px;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
`;

export default {
  id: 'home',
  name: 'All-in-One',
  icon: 'home',
  hotkey: 'H',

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

    const todayAllDay = [];
    const todayTimed = [];
    const upcomingByDay = new Map();
    const eventDaySet = new Set();

    for (const ev of cal.events) {
      const keys = getEventDayKeys(ev, tz);
      for (const dk of keys) eventDaySet.add(dk);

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
        const startKey = keys[0];
        const ongoingFromYesterday = startKey < todayKey && ev.end.getTime() > nowMs;
        if (startKey === todayKey || ongoingFromYesterday) {
          todayTimed.push(ev);
        } else if (startKey > todayKey && startKey <= maxDayKey) {
          if (!upcomingByDay.has(startKey)) upcomingByDay.set(startKey, []);
          upcomingByDay.get(startKey).push(ev);
        }
      }
    }

    const sortedDays = [...upcomingByDay.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    const orderedUpcoming = [];
    for (const [dayKey, evs] of sortedDays) {
      for (const ev of evs) orderedUpcoming.push({ ...ev, dayKey });
    }

    const totalToday = todayAllDay.length + todayTimed.length;
    const totalUpcoming = orderedUpcoming.length;
    const c = wx.current;
    const wxOffline = Boolean(wx.unavailable || !c);
    const calError = cal.status === 'error' || cal.status === 'partial';
    const tempUnitShort = (wx.tempUnit || '°C').replace('°', '');

    const badgeText = (cal.isDemo || wx.isDemo)
      ? 'DEMO'
      : (calError || wx.status === 'error')
        ? 'ERROR'
        : (cal.status === 'cached' || wx.status === 'cached')
          ? 'CACHED'
          : '';

    const nextUpcoming = orderedUpcoming[0] || null;
    let clearNextText = calError
      ? (cal.warning || 'Check iCloud / ICS config')
      : `NO EVENTS IN NEXT ${daysAhead}D`;
    if (nextUpcoming && !calError) {
      const delta = diffDaysYmd(todayKey, nextUpcoming.dayKey);
      const when = delta === 1 ? 'TOMORROW' : `IN ${delta}D`;
      clearNextText = `NEXT (${when}): ${nextUpcoming.title}`;
    } else if (nextUpcoming && calError) {
      clearNextText = cal.warning || 'Some calendars failed to sync';
    }

    const summaryPill = calError
      ? (totalToday > 0 ? `SYNC ERROR · ${totalToday} TODAY` : totalUpcoming > 0 ? `SYNC ERROR · ${totalUpcoming} UPCOMING` : 'CALENDAR SYNC ERROR')
      : totalToday > 0
        ? `${totalToday} TODAY · ${totalUpcoming} UPCOMING`
        : `CLEAR TODAY · ${totalUpcoming} UPCOMING`;

    let nextMarked = false;
    const renderTodayEventRow = (ev) => {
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
          : `<span class="hm-cal-tag">${escapeHtml(ev.calendar)}</span>`;
      const timeLabel = ev.allDay ? 'ALL DAY' : formatTime(ev.start, tz, tf, { compact: true });
      const spanTag = ev.allDay && ev.daySpan > 1 ? ` (${ev.daySpan}d)` : '';

      return `
        <div class="hm-trow${cls}">
          <span class="hm-time${ev.allDay ? ' is-allday' : ''}">${escapeHtml(timeLabel)}</span>
          <div style="min-width:0;">
            <div class="hm-title">${escapeHtml(ev.title)}${escapeHtml(spanTag)}</div>
            ${ev.location ? `<div class="hm-loc">${escapeHtml(ev.location)}</div>` : ''}
          </div>
          <div>${badge}</div>
        </div>
      `;
    };

    let bodyHtml;

    if (isPortrait) {
      const fourDays = (wx.daily || []).slice(1, 5).map((d) => `
        <div class="hm-p-dchip">
          <div class="hm-p-dchip-top">
            <span>${escapeHtml(d.dayName)}</span>
            ${weatherIconSvg(d.icon, 20)}
          </div>
          <div class="hm-p-dchip-bot">
            <span>${d.high}°<span style="color:#666;">/${d.low}°</span></span>
            ${d.precipProb >= 20 ? `<span class="hm-p-drain">${d.precipProb}%</span>` : ''}
          </div>
        </div>
      `).join('');

      let todaySectionHtml = '';
      if (totalToday > 0) {
        const estimateRowPx = (ev) => {
          const isNow = !ev.allDay && ev.start.getTime() <= nowMs && ev.end.getTime() >= nowMs;
          return (ev.location ? 49 : 33) + (isNow ? 7 : 0);
        };
        const selectPortraitTodayRows = (maxRows) => {
          const maxAllDayRows = todayTimed.length > 0 ? Math.min(2, todayAllDay.length) : Math.min(maxRows, todayAllDay.length);
          const vAll = todayAllDay.slice(0, maxAllDayRows);
          const { visible: vTimed, hiddenCount: hTimed } = selectActiveTimed(todayTimed, nowMs, Math.max(0, maxRows - vAll.length));
          const rows = [...vAll, ...vTimed];
          const hidden = (todayAllDay.length - vAll.length) + hTimed;
          const estPx = rows.reduce((sum, ev) => sum + estimateRowPx(ev), 0);
          return { rows, hidden, estPx };
        };

        let picked = selectPortraitTodayRows(4);
        if (picked.rows.length === 4 && picked.estPx > 184) {
          picked = selectPortraitTodayRows(3);
        }
        const visTodayRows = picked.rows;
        const hiddenTotal = picked.hidden;
        const rightLabel = hiddenTotal > 0
          ? `+${hiddenTotal} more today`
          : cal.calendars.slice(0, 3).join(' · ');

        todaySectionHtml = `
          <section class="hm-p-today">
            <div class="hm-sec-head">
              <span class="section-label">Today&rsquo;s Schedule</span>
              <span class="section-label hm-sec-sub">${escapeHtml(rightLabel)}</span>
            </div>
            ${visTodayRows.map(renderTodayEventRow).join('')}
          </section>
        `;
      } else {
        todaySectionHtml = `
          <div class="hm-clear-bar">
            <span class="hm-clear-left">${calError ? 'Calendar sync error' : 'Clear schedule today'}</span>
            <span class="hm-clear-next">${escapeHtml(clearNextText)}</span>
          </div>
        `;
      }

      // Pixel-budgeted Coming Up groups so nothing clips at the bottom border
      const availUpPx = totalToday > 0 ? 175 : 336;
      let usedPx = 0;
      let shownUpcomingCount = 0;
      const upGroupsHtml = [];

      for (const [dayKey, evs] of sortedDays) {
        const headerCost = totalToday > 0 ? 20 : 23;
        const rowCost = totalToday > 0 ? 25 : 28;
        const groupGap = upGroupsHtml.length > 0 ? (totalToday > 0 ? 7 : 10) : 0;
        if (usedPx + groupGap + headerCost + rowCost > availUpPx) break;

        usedPx += groupGap + headerCost;
        const maxPerDay = totalToday > 0 ? 2 : 3;
        const take = [];
        for (const ev of evs) {
          if (take.length >= maxPerDay) break;
          if (usedPx + rowCost > availUpPx) break;
          take.push(ev);
          usedPx += rowCost;
          shownUpcomingCount++;
        }
        if (take.length === 0) break;

        upGroupsHtml.push(`
          <div class="hm-up-group">
            <div class="hm-up-day">${escapeHtml(formatDayGroupLabel(dayKey, tomorrowKey))}</div>
            ${take.map((ev) => `
              <div class="hm-up-row">
                <span class="hm-up-time${ev.allDay ? ' is-allday' : ''}">${ev.allDay ? 'ALL DAY' : escapeHtml(formatTime(ev.start, tz, tf, { compact: true }))}</span>
                <span class="hm-up-title">${escapeHtml(ev.title)}${ev.allDay && ev.daySpan > 1 ? ` (${ev.daySpan}d)` : ''}</span>
              </div>
            `).join('')}
          </div>
        `);
      }

      const hiddenUpcoming = Math.max(0, totalUpcoming - shownUpcomingCount);
      const nextMonthYear = lp.mo === 12 ? lp.y + 1 : lp.y;
      const nextMonthNum = lp.mo === 12 ? 1 : lp.mo + 1;

      const monthsHtml = totalToday === 0
        ? `
          ${renderMiniMonth(lp.y, lp.mo, todayKey, eventDaySet, { showLegend: true })}
          ${renderMiniMonth(nextMonthYear, nextMonthNum, todayKey, eventDaySet)}
        `
        : renderMiniMonth(lp.y, lp.mo, todayKey, eventDaySet, { showLegend: true });

      bodyHtml = `
        <div class="hm-port">
          <header class="hm-p-head">
            <div style="min-width:0;">
              <div class="hm-p-kicker">${escapeHtml(weekdayLong)}</div>
              <div class="hm-p-date">${lp.d} ${escapeHtml(monthLong)}</div>
            </div>
            <div class="hm-p-head-right">
              <span class="pill-solid">${summaryPill}</span>
              <span class="section-label hm-p-loc">${escapeHtml(wx.locationName)} · ${lp.y}</span>
            </div>
          </header>

          <section class="hm-p-wx">
            ${wxOffline ? `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding:12px 4px;">
                <div style="min-width:0;">
                  <div class="hm-p-temp-row">
                    <span class="hm-p-temp mono">--°</span>
                    <span class="hm-p-unit">${escapeHtml(tempUnitShort)}</span>
                  </div>
                  <div class="hm-p-cond">Weather Unavailable</div>
                  <div class="hm-p-hl">${escapeHtml(wx.warning || 'Open-Meteo unreachable — press R to retry')}</div>
                </div>
                <span class="pill-solid">OFFLINE</span>
              </div>
            ` : `
              <div class="hm-p-wx-top">
                <div class="hm-p-hero">
                  <div style="flex-shrink:0;">${weatherIconSvg(c.icon, 64)}</div>
                  <div class="hm-p-hero-text">
                    <div class="hm-p-temp-row">
                      <span class="hm-p-temp">${c.temp}°</span>
                      <span class="hm-p-unit">${escapeHtml(tempUnitShort)}</span>
                    </div>
                    <div class="hm-p-cond">${escapeHtml(c.label)}</div>
                    <div class="hm-p-hl">Feels ${c.feelsLike}° · H ${c.high}° L ${c.low}°</div>
                  </div>
                </div>
                <div class="hm-p-spark">
                  <div class="section-label" style="font-size:11px;">Next 12h · Temp &amp; Rain</div>
                  ${renderTempRainSparkline(wx.hourly, 232, 68, 'hmRainP')}
                </div>
              </div>

              <div class="hm-p-wx-meta">
                <span>WIND ${c.windSpeed} ${escapeHtml(wx.speedUnit)} ${escapeHtml(c.windDir)}</span>
                <span>RAIN ${c.precipProb}%</span>
                <span>HUM ${c.humidity}%</span>
                <span>↑${escapeHtml(c.sunrise)} ↓${escapeHtml(c.sunset)}</span>
              </div>

              <div class="hm-p-wx-days">
                ${fourDays}
              </div>
            `}
          </section>

          ${todaySectionHtml}

          <section class="hm-p-bottom ${totalToday > 0 ? 'is-busy' : 'is-clear'}">
            <div class="hm-p-months">
              ${monthsHtml}
            </div>
            <div class="hm-p-upcoming">
              <div class="hm-up-head">
                <span class="section-label">Coming Up</span>
                <span class="section-label">${daysAhead}D${hiddenUpcoming > 0 ? ` · +${hiddenUpcoming}` : ''}</span>
              </div>
              ${upGroupsHtml.length > 0
                ? upGroupsHtml.join('')
                : `<div style="padding:10px 0;font-size:12.5px;color:#555;font-weight:600;">No upcoming events in the next ${daysAhead} days.</div>`}
            </div>
          </section>
        </div>
      `;
    } else {
      // Landscape (800x600): Left = Today + Coming Up, Right = Weather + Sparkline + 3-Day + Mini Month
      const maxTodayRowsL = totalUpcoming > 0 ? 4 : 5;
      const maxAllDayL = todayTimed.length > 0 ? Math.min(2, todayAllDay.length) : Math.min(maxTodayRowsL, todayAllDay.length);
      const visAllDayL = todayAllDay.slice(0, maxAllDayL);
      const hiddenAllDayL = todayAllDay.length - visAllDayL.length;
      const maxTimed = Math.max(0, maxTodayRowsL - visAllDayL.length);
      const { visible: visTimed, hiddenCount: hiddenTimedL } = selectActiveTimed(todayTimed, nowMs, maxTimed);
      const hiddenTodayL = hiddenAllDayL + hiddenTimedL;
      const visTodayRowsL = [...visAllDayL, ...visTimed];
      const todayEstPx = totalToday === 0
        ? 44
        : visTodayRowsL.reduce((sum, ev) => {
            const isNow = !ev.allDay && ev.start.getTime() <= nowMs && ev.end.getTime() >= nowMs;
            return sum + (ev.location ? 52 : 36) + (isNow ? 7 : 0);
          }, 0)
          + (hiddenTodayL > 0 ? 22 : 0);
      const upcomingSlots = Math.max(2, Math.floor((468 - todayEstPx - 28) / 41));
      const showUpcoming = orderedUpcoming.slice(0, upcomingSlots);
      const hiddenUpcoming = Math.max(0, totalUpcoming - showUpcoming.length);

      const threeDays = (wx.daily || []).slice(1, 4).map((d) => `
        <div class="hm-l-dchip">
          <div class="hm-p-dchip-top" style="font-size:11px;">
            <span>${escapeHtml(d.dayName)}</span>
            ${weatherIconSvg(d.icon, 18)}
          </div>
          <div class="mono" style="font-size:10.5px;font-weight:800;">
            ${d.high}°<span style="color:#666;">/${d.low}°</span>
          </div>
        </div>
      `).join('');

      bodyHtml = `
        <div class="hm-land">
          <section class="hm-l-left">
            <div class="hm-l-head">
              <span class="hm-l-date">${escapeHtml(dateTitle)}</span>
              <span class="pill-solid">${summaryPill}</span>
            </div>
            <div class="hm-l-list">
              ${totalToday > 0 ? `
                ${visTodayRowsL.map(renderTodayEventRow).join('')}
                ${hiddenTodayL > 0 ? `<div class="hm-l-more">+${hiddenTodayL} more today</div>` : ''}
              ` : `
                <div class="hm-clear-bar" style="padding:6px 10px;margin-bottom:3px;">
                  <span class="hm-clear-left">${calError ? 'Calendar sync error' : 'Clear today'}</span>
                  <span class="hm-clear-next">${escapeHtml(clearNextText)}</span>
                </div>
              `}
              ${showUpcoming.length > 0 ? `
                <div class="hm-l-divider">
                  <span class="section-label">Coming Up · Next ${daysAhead}D${hiddenUpcoming > 0 ? ` (+${hiddenUpcoming})` : ''}</span>
                </div>
                ${showUpcoming.map((ev) => `
                  <div class="hm-l-uprow">
                    <div style="display:flex;flex-direction:column;line-height:1.15;">
                      <span class="hm-l-upday">${escapeHtml(formatCompactDayBadge(ev.dayKey, tomorrowKey))}</span>
                      <span class="hm-l-uptime">${ev.allDay ? 'ALL DAY' : escapeHtml(formatTime(ev.start, tz, tf, { compact: true }))}</span>
                    </div>
                    <div style="min-width:0;">
                      <div class="hm-title" style="font-size:15.5px;">${escapeHtml(ev.title)}${ev.allDay && ev.daySpan > 1 ? ` (${ev.daySpan}d)` : ''}</div>
                    </div>
                    <div><span class="hm-cal-tag">${escapeHtml(ev.calendar)}</span></div>
                  </div>
                `).join('')}
              ` : (totalToday === 0 ? `<div style="padding:14px 0;font-size:13px;color:#555;font-weight:600;">No upcoming events in the next ${daysAhead} days.</div>` : '')}
            </div>
          </section>

          <aside class="hm-l-right">
            ${wxOffline ? `
              <div class="hm-l-wx-top" style="padding:10px 0;">
                <div style="min-width:0;">
                  <div class="hm-p-temp-row">
                    <span class="hm-l-temp mono">--°</span>
                    <span class="hm-p-unit">${escapeHtml(tempUnitShort)}</span>
                  </div>
                  <div class="hm-l-cond">Weather Unavailable</div>
                  <div class="hm-l-meta">${escapeHtml(wx.warning || 'Open-Meteo offline')}</div>
                </div>
                <span class="pill-solid">OFFLINE</span>
              </div>
            ` : `
              <div class="hm-l-wx-top">
                <div style="min-width:0;">
                  <div class="hm-p-temp-row">
                    <span class="hm-l-temp">${c.temp}°</span>
                    <span class="hm-p-unit">${escapeHtml(tempUnitShort)}</span>
                  </div>
                  <div class="hm-l-cond">${escapeHtml(c.label)}</div>
                  <div class="hm-l-meta">H ${c.high}° L ${c.low}° · Rain ${c.precipProb}% · ${c.windSpeed}${escapeHtml(wx.speedUnit)}</div>
                </div>
                <div style="flex-shrink:0;">${weatherIconSvg(c.icon, 56)}</div>
              </div>

              <div class="hm-l-spark">
                <div class="section-label" style="font-size:9.5px;margin-bottom:1px;">Next 12h · ↑${escapeHtml(c.sunrise)} ↓${escapeHtml(c.sunset)}</div>
                ${renderTempRainSparkline(wx.hourly, 276, 56, 'hmRainL')}
              </div>

              <div class="hm-l-days">
                ${threeDays}
              </div>
            `}

            ${renderMiniMonth(lp.y, lp.mo, todayKey, eventDaySet, { showLegend: true })}
          </aside>
        </div>
      `;
    }

    return renderEinkShell({
      title: 'All-in-One',
      subtitle: wx.locationName,
      icon: 'home',
      bodyHtml,
      extraCss: HOME_CSS,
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
