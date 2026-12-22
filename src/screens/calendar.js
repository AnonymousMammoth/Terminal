/**
 * E-ink iCloud Calendar screen.
 *   - Portrait  (600x800): Big Date + Today's Agenda on the top 60%, Mini Month Grid + Coming Up
 *                          cleanly balanced side-by-side across the bottom 40%.
 *   - Landscape (800x600): Today's Agenda on left, Mini Month Grid + Coming Up stacked on right.
 */
import { getCalendarData } from '../lib/icloud-caldav.js';
import { getLocalParts } from '../lib/ics-parser.js';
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
    for (let i = 0; i < span; i++) {
      keys.push(addDaysYmd(startLp.y, startLp.mo, startLp.d, i));
    }
    return keys;
  }
  return [formatYmd(startLp.y, startLp.mo, startLp.d)];
}

function formatShortDayHeader(dayKey, tomorrowKey) {
  const [y, mo, d] = dayKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d, 12, 0, 0));
  const wd = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(dt);
  return dayKey === tomorrowKey ? `Tomorrow · ${wd}` : wd;
}

function renderMiniMonth(year, month, todayDay, eventDaySet) {
  const monthLabel = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(
    new Date(Date.UTC(year, month - 1, 15))
  );
  const firstDow = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const totalDays = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const cells = [];
  for (let i = 0; i < firstDow; i++) {
    cells.push('<div class="cal-cell empty"></div>');
  }
  for (let d = 1; d <= totalDays; d++) {
    const key = formatYmd(year, month, d);
    const isToday = d === todayDay;
    const hasEvent = eventDaySet.has(key);
    cells.push(`
      <div class="cal-cell${isToday ? ' today' : ''}">
        <span>${d}</span>
        ${hasEvent && !isToday ? '<i class="cal-dot"></i>' : ''}
      </div>
    `);
  }

  return `
    <div class="mini-month">
      <div class="mini-month-head">
        <span class="mini-month-title">${escapeHtml(monthLabel)}</span>
      </div>
      <div class="cal-grid cal-weekdays">
        <div>M</div><div>T</div><div>W</div><div>T</div><div>F</div><div>S</div><div>S</div>
      </div>
      <div class="cal-grid cal-days">
        ${cells.join('')}
      </div>
    </div>
  `;
}

function selectVisibleTodayEvents(events, nowMs, maxVisible) {
  if (events.length <= maxVisible) {
    return { visible: events, hiddenBefore: 0, hiddenAfter: 0 };
  }
  const firstActiveIdx = events.findIndex((e) => e.end.getTime() >= nowMs);
  if (firstActiveIdx <= 1) {
    return {
      visible: events.slice(0, maxVisible),
      hiddenBefore: 0,
      hiddenAfter: events.length - maxVisible,
    };
  }
  if (firstActiveIdx === -1) {
    const start = Math.max(0, events.length - maxVisible);
    return { visible: events.slice(start), hiddenBefore: start, hiddenAfter: 0 };
  }
  const start = Math.min(firstActiveIdx - 1, Math.max(0, events.length - maxVisible));
  return {
    visible: events.slice(start, start + maxVisible),
    hiddenBefore: start,
    hiddenAfter: Math.max(0, events.length - (start + maxVisible)),
  };
}

const CALENDAR_CSS = `
  /* Shared calendar elements */
  .cal-main {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .today-header {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    padding-bottom: 10px;
    border-bottom: 3px solid #000000;
    margin-bottom: 9px;
  }
  .today-weekday {
    font-size: 15px;
    font-weight: 900;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: #000000;
    margin-bottom: 2px;
  }
  .today-date {
    font-size: 38px;
    font-weight: 900;
    letter-spacing: -0.03em;
    line-height: 0.98;
  }
  .allday-row {
    display: flex;
    flex-wrap: nowrap;
    gap: 6px;
    margin-bottom: 9px;
    overflow: hidden;
  }
  .allday-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: #000000;
    color: #FFFFFF;
    padding: 4px 10px;
    border-radius: 5px;
    font-size: 12.5px;
    font-weight: 700;
    min-width: 0;
    max-width: 100%;
  }
  .allday-pill-text {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .allday-tag {
    font-family: "JetBrains Mono", monospace;
    font-size: 10px;
    font-weight: 700;
    opacity: 0.85;
    border-right: 1px solid #666;
    padding-right: 6px;
    flex-shrink: 0;
  }
  .event-list {
    display: flex;
    flex-direction: column;
    flex: 1;
    overflow: hidden;
  }
  .event-row {
    display: grid;
    grid-template-columns: 78px 16px 1fr;
    align-items: start;
    gap: 8px;
    padding: 7.5px 0;
    border-bottom: 1.4px solid #888888;
  }
  .event-row:last-child { border-bottom: none; }
  .event-row.is-past { opacity: 0.64; }
  .event-row.is-now {
    background: #EFEFEF;
    border: 2px solid #000000;
    margin: 2px 0;
    padding: 7.5px 8px;
    border-radius: 6px;
  }
  .ev-time {
    display: flex;
    flex-direction: column;
    line-height: 1.2;
  }
  .ev-start {
    font-size: 17px;
    font-weight: 900;
    color: #000000;
    white-space: nowrap;
  }
  .ev-start.is-allday {
    font-size: 14.5px;
    letter-spacing: -0.02em;
  }
  .ev-end {
    font-size: 13.5px;
    font-weight: 800;
    color: #111111;
    margin-top: 2px;
    white-space: nowrap;
  }
  .ev-rail {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding-top: 4px;
  }
  .ev-dot {
    width: 11px;
    height: 11px;
    border-radius: 50%;
    border: 2.6px solid #000000;
    background: #FFFFFF;
  }
  .event-row.is-now .ev-dot,
  .event-row.is-next .ev-dot { background: #000000; }
  .ev-body { min-width: 0; }
  .ev-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .ev-title {
    font-size: 18.5px;
    font-weight: 900;
    letter-spacing: -0.015em;
    color: #000000;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ev-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 3px;
    font-size: 13.5px;
    color: #111111;
    font-weight: 700;
  }
  .ev-loc {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ev-cal-tag {
    font-family: "JetBrains Mono", monospace;
    font-size: 11px;
    font-weight: 900;
    text-transform: uppercase;
    padding: 1.5px 6px;
    border: 1.6px solid #111111;
    border-radius: 4px;
    color: #000000;
    flex-shrink: 0;
  }
  .empty-card {
    flex: 1;
    border: 2.2px dashed #444444;
    border-radius: 10px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    margin-top: 8px;
    padding: 16px;
    text-align: center;
  }
  .empty-title { font-size: 22px; font-weight: 900; }
  .empty-sub { font-size: 14.5px; color: #111111; font-weight: 700; }
  .more-note {
    margin-top: auto;
    padding-top: 6px;
    font-size: 12.5px;
    font-weight: 800;
    color: #000000;
  }

  .mini-month {
    border: 2.2px solid #000000;
    border-radius: 8px;
    padding: 9px 10px 8px 10px;
  }
  .mini-month-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 6px;
  }
  .mini-month-title {
    font-size: 15px;
    font-weight: 900;
    letter-spacing: -0.01em;
  }
  .cal-grid {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    text-align: center;
  }
  .cal-weekdays {
    font-family: "JetBrains Mono", monospace;
    font-size: 11px;
    font-weight: 900;
    color: #000000;
    padding-bottom: 4px;
    border-bottom: 1.5px solid #666666;
    margin-bottom: 4px;
  }
  .cal-days { row-gap: 2px; }
  .cal-cell {
    height: 24px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-size: 14.5px;
    font-weight: 900;
    position: relative;
  }
  .cal-cell.today span {
    width: 23px;
    height: 23px;
    line-height: 23px;
    border-radius: 50%;
    background: #000000;
    color: #FFFFFF;
    font-weight: 900;
  }
  .cal-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: #000000;
    position: absolute;
    bottom: 0;
  }
  .upcoming-box {
    display: flex;
    flex-direction: column;
    flex: 1;
    overflow: hidden;
  }
  .upcoming-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 5px;
    border-bottom: 2.2px solid #000000;
    margin-bottom: 7px;
  }
  .up-day-group { margin-bottom: 7px; }
  .up-day-label {
    font-family: "JetBrains Mono", monospace;
    font-size: 12.5px;
    font-weight: 900;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: #000000;
    margin-bottom: 3px;
  }
  .up-item {
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-size: 15.5px;
    line-height: 1.32;
    margin-bottom: 3px;
  }
  .up-time {
    font-family: "JetBrains Mono", monospace;
    font-size: 13px;
    font-weight: 900;
    color: #000000;
    width: 58px;
    flex-shrink: 0;
    white-space: nowrap;
  }
  .up-time.is-allday {
    font-size: 11.5px;
    letter-spacing: -0.02em;
  }
  .up-title {
    font-weight: 900;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Landscape (800x600) */
  .cal-layout {
    display: grid;
    grid-template-columns: 1fr 294px;
    gap: 20px;
    height: 100%;
  }
  .cal-side {
    border-left: 2.5px solid #000000;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 13px;
    overflow: hidden;
  }

  /* Portrait (600x800 Wall Poster Layout) */
  .cal-port {
    display: flex;
    flex-direction: column;
    height: 100%;
    gap: 12px;
  }
  .cal-port-top {
    flex: 1 1 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .cal-port-top .today-date {
    font-size: 40px;
  }
  .cal-port-top .ev-title {
    font-size: 19px;
  }
  .cal-port-top .event-row {
    padding-top: 6.5px;
    padding-bottom: 6.5px;
  }
  .cal-port-bottom {
    flex: 0 0 252px;
    height: 252px;
    border-top: 3px solid #000000;
    padding-top: 11px;
    display: grid;
    grid-template-columns: 244px 1fr;
    gap: 15px;
    overflow: hidden;
  }
  .cal-port-bottom .mini-month {
    align-self: start;
  }
  .cal-port-bottom .upcoming-box {
    border-left: 2px solid #444444;
    padding-left: 14px;
  }
  .cal-port-bottom .up-day-group {
    margin-bottom: 5px;
  }
  .cal-port-bottom .up-day-label {
    margin-bottom: 2px;
  }
  .cal-port-bottom .up-time {
    width: 58px;
  }
`;

export default {
  id: 'calendar',
  name: 'iCloud Calendar',
  icon: 'calendar',
  hotkey: 'C',

  async render({ cfg, now, screenIndex, totalScreens, battery, charging, force }) {
    const tz = cfg.display.timezone;
    const tf = cfg.display.timeFormat;
    const isPortrait = cfg.display.orientation === 'portrait' || cfg.display.height > cfg.display.width;
    const width = isPortrait ? 600 : 800;
    const height = isPortrait ? 800 : 600;

    const calData = await getCalendarData(cfg, { force });

    const lp = getLocalParts(now, tz);
    const todayKey = formatYmd(lp.y, lp.mo, lp.d);
    const tomorrowKey = addDaysYmd(lp.y, lp.mo, lp.d, 1);
    const maxDayKey = addDaysYmd(lp.y, lp.mo, lp.d, Number(cfg.calendar.daysAhead || 10));

    const weekdayName = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long' }).format(now);
    const monthLong = new Intl.DateTimeFormat('en-GB', { timeZone: tz, month: 'long' }).format(now);

    const todayAllDay = [];
    const todayTimed = [];
    const upcomingByDay = new Map();
    const eventDaySet = new Set();
    const nowMs = now.getTime();

    for (const ev of calData.events) {
      const dayKeys = getEventDayKeys(ev, tz);
      for (const dk of dayKeys) eventDaySet.add(dk);

      if (ev.allDay) {
        if (dayKeys.includes(todayKey)) {
          todayAllDay.push(ev);
        } else {
          const firstFuture = dayKeys.find((dk) => dk > todayKey && dk <= maxDayKey);
          if (firstFuture) {
            if (!upcomingByDay.has(firstFuture)) upcomingByDay.set(firstFuture, []);
            upcomingByDay.get(firstFuture).push(ev);
          }
        }
      } else {
        const startKey = dayKeys[0];
        const ongoingFromYesterday = startKey < todayKey && ev.end.getTime() > nowMs;
        if (startKey === todayKey || ongoingFromYesterday) {
          todayTimed.push(ev);
        } else if (startKey > todayKey && startKey <= maxDayKey) {
          if (!upcomingByDay.has(startKey)) upcomingByDay.set(startKey, []);
          upcomingByDay.get(startKey).push(ev);
        }
      }
    }

    const totalTodayRaw = todayAllDay.length + todayTimed.length;
    const maxTotalToday = (isPortrait && totalTodayRaw > 6) ? 5 : 6;
    const maxAllDay = todayTimed.length > 0 ? Math.min(2, todayAllDay.length) : Math.min(maxTotalToday, todayAllDay.length);
    const visAllDay = todayAllDay.slice(0, maxAllDay);
    const hiddenAllDay = todayAllDay.length - visAllDay.length;
    const maxVisibleTimed = Math.max(0, maxTotalToday - visAllDay.length);
    const { visible: visibleTimed, hiddenBefore, hiddenAfter } = selectVisibleTodayEvents(
      todayTimed,
      nowMs,
      maxVisibleTimed
    );

    let nextMarked = false;
    const allDayHtml = '';
    const visibleTodayAll = [...visAllDay, ...visibleTimed];

    const noteParts = [];
    if (hiddenAllDay > 0) noteParts.push(`+${hiddenAllDay} more all-day`);
    if (hiddenBefore > 0) noteParts.push(`${hiddenBefore} earlier finished`);
    if (hiddenAfter > 0) noteParts.push(`+${hiddenAfter} later today`);

    const calError = calData.status === 'error' || calData.status === 'partial';
    const todayEventsHtml = visibleTodayAll.length > 0
      ? `<div class="event-list">
          ${visibleTodayAll.map((ev) => {
            const isPast = !ev.allDay && ev.end.getTime() < nowMs;
            const isNow = !ev.allDay && ev.start.getTime() <= nowMs && ev.end.getTime() >= nowMs;
            let isNext = false;
            if (!ev.allDay && !isPast && !isNow && !nextMarked) {
              isNext = true;
              nextMarked = true;
            }
            const cls = isNow ? ' is-now' : isNext ? ' is-next' : isPast ? ' is-past' : '';
            const statusPill = isNow
              ? '<span class="pill-solid">NOW</span>'
              : isNext
                ? '<span class="pill-outline">NEXT</span>'
                : '';

            const timeBlock = ev.allDay
              ? `<span class="ev-start is-allday">ALL DAY</span>${ev.daySpan > 1 ? `<span class="ev-end">${ev.daySpan} days</span>` : ''}`
              : `<span class="ev-start">${escapeHtml(formatTime(ev.start, tz, tf, { compact: true }))}</span>
                 <span class="ev-end">${escapeHtml(formatTime(ev.end, tz, tf, { compact: true }))}</span>`;

            return `
              <div class="event-row${cls}">
                <div class="ev-time mono">
                  ${timeBlock}
                </div>
                <div class="ev-rail"><span class="ev-dot"></span></div>
                <div class="ev-body">
                  <div class="ev-top">
                    <span class="ev-title">${escapeHtml(ev.title)}</span>
                    ${statusPill}
                  </div>
                  <div class="ev-meta">
                    <span class="ev-cal-tag">${escapeHtml(ev.calendar)}</span>
                    ${ev.location ? `<span class="ev-loc">${escapeHtml(ev.location)}</span>` : ''}
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
        ${noteParts.length > 0 ? `<div class="more-note mono">${escapeHtml(noteParts.join(' · '))}</div>` : ''}`
      : `<div class="empty-card dither-soft">
          <div class="empty-title">${calError ? 'Calendar sync failed' : 'Nothing scheduled today'}</div>
          <div class="empty-sub">${calError ? escapeHtml(calData.warning || 'Check iCloud credentials in Settings') : `Press R to sync · ${upcomingByDay.size} upcoming day${upcomingByDay.size === 1 ? '' : 's'} queued`}</div>
        </div>`;

    const upGroups = [];
    const availUpPx = isPortrait ? 204 : 252;
    let usedUpPx = 0;
    for (const [dayKey, evs] of [...upcomingByDay.entries()].sort()) {
      const headerCost = 18;
      const rowCost = 24;
      const groupGap = upGroups.length > 0 ? (isPortrait ? 5 : 7) : 0;
      if (usedUpPx + groupGap + headerCost + rowCost > availUpPx) break;
      usedUpPx += groupGap + headerCost;
      const take = [];
      for (const ev of evs) {
        if (take.length >= 2) break;
        if (usedUpPx + rowCost > availUpPx) break;
        take.push(ev);
        usedUpPx += rowCost;
      }
      if (take.length === 0) break;
      upGroups.push(`
        <div class="up-day-group">
          <div class="up-day-label">${escapeHtml(formatShortDayHeader(dayKey, tomorrowKey))}</div>
          ${take.map((ev) => `
            <div class="up-item">
              <span class="up-time${ev.allDay ? ' is-allday' : ''}">${ev.allDay ? 'ALL DAY' : escapeHtml(formatTime(ev.start, tz, tf, { compact: true }))}</span>
              <span class="up-title">${escapeHtml(ev.title)}</span>
            </div>
          `).join('')}
        </div>
      `);
    }

    const totalToday = todayAllDay.length + todayTimed.length;
    const badgeText = calData.isDemo
      ? 'DEMO'
      : calError
        ? 'ERROR'
        : calData.status === 'cached'
          ? 'CACHED'
          : '';

    const todayBlock = `
      <div class="today-header">
        <div>
          <div class="today-weekday">${escapeHtml(weekdayName)}</div>
          <div class="today-date">${lp.d} ${escapeHtml(monthLong)}</div>
        </div>
        <span class="pill-solid">${totalToday} EVENT${totalToday === 1 ? '' : 'S'} TODAY</span>
      </div>
      ${allDayHtml}
      ${todayEventsHtml}
    `;

    const upcomingBlock = `
      <div class="upcoming-box">
        <div class="upcoming-header">
          <span class="section-label">Coming Up</span>
          <span class="section-label">${Number(cfg.calendar.daysAhead || 10)}D</span>
        </div>
        ${upGroups.length > 0 ? upGroups.join('') : '<div class="empty-sub">No upcoming events</div>'}
      </div>
    `;

    const bodyHtml = isPortrait
      ? `
        <div class="cal-port">
          <section class="cal-main cal-port-top">
            ${todayBlock}
          </section>
          <section class="cal-port-bottom">
            ${renderMiniMonth(lp.y, lp.mo, lp.d, eventDaySet)}
            ${upcomingBlock}
          </section>
        </div>
      `
      : `
        <div class="cal-layout">
          <section class="cal-main">
            ${todayBlock}
          </section>
          <aside class="cal-side">
            ${renderMiniMonth(lp.y, lp.mo, lp.d, eventDaySet)}
            ${upcomingBlock}
          </aside>
        </div>
      `;

    return renderEinkShell({
      title: 'iCloud Calendar',
      subtitle: calData.calendars.slice(0, 3).join(' · '),
      icon: 'calendar',
      bodyHtml,
      extraCss: CALENDAR_CSS,
      width,
      height,
      screenIndex,
      totalScreens,
      updatedLabel: `Sync ${formatTime(now, tz, tf, { compact: true })}`,
      battery,
      charging,
      badgeText,
    });
  },
};
