/**
 * Starter plugin template — copy this file to add a new screen in 5 minutes!
 *
 * Examples you can build with this pattern:
 *   - Home Assistant / smart home sensors
 *   - Live bus / train departures
 *   - NAS disk & Docker health
 *   - Stock / crypto watchlist
 *   - Daily quote / word of the day / RSS headlines
 *
 * To activate:
 *   1. Copy this file to e.g. `src/screens/my-widget.js`
 *   2. Register it in `src/screens/index.js`
 *   3. Add its `id` to `"screens": [...]` in `config.json`
 *   The Kindle 3 automatically picks up new screens on its next sync — no Kindle edits needed!
 */
import { escapeHtml, formatTime, renderEinkShell } from '../ui/eink-theme.js';

export default {
  id: 'custom-example',
  name: 'Custom Widget',
  icon: 'overview',
  hotkey: 'X',

  async render({ cfg, now, screenIndex, totalScreens, battery, charging }) {
    const tz = cfg.display.timezone;
    const tf = cfg.display.timeFormat;

    // Fetch your API here with built-in fetch():
    // const res = await fetch('http://...');
    // const data = await res.json();

    const bodyHtml = `
      <div style="display:flex;flex-direction:column;justify-content:center;align-items:center;height:100%;gap:10px;border:2px solid #000;border-radius:10px;">
        <span class="pill-solid">PLUGIN TEMPLATE</span>
        <h1 style="font-size:34px;font-weight:900;">Your New Dashboard Screen</h1>
        <p style="font-size:16px;color:#444;">Edit <code>src/screens/_template.example.js</code> to build any widget you like.</p>
      </div>
    `;

    return renderEinkShell({
      title: 'Custom Widget',
      subtitle: 'Template',
      icon: 'overview',
      bodyHtml,
      width: cfg.display.width,
      height: cfg.display.height,
      screenIndex,
      totalScreens,
      updatedLabel: formatTime(now, tz, tf),
      battery,
      charging,
    });
  },
};
