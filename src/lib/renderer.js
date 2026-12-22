/**
 * Headless Chromium HTML -> E-Ink PNG renderer.
 * - Uses a clean ephemeral per-job profile (prevents window_placement viewport drift & SingletonLock errors)
 * - Pads Chromium's outer window size beyond 800x600 and crops strictly to (0, 0, width, height) so
 *   `--headless=new` window-chrome offsets never clip the bottom status bar on macOS or Linux Docker.
 * - Serializes Chromium runs so low-RAM NAS boxes stay cool and lean.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { convertForKindle } from './png-eink.js';

const execFileAsync = promisify(execFile);

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
].filter(Boolean);

let cachedChromePath = null;

export function findChromeBinary() {
  if (cachedChromePath) return cachedChromePath;
  for (const candidate of CHROME_CANDIDATES) {
    if (fs.existsSync(candidate)) {
      cachedChromePath = candidate;
      return candidate;
    }
  }
  throw new Error(
    `Could not find Chromium/Chrome binary. Set CHROME_PATH env var. Checked: ${CHROME_CANDIDATES.join(', ')}`
  );
}

// Serial queue prevents simultaneous requests from spawning parallel Chromium processes
let renderChain = Promise.resolve();

function enqueue(fn) {
  const next = renderChain.then(fn, fn);
  renderChain = next.catch(() => {});
  return next;
}

/**
 * Render an HTML string into both upright preview PNG (800x600) and rotated Kindle PNG (600x800).
 */
export function renderHtmlToEinkPng(html, options = {}) {
  const {
    width = 800,
    height = 600,
    rotation = 90,
    quantizeLevels = 16,
  } = options;

  return enqueue(async () => {
    const chrome = findChromeBinary();
    const jobId = crypto.randomBytes(8).toString('hex');
    const tmpRoot = path.join(os.tmpdir(), 'kindle-dash');
    const jobDir = path.join(tmpRoot, `job-${jobId}`);
    const profileDir = path.join(jobDir, 'profile');
    const crashDir = path.join(jobDir, 'crashes');
    const xdgConfig = path.join(jobDir, 'xdg-config');
    const xdgCache = path.join(jobDir, 'xdg-cache');

    fs.mkdirSync(profileDir, { recursive: true });
    fs.mkdirSync(crashDir, { recursive: true });
    fs.mkdirSync(xdgConfig, { recursive: true });
    fs.mkdirSync(xdgCache, { recursive: true });

    const htmlPath = path.join(jobDir, 'page.html');
    const rawPngPath = path.join(jobDir, 'raw.png');

    // Pad outer browser window size so inner CSS viewport is always >= width x height
    // regardless of OS window chrome height under Chromium --headless=new.
    const winW = width + 40;
    const winH = height + 240;

    try {
      fs.writeFileSync(htmlPath, html, 'utf8');

      const args = [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--disable-extensions',
        '--disable-background-networking',
        '--disable-sync',
        '--metrics-recording-only',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-session-crashed-bubble',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        `--screen-info={${winW + 160}x${winH + 160}}`,
        `--user-data-dir=${profileDir}`,
        `--crash-dumps-dir=${crashDir}`,
        `--window-size=${winW},${winH}`,
        `--screenshot=${rawPngPath}`,
        `file://${htmlPath}`,
      ];

      await execFileAsync(chrome, args, {
        timeout: 25000,
        maxBuffer: 4 * 1024 * 1024,
        env: {
          ...process.env,
          XDG_CONFIG_HOME: xdgConfig,
          XDG_CACHE_HOME: xdgCache,
        },
      });

      if (!fs.existsSync(rawPngPath)) {
        throw new Error('Chromium exited without writing screenshot PNG');
      }

      const rawBuf = fs.readFileSync(rawPngPath);
      const converted = convertForKindle(rawBuf, {
        rotation,
        quantizeLevels,
        cropWidth: width,
        cropHeight: height,
      });
      const hash = crypto.createHash('sha256').update(converted.kindlePng).digest('hex').slice(0, 16);

      return {
        ...converted,
        hash,
      };
    } finally {
      try {
        fs.rmSync(jobDir, { recursive: true, force: true });
      } catch {}
    }
  });
}
