/**
 * Crisp monochrome SVG weather icons engineered specifically for 16-level e-ink screens.
 * Uses bold strokes (#000) and clean grayscale fills (#e6e6e6 / #fff) so icons never look muddy.
 */

export function weatherIconSvg(name, size = 64) {
  const s = `width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg"`;

  switch (name) {
    case 'sun':
      return `<svg ${s}>
        <circle cx="32" cy="32" r="12" fill="#FFFFFF" stroke="#000000" stroke-width="3.2"/>
        <g stroke="#000000" stroke-width="3.2" stroke-linecap="round">
          <line x1="32" y1="7" x2="32" y2="14"/>
          <line x1="32" y1="50" x2="32" y2="57"/>
          <line x1="7" y1="32" x2="14" y2="32"/>
          <line x1="50" y1="32" x2="57" y2="32"/>
          <line x1="14.3" y1="14.3" x2="19.3" y2="19.3"/>
          <line x1="44.7" y1="44.7" x2="49.7" y2="49.7"/>
          <line x1="49.7" y1="14.3" x2="44.7" y2="19.3"/>
          <line x1="19.3" y1="44.7" x2="14.3" y2="49.7"/>
        </g>
      </svg>`;

    case 'moon':
      return `<svg ${s}>
        <path d="M43 38.5A17 17 0 0 1 25.5 21a17 17 0 0 1 2.2-8.4A18 18 0 1 0 51.4 36.3 17 17 0 0 1 43 38.5Z"
              fill="#EFEFEF" stroke="#000000" stroke-width="3.2" stroke-linejoin="round"/>
        <circle cx="46" cy="16" r="2" fill="#000000"/>
        <circle cx="52" cy="24" r="1.5" fill="#000000"/>
      </svg>`;

    case 'partly-cloudy':
      return `<svg ${s}>
        <circle cx="24" cy="23" r="9" fill="#FFFFFF" stroke="#000000" stroke-width="2.8"/>
        <g stroke="#000000" stroke-width="2.6" stroke-linecap="round">
          <line x1="24" y1="7" x2="24" y2="11"/>
          <line x1="8" y1="23" x2="12" y2="23"/>
          <line x1="12.7" y1="11.7" x2="15.6" y2="14.6"/>
          <line x1="35.3" y1="11.7" x2="32.4" y2="14.6"/>
        </g>
        <path d="M22 48h26a10 10 0 0 0 1.4-19.9A13 13 0 0 0 24.4 25a11 11 0 0 0-2.4 23Z"
              fill="#FFFFFF" stroke="#000000" stroke-width="3.2" stroke-linejoin="round"/>
      </svg>`;

    case 'partly-cloudy-night':
      return `<svg ${s}>
        <path d="M31 24a11 11 0 0 1-10.5-14A11.5 11.5 0 1 0 34 23.6a11 11 0 0 1-3 .4Z"
              fill="#E6E6E6" stroke="#000000" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M22 49h26a10 10 0 0 0 1.4-19.9A13 13 0 0 0 24.4 26a11 11 0 0 0-2.4 23Z"
              fill="#FFFFFF" stroke="#000000" stroke-width="3.2" stroke-linejoin="round"/>
      </svg>`;

    case 'cloudy':
      return `<svg ${s}>
        <path d="M18 45h29a11 11 0 0 0 1.6-21.9A14.5 14.5 0 0 0 21 20a12.5 12.5 0 0 0-3 25Z"
              fill="#EAEAEA" stroke="#000000" stroke-width="3.2" stroke-linejoin="round"/>
      </svg>`;

    case 'fog':
      return `<svg ${s}>
        <path d="M16 34h31a9.5 9.5 0 0 0 1.3-18.9A13 13 0 0 0 23.5 13a10.5 10.5 0 0 0-7.5 21Z"
              fill="#EFEFEF" stroke="#000000" stroke-width="3" stroke-linejoin="round"/>
        <g stroke="#000000" stroke-width="3" stroke-linecap="round">
          <line x1="12" y1="42" x2="52" y2="42"/>
          <line x1="16" y1="49" x2="48" y2="49"/>
          <line x1="22" y1="56" x2="42" y2="56"/>
        </g>
      </svg>`;

    case 'drizzle':
      return `<svg ${s}>
        <path d="M17 37h29a9.5 9.5 0 0 0 1.4-18.9A13 13 0 0 0 22.8 15a11 11 0 0 0-5.8 22Z"
              fill="#F2F2F2" stroke="#000000" stroke-width="3.1" stroke-linejoin="round"/>
        <g stroke="#000000" stroke-width="2.8" stroke-linecap="round" stroke-dasharray="1 5">
          <line x1="23" y1="44" x2="21" y2="54"/>
          <line x1="33" y1="44" x2="31" y2="54"/>
          <line x1="43" y1="44" x2="41" y2="54"/>
        </g>
      </svg>`;

    case 'rain':
      return `<svg ${s}>
        <path d="M17 36h29a9.5 9.5 0 0 0 1.4-18.9A13 13 0 0 0 22.8 14a11 11 0 0 0-5.8 22Z"
              fill="#E4E4E4" stroke="#000000" stroke-width="3.1" stroke-linejoin="round"/>
        <g stroke="#000000" stroke-width="3" stroke-linecap="round">
          <line x1="23" y1="43" x2="19" y2="53"/>
          <line x1="33" y1="43" x2="29" y2="55"/>
          <line x1="43" y1="43" x2="39" y2="53"/>
        </g>
      </svg>`;

    case 'heavy-rain':
      return `<svg ${s}>
        <path d="M17 35h29a9.5 9.5 0 0 0 1.4-18.9A13 13 0 0 0 22.8 13a11 11 0 0 0-5.8 22Z"
              fill="#D4D4D4" stroke="#000000" stroke-width="3.2" stroke-linejoin="round"/>
        <g stroke="#000000" stroke-width="3.2" stroke-linecap="round">
          <line x1="20" y1="42" x2="15" y2="55"/>
          <line x1="29" y1="42" x2="24" y2="55"/>
          <line x1="38" y1="42" x2="33" y2="55"/>
          <line x1="47" y1="42" x2="42" y2="55"/>
        </g>
      </svg>`;

    case 'snow':
      return `<svg ${s}>
        <path d="M17 36h29a9.5 9.5 0 0 0 1.4-18.9A13 13 0 0 0 22.8 14a11 11 0 0 0-5.8 22Z"
              fill="#F5F5F5" stroke="#000000" stroke-width="3.1" stroke-linejoin="round"/>
        <g fill="#000000">
          <circle cx="22" cy="45" r="2.6"/>
          <circle cx="32" cy="48" r="2.6"/>
          <circle cx="42" cy="45" r="2.6"/>
          <circle cx="27" cy="54" r="2.4"/>
          <circle cx="37" cy="54" r="2.4"/>
        </g>
      </svg>`;

    case 'thunder':
      return `<svg ${s}>
        <path d="M17 35h29a9.5 9.5 0 0 0 1.4-18.9A13 13 0 0 0 22.8 13a11 11 0 0 0-5.8 22Z"
              fill="#CCCCCC" stroke="#000000" stroke-width="3.2" stroke-linejoin="round"/>
        <polygon points="34,37 25,49 32,49 29,59 41,45 34,45" fill="#000000"/>
      </svg>`;

    default:
      return weatherIconSvg('cloudy', size);
  }
}
