/**
 * E-ink Local Weather screen.
 *   - Portrait  (600x800): Wall-poster layout — Large Hero card -> 4-column metric bar ->
 *                          18-hour temperature + rain SVG chart -> 5-day horizontal forecast rows with range bars.
 *   - Landscape (800x600): Hero + 2x2 metric grid -> 18-hour chart -> 5-day vertical cards.
 */
import { getWeatherData } from '../lib/weather.js';
import { weatherIconSvg } from '../lib/weather-icons.js';
import { escapeHtml, formatTime, renderEinkShell } from '../ui/eink-theme.js';

function renderHourlyChartSvg(hourly, W = 740, H = 136) {
  if (!hourly || hourly.length < 2) return '';

  const padL = 24;
  const padR = 24;
  const padT = 26;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const temps = hourly.map((h) => h.temp);
  const minT = Math.min(...temps);
  const maxT = Math.max(...temps);
  const span = Math.max(4, maxT - minT);
  const yMin = minT - 1;
  const yMax = minT + span + 1;

  const xAt = (i) => padL + (i / (hourly.length - 1)) * plotW;
  const yAt = (t) => padT + plotH - ((t - yMin) / (yMax - yMin)) * plotH;

  const barW = Math.max(9, Math.floor(plotW / hourly.length) - 7);
  const rainBars = hourly.map((h, i) => {
    if (!h.precipProb || h.precipProb < 10) return '';
    const bh = Math.max(4, Math.round((h.precipProb / 100) * (plotH * 0.62)));
    const x = xAt(i) - barW / 2;
    const y = padT + plotH - bh;
    return `
      <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW}" height="${bh}" rx="2" fill="url(#rainHatch)" stroke="#222222" stroke-width="1.2"/>
      ${h.precipProb >= 25 && i % 2 === 0 ? `<text x="${xAt(i).toFixed(1)}" y="${(y - 3).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#000000" font-family="JetBrains Mono, monospace">${h.precipProb}%</text>` : ''}
    `;
  }).join('');

  const pts = hourly.map((h, i) => [xAt(i), yAt(h.temp)]);
  let pathD = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const cpx = (prev[0] + curr[0]) / 2;
    pathD += ` C ${cpx.toFixed(1)} ${prev[1].toFixed(1)}, ${cpx.toFixed(1)} ${curr[1].toFixed(1)}, ${curr[0].toFixed(1)} ${curr[1].toFixed(1)}`;
  }

  const lastIdx = hourly.length - 1;
  const markers = [];
  for (let i = 0; i < hourly.length; i++) {
    const isStep = i % 3 === 0;
    const isLastSpaced = i === lastIdx && lastIdx % 3 >= 2;
    if (isStep || isLastSpaced) {
      const [x, y] = pts[i];
      markers.push(`
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.8" fill="#FFFFFF" stroke="#000000" stroke-width="3"/>
        <text x="${x.toFixed(1)}" y="${(y - 10.5).toFixed(1)}" text-anchor="middle" font-size="13.5" font-weight="900" fill="#000000" font-family="Inter, sans-serif">${hourly[i].temp}°</text>
        <text x="${x.toFixed(1)}" y="${H - 5}" text-anchor="middle" font-size="12" font-weight="900" fill="#000000" font-family="JetBrains Mono, monospace">${escapeHtml(hourly[i].shortLabel)}</text>
      `);
    }
  }

  return `
    <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <pattern id="rainHatch" width="4" height="4" patternUnits="userSpaceOnUse">
          <rect width="4" height="4" fill="#EFEFEF"/>
          <circle cx="1.5" cy="1.5" r="0.8" fill="#555555"/>
        </pattern>
      </defs>
      <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="#E0E0E0" stroke-width="1" stroke-dasharray="3 4"/>
      <line x1="${padL}" y1="${padT + plotH / 2}" x2="${W - padR}" y2="${padT + plotH / 2}" stroke="#E0E0E0" stroke-width="1" stroke-dasharray="3 4"/>
      <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="#000000" stroke-width="2"/>
      ${rainBars}
      <path d="${pathD}" fill="none" stroke="#000000" stroke-width="3.6" stroke-linecap="round"/>
      ${markers.join('')}
    </svg>
  `;
}

const WEATHER_CSS = `
  /* Shared */
  .wx-layout {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    height: 100%;
    gap: 12px;
  }
  .wx-hero {
    display: flex;
    align-items: center;
    gap: 16px;
    border: 2.6px solid #000000;
    border-radius: 10px;
    padding: 14px 18px;
  }
  .wx-hero-icon { flex-shrink: 0; }
  .wx-hero-main {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .wx-temp-row {
    display: flex;
    align-items: baseline;
    gap: 6px;
  }
  .wx-temp {
    font-size: 66px;
    font-weight: 900;
    letter-spacing: -0.04em;
    line-height: 0.95;
  }
  .wx-unit {
    font-size: 26px;
    font-weight: 900;
    color: #000000;
  }
  .wx-cond {
    font-size: 20px;
    font-weight: 900;
    margin-top: 6px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .wx-sub {
    font-size: 14px;
    font-weight: 800;
    color: #111111;
    margin-top: 3px;
  }
  .metric-tile {
    border: 2.2px solid #000000;
    border-radius: 8px;
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .metric-val {
    font-size: 22px;
    font-weight: 900;
    letter-spacing: -0.02em;
    line-height: 1.1;
  }
  .metric-sub {
    font-size: 13px;
    font-weight: 800;
    color: #111111;
  }
  .wx-chart-card {
    border: 2.2px solid #000000;
    border-radius: 10px;
    padding: 10px 8px 6px 8px;
  }
  .wx-chart-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 10px 4px 10px;
  }
  .wx-legend {
    display: flex;
    align-items: center;
    gap: 12px;
    font-family: "JetBrains Mono", monospace;
    font-size: 11.5px;
    font-weight: 800;
    color: #000000;
  }
  .day-rain {
    font-family: "JetBrains Mono", monospace;
    font-size: 12px;
    font-weight: 900;
    padding: 1.5px 6px;
    border: 1.8px solid #000000;
    border-radius: 4px;
  }
  .range-track {
    width: 100%;
    height: 8px;
    border-radius: 4px;
    background: #D4D4D4;
    position: relative;
    overflow: hidden;
  }
  .range-fill {
    position: absolute;
    top: 0;
    bottom: 0;
    background: #000000;
    border-radius: 3px;
  }

  /* Landscape (800x600) */
  .wx-top {
    display: grid;
    grid-template-columns: 1.15fr 1fr;
    gap: 18px;
    align-items: stretch;
  }
  .wx-metrics {
    display: grid;
    grid-template-columns: 1fr 1fr;
    grid-template-rows: 1fr 1fr;
    gap: 10px;
  }
  .wx-days {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    border: 2.5px solid #000000;
    border-radius: 10px;
    overflow: hidden;
    height: 132px;
  }
  .wx-day {
    padding: 10px;
    border-right: 1.6px solid #888888;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
  }
  .wx-day:last-child { border-right: none; }
  .wx-day.is-today { background: #F4F4F4; }
  .day-head {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .day-name { font-size: 15px; font-weight: 900; }
  .day-temps {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .day-hl {
    display: flex;
    justify-content: space-between;
    font-size: 14.5px;
    font-weight: 900;
  }
  .day-lo { color: #222222; }

  /* Portrait (600x800 Wall Poster Layout) */
  .wx-port {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    height: 100%;
    gap: 11px;
  }
  .wx-chart-card svg,
  .wx-p-day-row svg {
    display: block;
  }
  .wx-p-hero {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    border: 3px solid #000000;
    border-radius: 12px;
    padding: 14px 20px;
  }
  .wx-p-hero-left {
    display: flex;
    align-items: center;
    gap: 16px;
    min-width: 0;
  }
  .wx-p-temp {
    font-size: 76px;
    font-weight: 900;
    letter-spacing: -0.04em;
    line-height: 0.9;
  }
  .wx-p-cond {
    font-size: 23px;
    font-weight: 900;
    margin-top: 5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .wx-p-sub {
    font-size: 15px;
    font-weight: 800;
    color: #000000;
    margin-top: 2px;
  }
  .wx-p-metrics {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 9px;
  }
  .wx-p-metrics .metric-tile {
    padding: 8px 10px;
    min-height: 78px;
  }
  .wx-p-metrics .metric-val {
    font-size: 22px;
  }
  .wx-p-metrics .metric-sub {
    font-size: 13.5px;
    font-weight: 800;
    color: #111111;
  }
  .wx-p-days {
    border: 2.6px solid #000000;
    border-radius: 12px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .wx-p-day-row {
    display: grid;
    grid-template-columns: 62px 32px 1fr 52px 44px 72px 46px;
    align-items: center;
    gap: 6px;
    padding: 8.5px 13px;
    border-bottom: 1.5px solid #888888;
    font-size: 16.5px;
  }
  .wx-p-loc-pill {
    max-width: 155px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    display: inline-block;
  }
  .wx-p-day-row:last-child { border-bottom: none; }
  .wx-p-day-row.is-today { background: #F0F0F0; }
  .wx-p-day-name { font-weight: 900; }
  .wx-p-day-cond {
    font-size: 15.5px;
    font-weight: 800;
    color: #000000;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .wx-offline {
    flex: 1;
    border: 2px dashed #000000;
    border-radius: 12px;
    padding: 28px 24px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 10px;
  }
  .wx-offline-temp {
    font-size: 64px;
    font-weight: 900;
    letter-spacing: -0.04em;
    line-height: 1;
  }
  .wx-offline-title {
    font-size: 20px;
    font-weight: 800;
  }
  .wx-offline-sub {
    font-size: 13.5px;
    font-weight: 600;
    color: #444444;
    max-width: 420px;
    line-height: 1.4;
  }
`;

export default {
  id: 'weather',
  name: 'Local Weather',
  icon: 'weather',
  hotkey: 'W',

  async render({ cfg, now, screenIndex, totalScreens, battery, charging, force }) {
    const tz = cfg.display.timezone;
    const tf = cfg.display.timeFormat;
    const isPortrait = cfg.display.orientation === 'portrait' || cfg.display.height > cfg.display.width;
    const width = isPortrait ? 600 : 800;
    const height = isPortrait ? 800 : 600;

    const wx = await getWeatherData(cfg, { force });
    const c = wx.current;

    const badgeText = wx.isDemo
      ? 'DEMO'
      : wx.status === 'error'
        ? 'ERROR'
        : wx.status === 'cached'
          ? 'CACHED'
          : '';

    let bodyHtml;

    if (wx.unavailable || !c) {
      bodyHtml = `
        <div class="${isPortrait ? 'wx-port' : 'wx-layout'}">
          <section class="wx-offline dither-soft">
            <span class="pill-solid">${escapeHtml(wx.locationName)}</span>
            <div class="wx-offline-temp mono">--${escapeHtml(wx.tempUnit || '°C')}</div>
            <div class="wx-offline-title">Weather Unavailable</div>
            <div class="wx-offline-sub">${escapeHtml(wx.warning || 'Could not reach Open-Meteo. Check NAS internet connection and press R to retry.')}</div>
          </section>
        </div>
      `;
    } else {
      const dailyList = (wx.daily || []).slice(0, 5);
      const allLows = dailyList.length > 0 ? dailyList.map((d) => d.low) : [c.low];
      const allHighs = dailyList.length > 0 ? dailyList.map((d) => d.high) : [c.high];
      const weekMin = Math.min(...allLows);
      const weekMax = Math.max(...allHighs);
      const weekSpan = Math.max(1, weekMax - weekMin);

      if (isPortrait) {
      const dayRows = dailyList.map((d, i) => {
        const rawLeft = Math.round(((d.low - weekMin) / weekSpan) * 100);
        const widthPct = Math.max(16, Math.round(((d.high - d.low) / weekSpan) * 100));
        const leftPct = Math.max(0, Math.min(100 - widthPct, rawLeft));
        return `
          <div class="wx-p-day-row${i === 0 ? ' is-today' : ''}">
            <span class="wx-p-day-name">${escapeHtml(d.dayName)}</span>
            <span>${weatherIconSvg(d.icon, 28)}</span>
            <span class="wx-p-day-cond">${escapeHtml(d.label)}</span>
            <span style="text-align:center;">${d.precipProb >= 15 ? `<span class="day-rain">${d.precipProb}%</span>` : ''}</span>
            <span class="mono" style="text-align:right;font-weight:800;color:#222222;">${d.low}°</span>
            <div class="range-track"><div class="range-fill" style="left:${leftPct}%;width:${widthPct}%;"></div></div>
            <span class="mono" style="font-weight:900;">${d.high}°</span>
          </div>
        `;
      }).join('');

      bodyHtml = `
        <div class="wx-port">
          <section class="wx-p-hero">
            <div class="wx-p-hero-left">
              <div class="wx-hero-icon">${weatherIconSvg(c.icon, 86)}</div>
              <div style="min-width:0;">
                <div class="wx-temp-row">
                  <span class="wx-p-temp">${c.temp}°</span>
                  <span class="wx-unit">${escapeHtml(wx.tempUnit.replace('°', ''))}</span>
                </div>
                <div class="wx-p-cond">${escapeHtml(c.label)}</div>
                <div class="wx-p-sub">Feels ${c.feelsLike}° · High ${c.high}° · Low ${c.low}°</div>
              </div>
            </div>
            <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;flex-shrink:0;">
              <span class="pill-solid wx-p-loc-pill">${escapeHtml(wx.locationName)}</span>
              <span class="mono" style="font-size:13.5px;font-weight:900;color:#000000;">Rain ${c.precipProb}%</span>
            </div>
          </section>

          <section class="wx-p-metrics">
            <div class="metric-tile">
              <span class="section-label">Wind</span>
              <div>
                <div class="metric-val">${c.windSpeed} <span style="font-size:11.5px;">${escapeHtml(wx.speedUnit)}</span></div>
                <div class="metric-sub">${escapeHtml(c.windDir)}</div>
              </div>
            </div>
            <div class="metric-tile">
              <span class="section-label">Humidity</span>
              <div>
                <div class="metric-val">${c.humidity}%</div>
                <div class="metric-sub">Rain ${c.precipProb}%</div>
              </div>
            </div>
            <div class="metric-tile">
              <span class="section-label">UV Index</span>
              <div>
                <div class="metric-val">${c.uvIndex}</div>
                <div class="metric-sub">${c.uvIndex >= 6 ? 'High' : c.uvIndex >= 3 ? 'Moderate' : 'Low'}</div>
              </div>
            </div>
            <div class="metric-tile">
              <span class="section-label">Daylight</span>
              <div>
                <div class="metric-val mono" style="font-size:16px;">↑ ${escapeHtml(c.sunrise)}</div>
                <div class="metric-sub mono">↓ ${escapeHtml(c.sunset)}</div>
              </div>
            </div>
          </section>

          <section class="wx-chart-card">
            <div class="wx-chart-head">
              <span class="section-label">Next 18 Hours</span>
              <div class="wx-legend">
                <span>━ TEMP (${escapeHtml(wx.tempUnit)})</span>
                <span>▒ RAIN %</span>
              </div>
            </div>
            ${renderHourlyChartSvg(wx.hourly, 540, 138)}
          </section>

          <section class="wx-p-days">
            ${dayRows}
          </section>
        </div>
      `;
    } else {
      const daysHtml = dailyList.map((d, i) => {
        const rawLeft = Math.round(((d.low - weekMin) / weekSpan) * 100);
        const widthPct = Math.max(16, Math.round(((d.high - d.low) / weekSpan) * 100));
        const leftPct = Math.max(0, Math.min(100 - widthPct, rawLeft));
        return `
          <div class="wx-day${i === 0 ? ' is-today' : ''}">
            <div class="day-head">
              <span class="day-name">${escapeHtml(d.dayName)}</span>
              ${d.precipProb >= 15 ? `<span class="day-rain">${d.precipProb}%</span>` : ''}
            </div>
            <div>${weatherIconSvg(d.icon, 42)}</div>
            <div class="day-temps">
              <div class="day-hl mono">
                <span class="day-lo">${d.low}°</span>
                <span>${d.high}°</span>
              </div>
              <div class="range-track">
                <div class="range-fill" style="left:${leftPct}%;width:${widthPct}%;"></div>
              </div>
            </div>
          </div>
        `;
      }).join('');

      bodyHtml = `
        <div class="wx-layout">
          <section class="wx-top">
            <div class="wx-hero">
              <div class="wx-hero-icon">${weatherIconSvg(c.icon, 86)}</div>
              <div class="wx-hero-main">
                <div class="wx-temp-row">
                  <span class="wx-temp">${c.temp}°</span>
                  <span class="wx-unit">${escapeHtml(wx.tempUnit.replace('°', ''))}</span>
                </div>
                <div class="wx-cond">${escapeHtml(c.label)}</div>
                <div class="wx-sub">Feels ${c.feelsLike}° · High ${c.high}° · Low ${c.low}°</div>
              </div>
            </div>
            <div class="wx-metrics">
              <div class="metric-tile">
                <span class="section-label">Wind</span>
                <div>
                  <div class="metric-val">${c.windSpeed} <span style="font-size:13px;font-weight:700;">${escapeHtml(wx.speedUnit)}</span></div>
                  <div class="metric-sub">Direction ${escapeHtml(c.windDir)}</div>
                </div>
              </div>
              <div class="metric-tile">
                <span class="section-label">Humidity</span>
                <div>
                  <div class="metric-val">${c.humidity}%</div>
                  <div class="metric-sub">Rain risk ${c.precipProb}%</div>
                </div>
              </div>
              <div class="metric-tile">
                <span class="section-label">UV Index</span>
                <div>
                  <div class="metric-val">${c.uvIndex}</div>
                  <div class="metric-sub">${c.uvIndex >= 6 ? 'High' : c.uvIndex >= 3 ? 'Moderate' : 'Low'} today</div>
                </div>
              </div>
              <div class="metric-tile">
                <span class="section-label">Sun</span>
                <div>
                  <div class="metric-val mono" style="font-size:16.5px;">↑ ${escapeHtml(c.sunrise)}</div>
                  <div class="metric-sub mono">↓ ${escapeHtml(c.sunset)}</div>
                </div>
              </div>
            </div>
          </section>

          <section class="wx-chart-card">
            <div class="wx-chart-head">
              <span class="section-label">Next 18 Hours</span>
              <div class="wx-legend">
                <span>━ TEMP (${escapeHtml(wx.tempUnit)})</span>
                <span>▒ RAIN %</span>
              </div>
            </div>
            ${renderHourlyChartSvg(wx.hourly, 740, 136)}
          </section>

          <section class="wx-days">
            ${daysHtml}
          </section>
        </div>
      `;
      }
    }

    return renderEinkShell({
      title: 'Local Weather',
      subtitle: wx.locationName,
      icon: 'weather',
      bodyHtml,
      extraCss: WEATHER_CSS,
      width,
      height,
      screenIndex,
      totalScreens,
      updatedLabel: `Updated ${formatTime(now, tz, tf, { compact: true })}`,
      battery,
      charging,
      badgeText,
    });
  },
};
