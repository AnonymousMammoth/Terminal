/**
 * Authentic TRMNL-inspired e-ink CSS design system & page shell.
 * Supports both Portrait (600x800, upright wall mount) and Landscape (800x600) natively,
 * engineered for crisp 16-level grayscale Kindle 3 Pearl e-ink displays.
 */

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function badgeIconSvg(type) {
  const attrs = 'width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"';
  switch (type) {
    case 'home':
      return `<svg ${attrs}><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/><path d="M9.5 21v-6h5v6"/></svg>`;
    case 'glance':
      return `<svg ${attrs}><rect x="3" y="3" width="18" height="6" rx="1.5"/><rect x="3" y="13" width="18" height="8" rx="1.5"/><line x1="8" y1="17" x2="16" y2="17"/></svg>`;
    case 'calendar':
      return `<svg ${attrs}><rect x="3" y="4" width="18" height="17" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`;
    case 'weather':
      return `<svg ${attrs}><circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="4.9" y1="4.9" x2="7.1" y2="7.1"/><line x1="16.9" y1="16.9" x2="19.1" y2="19.1"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/></svg>`;
    case 'overview':
    default:
      return `<svg ${attrs}><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/></svg>`;
  }
}

function batterySvg(level, charging) {
  if (level === null || level === undefined || Number.isNaN(Number(level))) {
    if (charging) {
      return `<span class="bar-chip">USB</span>`;
    }
    return '';
  }
  const pct = Math.max(0, Math.min(100, Math.round(Number(level))));
  const fillW = Math.round((pct / 100) * 16);
  const bolt = charging
    ? `<path d="M12 1.5L7.8 8h3.3L10.2 13.5 14.8 7h-3.3L12 1.5z" fill="#000000" stroke="#FFFFFF" stroke-width="1"/>`
    : '';
  return `<span class="bar-battery" title="Battery ${pct}%${charging ? ' (charging)' : ''}">
    <svg width="26" height="14" viewBox="0 0 26 14" fill="none">
      <rect x="1" y="2" width="20" height="10" rx="1.5" stroke="#000" stroke-width="1.6" fill="#FFF"/>
      <rect x="3" y="4" width="${fillW}" height="6" fill="#000"/>
      <rect x="22" y="4.8" width="2.4" height="4.4" rx="0.8" fill="#000"/>
      ${bolt}
    </svg>
    <span>${pct}%</span>
  </span>`;
}

export function formatTime(date, timezone, timeFormat = '24h', { compact = false } = {}) {
  if (timeFormat === '12h') {
    const parts = {};
    for (const p of new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).formatToParts(date)) {
      parts[p.type] = p.value;
    }
    const period = (parts.dayPeriod || '').toLowerCase().startsWith('p') ? 'p' : 'a';
    return compact
      ? `${parts.hour}:${parts.minute}${period}`
      : `${parts.hour}:${parts.minute} ${period}m`;
  }
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function buildBaseCss(width, height, isPortrait) {
  const barH = 46;
  const contentH = height - barH;
  const padX = isPortrait ? 20 : 22;
  const padTop = isPortrait ? 20 : 18;

  return `
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    html, body {
      width: ${width}px;
      height: ${height}px;
      overflow: hidden;
      background: #FFFFFF;
      color: #000000;
      font-family: "Inter", -apple-system, BlinkMacSystemFont, "Liberation Sans", "DejaVu Sans", sans-serif;
      -webkit-font-smoothing: antialiased;
      text-rendering: geometricPrecision;
      font-variant-numeric: tabular-nums;
    }

    .trmnl-screen {
      width: ${width}px;
      height: ${height}px;
      display: flex;
      flex-direction: column;
      background: #FFFFFF;
      overflow: hidden;
    }

    .trmnl-content {
      flex: 0 0 ${contentH}px;
      height: ${contentH}px;
      padding: ${padTop}px ${padX}px 14px ${padX}px;
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }

    /* Signature TRMNL bottom status bar */
    .trmnl-bar {
      flex: 0 0 ${barH}px;
      height: ${barH}px;
      border-top: 2px solid #000000;
      padding: 0 ${padX}px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      background: #FFFFFF;
    }

    .bar-left {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      flex: 1 1 0;
      overflow: hidden;
    }

    .bar-badge {
      width: 26px;
      height: 26px;
      border-radius: 6px;
      background: #000000;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .bar-title {
      font-size: ${isPortrait ? '16.5px' : '16.5px'};
      font-weight: 800;
      letter-spacing: -0.02em;
      color: #000000;
      white-space: nowrap;
      flex-shrink: 0;
    }

    .bar-subtitle {
      font-size: 13px;
      font-weight: 700;
      color: #222222;
      padding-left: 8px;
      border-left: 1.5px solid #999999;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
    }

    .bar-center {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-shrink: 0;
    }

    .page-dots {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .page-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      border: 1.8px solid #000000;
      background: #FFFFFF;
    }

    .page-dot.active {
      background: #000000;
      width: 20px;
      border-radius: 4px;
    }

    .bar-hint {
      font-family: "JetBrains Mono", "Liberation Mono", "DejaVu Sans Mono", monospace;
      font-size: 10.5px;
      font-weight: 600;
      color: #444444;
      letter-spacing: 0.03em;
      white-space: nowrap;
    }

    .bar-right {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 10px;
      font-size: 13.5px;
      font-weight: 700;
      color: #000000;
      flex-shrink: 0;
      white-space: nowrap;
    }

    .bar-battery {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-family: "JetBrains Mono", "Liberation Mono", monospace;
      font-size: 13px;
      font-weight: 800;
    }

    .bar-chip {
      font-family: "JetBrains Mono", "Liberation Mono", monospace;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      padding: 2px 6px;
      border-radius: 4px;
      border: 1.5px solid #000000;
      color: #000000;
      flex-shrink: 0;
    }

    .bar-chip.chip-error {
      background: #000000;
      color: #FFFFFF;
    }

    .pill-solid {
      display: inline-flex;
      align-items: center;
      padding: 2.5px 8px;
      border-radius: 4px;
      background: #000000;
      color: #FFFFFF;
      font-size: 11.5px;
      font-weight: 800;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      line-height: 1.3;
      flex-shrink: 0;
    }

    .pill-outline {
      display: inline-flex;
      align-items: center;
      padding: 2px 7px;
      border-radius: 4px;
      border: 1.6px solid #000000;
      background: #FFFFFF;
      color: #000000;
      font-size: 11.5px;
      font-weight: 800;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      line-height: 1.3;
      flex-shrink: 0;
    }

    .dither-soft {
      background-image: radial-gradient(#666666 0.7px, transparent 0.7px);
      background-size: 4px 4px;
      background-color: #F7F7F7;
    }

    .section-label {
      font-family: "JetBrains Mono", "Liberation Mono", monospace;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.07em;
      text-transform: uppercase;
      color: #111111;
    }

    .mono {
      font-family: "JetBrains Mono", "Liberation Mono", "DejaVu Sans Mono", monospace;
    }
  `;
}

export function renderTrmnlShell({
  title,
  subtitle = '',
  icon = 'overview',
  bodyHtml,
  extraCss = '',
  width = 800,
  height = 600,
  screenIndex = 0,
  totalScreens = 1,
  updatedLabel = '',
  battery = null,
  charging = false,
  badgeText = '',
}) {
  const isPortrait = height > width;
  const dots = Array.from({ length: Math.max(1, totalScreens) }, (_, i) =>
    `<span class="page-dot${i === screenIndex ? ' active' : ''}"></span>`
  ).join('');

  const chipClass = badgeText === 'ERROR' ? 'bar-chip chip-error' : 'bar-chip';
  const showSubtitle = subtitle && (!isPortrait || !badgeText);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=${width}, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    ${buildBaseCss(width, height, isPortrait)}
    ${extraCss}
  </style>
</head>
<body>
  <div class="trmnl-screen ${isPortrait ? 'is-portrait' : 'is-landscape'}">
    <main class="trmnl-content">
      ${bodyHtml}
    </main>
    <footer class="trmnl-bar">
      <div class="bar-left">
        <div class="bar-badge">${badgeIconSvg(icon)}</div>
        <span class="bar-title">${escapeHtml(title)}</span>
        ${showSubtitle ? `<span class="bar-subtitle">${escapeHtml(subtitle)}</span>` : ''}
        ${badgeText ? `<span class="${chipClass}">${escapeHtml(badgeText)}</span>` : ''}
      </div>
      ${(totalScreens > 1 || !isPortrait) ? `
      <div class="bar-center">
        ${totalScreens > 1 ? `<div class="page-dots">${dots}</div>` : ''}
        ${isPortrait ? '' : `<span class="bar-hint">${totalScreens > 1 ? '◀ ▶ PAGE · ' : ''}R SYNC</span>`}
      </div>` : ''}
      <div class="bar-right">
        <span class="mono">${escapeHtml(updatedLabel)}</span>
        ${batterySvg(battery, charging)}
      </div>
    </footer>
  </div>
</body>
</html>`;
}
