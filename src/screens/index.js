/**
 * Screen plugin registry.
 * Add future screens here and enable them in config.json -> "screens": [...]
 */
import overview from './overview.js';
import calendar from './calendar.js';
import weather from './weather.js';

export const SCREEN_REGISTRY = new Map([
  [overview.id, overview],
  [calendar.id, calendar],
  [weather.id, weather],
]);

export function getEnabledScreens(cfg) {
  const configured = Array.isArray(cfg.screens) && cfg.screens.length > 0
    ? cfg.screens
    : ['overview', 'calendar', 'weather'];

  const list = [];
  for (const id of configured) {
    const plugin = SCREEN_REGISTRY.get(id);
    if (plugin) list.push(plugin);
  }
  return list.length > 0 ? list : [overview, calendar, weather];
}
