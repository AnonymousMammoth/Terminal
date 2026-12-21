/**
 * TRMNL-style Combined Daily Overview screen (800x600 landscape).
 * Left: Today & Tomorrow agenda at a glance (prioritizes NOW/NEXT on busy days).
 * Right: Current weather hero + mini 12-hour sparkline + 3-day outlook.
 */
import { getCalendarData } from '../lib/icloud-caldav.js';
import { getLocalParts } from '../lib/ics-parser.js';
import { getWeatherData } from '../lib/weather.js';
import { weatherIconSvg } from '../lib/weather-icons.js';
import { escapeHtml, formatTime, renderTrmnlShell } from '../ui/trmnl-theme.js';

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

function miniSparklineSvg(hourly) {
  const slice = (hourly || []).slice(0, 12);
  if (slice.length < 2) return '';

  const W = 264;
  const H = 74;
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
  const labels = [0, 4, 8, slice.length - 1].map((i) => {
    const x = xAt(i);
    const y = yAt(slice[i].temp);
    return `
      <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2" fill="#FFFFFF" stroke="#000000" stroke-width="2.2"/>
      <text x="${x.toFixed(1)}" y="${(y - 7).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#000">${slice[i].temp}°</text>
      <text x="${x.toFixed(1)}" y="${H - 3}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#444" font-family="JetBrains Mono, monospace">${escapeHtml(slice[i].shortLabel)}</text>
    `;
  }).join('');

  return `
    <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
      <line x1="${padX}" y1="${padT + plotH}" x2="${W - padX}" y2="${padT + plotH}" stroke="#CCCCCC" stroke-width="1"/>
      <polyline points="${pts}" fill="none" stroke="#000000" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      ${labels}
    </svg>
  `;
}

const OVERVIEW_CSS = `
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
    border-bottom: 2px solid #000000;
    margin-bottom: 10px;
  }

  .ov-big-date {
    font-size: 30px;
    font-weight: 900;
    letter-spacing: -0.03em;
  }

  .ov-day-sub {
    font-size: 13px;
    font-weight: 700;
    color: #444444;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  .ov-list {
    display: flex;
    flex-direction: column;
    flex: 1;
    overflow: hidden;
  }

  .ov-item {
    display: grid;
    grid-template-columns: 64px 1fr auto;
    align-items: center;
    gap: 10px;
    padding: 8.5px 0;
    border-bottom: 1px solid #D8D8D8;
  }

  .ov-item:last-child {
    border-bottom: none;
  }

  .ov-item.is-now {
    background: #F1F1F1;
    margin: 0 -8px;
    padding: 8.5px 8px;
    border-radius: 6px;
    border-bottom-color: transparent;
  }

  .ov-item.is-past {
    opacity: 0.48;
  }

  .ov-time {
    font-family: "JetBrains Mono", monospace;
    font-size: 13px;
    font-weight: 800;
    white-space: nowrap;
  }

  .ov-title {
    font-size: 15px;
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ov-loc {
    font-size: 11.5px;
    color: #444444;
    font-weight: 500;
    margin-top: 1px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ov-section-divider {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 9px 0 4px 0;
  }

  .ov-section-divider::after {
    content: "";
    flex: 1;
    height: 1.5px;
    background: #000000;
  }

  .ov-right {
    border-left: 2px solid #000000;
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
    border-bottom: 1.5px solid #000000;
  }

  .ov-wx-temp {
    font-size: 54px;
    font-weight: 900;
    letter-spacing: -0.04em;
    line-height: 0.95;
  }

  .ov-wx-cond {
    font-size: 15px;
    font-weight: 800;
    margin-top: 4px;
  }

  .ov-wx-hl {
    font-size: 12px;
    font-weight: 600;
    color: #444444;
    margin-top: 2px;
  }

  .ov-wx-pills {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin: 10px 0;
  }

  .ov-stat-box {
    border: 1.5px solid #000000;
    border-radius: 6px;
    padding: 6px 9px;
  }

  .ov-stat-val {
    font-size: 15px;
    font-weight: 800;
    margin-top: 2px;
  }

  .ov-spark-box {
    border: 1.5px solid #000000;
    border-radius: 8px;
    padding: 8px 8px 4px 8px;
  }

  .ov-forecast {
    display: flex;
    flex-direction: column;
    border-top: 1.5px solid #000000;
    padding-top: 6px;
  }

  .ov-f-row {
    display: grid;
    grid-template-columns: 56px 28px 1fr auto;
    align-items: center;
    gap: 8px;
    padding: 5px 0;
    border-bottom: 1px solid #E0E0E0;
    font-size: 13px;
    font-weight: 700;
  }

  .ov-f-row:last-child {
    border-bottom: none;
  }

  .ov-f-cond {
    font-size: 12px;
    font-weight: 500;
    color: #444444;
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
    const [cal, wx] = await Promise.all([
      getCalendarData(cfg, { force }),
      getWeatherData(cfg, { force }),
    ]);

    const lp = getLocalParts(now, tz);
    const todayKey = formatYmd(lp.y, lp.mo, lp.d);
    const tomorrowKey = addDaysYmd(lp.y, lp.mo, lp.d, 1);
    const nowMs = now.getTime();

    const dateTitle = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(now);

    const todayEvents = [];
    const tomorrowEvents = [];

    for (const ev of cal.events) {
      const keys = getEventDayKeys(ev, tz);
      const ongoingFromYesterday = !ev.allDay && keys[0] < todayKey && ev.end.getTime() > nowMs;
      if (keys.includes(todayKey) || ongoingFromYesterday) {
        todayEvents.push(ev);
      }
      if (keys.includes(tomorrowKey)) {
        tomorrowEvents.push(ev);
      }
    }

    let nextMarked = false;

    const renderEventItem = (ev, allowLiveStatus) => {
      const isPast = allowLiveStatus && !ev.allDay && ev.end.getTime() < nowMs;
      const isNow = allowLiveStatus && !ev.allDay && ev.start.getTime() <= nowMs && ev.end.getTime() >= nowMs;
      let isNext = false;
      if (allowLiveStatus && !ev.allDay && !isPast && !isNow && !nextMarked) {
        isNext = true;
        nextMarked = true;
      }
      const cls = isNow ? ' is-now' : isPast ? ' is-past' : '';
      const badge = isNow
        ? '<span class="pill-solid">NOW</span>'
        : isNext
          ? '<span class="pill-outline">NEXT</span>'
          : `<span class="ov-day-sub" style="font-size:10px;">${escapeHtml(ev.calendar)}</span>`;

      return `
        <div class="ov-item${cls}">
          <span class="ov-time">${ev.allDay ? 'ALL DAY' : escapeHtml(formatTime(ev.start, tz, tf, { compact: true }))}</span>
          <div style="min-width:0;">
            <div class="ov-title">${escapeHtml(ev.title)}</div>
            ${ev.location ? `<div class="ov-loc">${escapeHtml(ev.location)}</div>` : ''}
          </div>
          <div>${badge}</div>
        </div>
      `;
    };

    const showToday = selectActiveSlice(todayEvents, nowMs, 5);
    const remainingSlots = Math.max(0, 7 - showToday.length);
    const showTomorrow = tomorrowEvents.slice(0, Math.min(3, remainingSlots));

    const c = wx.current;
    const forecastRows = (wx.daily || []).slice(1, 4).map((d) => `
      <div class="ov-f-row">
        <span>${escapeHtml(d.dayName)}</span>
        <span>${weatherIconSvg(d.icon, 24)}</span>
        <span class="ov-f-cond">${escapeHtml(d.label)}</span>
        <span class="mono">${d.high}° / <span style="color:#666;">${d.low}°</span></span>
      </div>
    `).join('');

    const badgeText = (cal.isDemo || wx.isDemo)
      ? 'DEMO'
      : (cal.status === 'error' || wx.status === 'error')
        ? 'ERROR'
        : (cal.status === 'cached' || wx.status === 'cached')
          ? 'CACHED'
          : '';

    const bodyHtml = `
      <div class="ov-grid">
        <section class="ov-left">
          <div class="ov-date-head">
            <span class="ov-big-date">${escapeHtml(dateTitle)}</span>
            <span class="pill-solid">${todayEvents.length} TODAY</span>
          </div>
          <div class="ov-list">
            ${showToday.length > 0
              ? showToday.map((ev) => renderEventItem(ev, true)).join('')
              : `<div style="padding:20px 0;font-size:15px;font-weight:700;color:#444;">${cal.status === 'error' ? 'Calendar sync error — check config.' : 'No events scheduled today.'}</div>`}
            ${showTomorrow.length > 0 ? `
              <div class="ov-section-divider"><span class="section-label">Tomorrow</span></div>
              ${showTomorrow.map((ev) => renderEventItem(ev, false)).join('')}
            ` : ''}
          </div>
        </section>

        <aside class="ov-right">
          <div>
            <div class="ov-wx-top">
              <div>
                <div class="ov-wx-temp">${c.temp}°</div>
                <div class="ov-wx-cond">${escapeHtml(c.label)}</div>
                <div class="ov-wx-hl">${escapeHtml(wx.locationName)} · H ${c.high}° L ${c.low}°</div>
              </div>
              <div>${weatherIconSvg(c.icon, 66)}</div>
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
            ${miniSparklineSvg(wx.hourly)}
          </div>

          <div class="ov-forecast">
            ${forecastRows}
          </div>
        </aside>
      </div>
    `;

    return renderTrmnlShell({
      title: 'Daily Overview',
      subtitle: wx.locationName,
      icon: 'overview',
      bodyHtml,
      extraCss: OVERVIEW_CSS,
      screenIndex,
      totalScreens,
      updatedLabel: formatTime(now, tz, tf, { compact: true }),
      battery,
      charging,
      badgeText,
    });
  },
};
