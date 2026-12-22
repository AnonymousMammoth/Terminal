/**
 * End-to-end verification suite:
 *   1. RFC 5545 ICS + RRULE (WEEKLY, MONTHLY multi-BYMONTHDAY, YEARLY floating holiday, DST all-day, Apple TZID, EXDATE, RECURRENCE-ID)
 *   2. iCloud CalDAV XML parser (CDATA, self-closing tags, single-pass entity + emoji decoding)
 *   3. PNG Color-Type-0 (8-bit grayscale) + crop + 90°/270° rotation math verification
 *   4. Full Chromium -> E-Ink PNG render of Overview, Calendar, and Weather screens
 *   5. Pixel-level verification of bottom e-ink status bar (ensuring zero clipping or wrap-around!)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeXmlEntities, dedupeCalendarEvents, extractTagContent, extractTagRaw, unwrapXmlText } from '../src/lib/icloud-caldav.js';
import { normalizeTz, parseIcsEvents } from '../src/lib/ics-parser.js';
import { convertForKindle, decodePngToGrayscale, encodeGrayscalePng } from '../src/lib/png-eink.js';
import { getUkBankHolidays } from '../src/lib/uk-bank-holidays.js';
import { createServer } from '../src/server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../tmp/rendered');
fs.mkdirSync(OUT_DIR, { recursive: true });

function readPngHeader(buf) {
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'PNG signature');
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const bitDepth = buf[24];
  const colorType = buf[25];
  const interlace = buf[28];
  return { width, height, bitDepth, colorType, interlace };
}

async function testCaldavXmlHelpers() {
  assert.equal(decodeXmlEntities('&amp;quot; &lt;ok&gt; &#x1F389;'), '&quot; <ok> 🎉');

  const sampleXml = `
    <d:response xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
      <d:displayname/>
      <d:resourcetype><d:collection/><c:calendar-color>#ff0000</c:calendar-color></d:resourcetype>
      <c:calendar-data><![CDATA[BEGIN:VCALENDAR
SUMMARY:Tom & Jerry &amp; Co
END:VCALENDAR]]></c:calendar-data>
    </d:response>
  `;
  // Self-closing <d:displayname/> must not match or swallow later tags
  assert.equal(extractTagContent(sampleXml, 'displayname'), null);
  // CDATA must be unwrapped verbatim without double-decoding &amp;
  const calData = unwrapXmlText(extractTagRaw(sampleXml, 'calendar-data'));
  assert.ok(calData.startsWith('BEGIN:VCALENDAR'));
  assert.ok(calData.includes('Tom & Jerry &amp; Co'));
  // <c:calendar-color> inside resourcetype must NOT match as <calendar>
  const rt = extractTagRaw(sampleXml, 'resourcetype');
  assert.equal(/<(?:[a-zA-Z0-9_-]+:)?calendar(?:\s[^>]*)?\/?>/i.test(rt), false);

  console.log('✓ iCloud CalDAV XML / CDATA / self-closing tag tests passed');
}

async function testIcsParser() {
  assert.equal(normalizeTz('/apple.com/20231001_1/Europe/London', 'UTC'), 'Europe/London');
  assert.equal(normalizeTz('/mozilla.org/20070129_1/America/New_York', 'UTC'), 'America/New_York');

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:weekly-standup@test',
    'SUMMARY:Weekly Stand-up\\, Engineering',
    'LOCATION:Room A',
    'DTSTART;TZID=/apple.com/20231001_1/Europe/London:20261207T093000',
    'DTEND;TZID=/apple.com/20231001_1/Europe/London:20261207T100000',
    'RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR',
    'EXDATE;TZID=Europe/London:20261223T093000',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:weekly-standup@test',
    'RECURRENCE-ID;TZID=Europe/London:20261221T093000',
    'SUMMARY:Special Monday Stand-up',
    'DTSTART;TZID=Europe/London:20261221T101500',
    'DTEND;TZID=Europe/London:20261221T104500',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:multiday@test',
    'SUMMARY:Holiday Break',
    'DTSTART;VALUE=DATE:20261221',
    'DTEND;VALUE=DATE:20261223',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:payday@test',
    'SUMMARY:Payday',
    'DTSTART;VALUE=DATE:20260101',
    'RRULE:FREQ=MONTHLY;BYMONTHDAY=1,15',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:uk-spring-bh@test',
    'SUMMARY:Spring Bank Holiday',
    'DTSTART;VALUE=DATE:20250526',
    'RRULE:FREQ=YEARLY;BYMONTH=5;BYDAY=-1MO',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:last-weekday@test',
    'SUMMARY:Month End Close',
    'DTSTART;VALUE=DATE:20260130',
    'RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:fri13@test',
    'SUMMARY:Friday the 13th',
    'DTSTART;VALUE=DATE:20260101',
    'RRULE:FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:yearly-byday@test',
    'SUMMARY:First Monday of Year',
    'DTSTART;VALUE=DATE:20250106',
    'RRULE:FREQ=YEARLY;BYDAY=1MO',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const decEvents = parseIcsEvents(ics, {
    calendarName: 'Work',
    timezone: 'Europe/London',
    windowStart: new Date('2026-12-20T00:00:00Z'),
    windowEnd: new Date('2026-12-27T00:00:00Z'),
  });

  const titles = decEvents.map((e) => e.title);
  assert.ok(titles.includes('Special Monday Stand-up'), 'Override instance present');
  assert.ok(titles.includes('Holiday Break'), 'Multi-day all-day event present');
  assert.equal(decEvents.find((e) => e.title === 'Holiday Break').daySpan, 2, 'Multi-day span is 2 days');
  assert.ok(titles.includes('Weekly Stand-up, Engineering'), 'Friday recurrence present');
  assert.equal(decEvents.length, 3, `Expected 3 Dec events after EXDATE & override, got ${decEvents.length}: ${titles.join('; ')}`);

  // Multi-value BYMONTHDAY=1,15 in Dec 2026
  const paydays = parseIcsEvents(ics, {
    calendarName: 'Work',
    timezone: 'Europe/London',
    windowStart: new Date('2026-12-01T00:00:00Z'),
    windowEnd: new Date('2026-12-16T00:00:00Z'),
  }).filter((e) => e.title === 'Payday');
  assert.equal(paydays.length, 2, 'BYMONTHDAY=1,15 should yield 2 paydays in Dec');

  // Floating YEARLY holiday: last Monday of May 2026 is May 25
  const mayHoliday = parseIcsEvents(ics, {
    calendarName: 'Holidays',
    timezone: 'Europe/London',
    windowStart: new Date('2026-05-01T00:00:00Z'),
    windowEnd: new Date('2026-06-01T00:00:00Z'),
  }).find((e) => e.title === 'Spring Bank Holiday');
  assert.ok(mayHoliday, 'YEARLY BYMONTH=5;BYDAY=-1MO should match May 2026');
  assert.equal(mayHoliday.start.toISOString().slice(0, 10), '2026-05-24', 'BST midnight May 25 = May 24 23:00Z');

  // BYSETPOS=-1: last weekday of May 2026 is Friday May 29 (not all 21 weekdays)
  const monthEnds = parseIcsEvents(ics, {
    calendarName: 'Work',
    timezone: 'Europe/London',
    windowStart: new Date('2026-05-01T00:00:00Z'),
    windowEnd: new Date('2026-06-01T00:00:00Z'),
  }).filter((e) => e.title === 'Month End Close');
  assert.equal(monthEnds.length, 1, 'BYSETPOS=-1 should emit exactly 1 last weekday in May 2026');
  assert.equal(monthEnds[0].start.toISOString().slice(0, 10), '2026-05-28', 'BST midnight May 29 = May 28 23:00Z');

  // BYDAY + BYMONTHDAY intersection: Friday 13th in Nov 2026 (Nov 13 is a Friday)
  const fri13 = parseIcsEvents(ics, {
    calendarName: 'Fun',
    timezone: 'Europe/London',
    windowStart: new Date('2026-11-01T00:00:00Z'),
    windowEnd: new Date('2026-12-01T00:00:00Z'),
  }).filter((e) => e.title === 'Friday the 13th');
  assert.equal(fri13.length, 1, 'BYDAY=FR;BYMONTHDAY=13 should match only Nov 13 in Nov 2026');
  assert.equal(fri13[0].start.toISOString().slice(0, 10), '2026-11-13');

  // YEARLY BYDAY=1MO without BYMONTH: first Monday of 2027 is Jan 4
  const firstMon = parseIcsEvents(ics, {
    calendarName: 'Work',
    timezone: 'Europe/London',
    windowStart: new Date('2027-01-01T00:00:00Z'),
    windowEnd: new Date('2027-01-10T00:00:00Z'),
  }).filter((e) => e.title === 'First Monday of Year');
  assert.equal(firstMon.length, 1);
  assert.equal(firstMon[0].start.toISOString().slice(0, 10), '2027-01-04');

  // Deduplication must preserve separate appointments with identical title & start time,
  // while still deduplicating Bank Holiday vs iCloud all-day Christmas Day
  const t1 = new Date('2026-12-22T09:00:00Z');
  const xmas = new Date('2026-12-25T00:00:00Z');
  const deduped = dedupeCalendarEvents([
    { uid: 'a1', title: '1:1', calendar: 'Work', start: t1, end: t1, allDay: false },
    { uid: 'a2', title: '1:1', calendar: 'Personal', start: t1, end: t1, allDay: false },
    { uid: 'ic-xmas', title: 'Christmas Day', calendar: 'UK Holidays', start: xmas, end: xmas, allDay: true },
    { uid: 'uk-bh-2026-12-25', title: 'Christmas Day', calendar: 'Bank Holiday', start: xmas, end: xmas, allDay: true },
  ]);
  assert.equal(deduped.filter((e) => e.title === '1:1').length, 2, 'Two separate same-time appointments must both be preserved');
  assert.equal(deduped.filter((e) => e.title === 'Christmas Day').length, 1, 'Duplicate Bank Holiday should still be collapsed');

  console.log('✓ ICS parser + RRULE (BYSETPOS, BYDAY+BYMONTHDAY, YEARLY BYDAY, EXDATE, override) & dedupe passed');
}

async function testPngPipeline() {
  const src = new Uint8Array([
    0, 50, 70, 85,
    170, 200, 220, 255,
  ]);
  const srcPng = encodeGrayscalePng(src, 4, 2);
  const res90 = convertForKindle(srcPng, { rotation: 90, quantizeLevels: 16 });
  const h90 = readPngHeader(res90.kindlePng);
  assert.deepEqual(h90, { width: 2, height: 4, bitDepth: 8, colorType: 0, interlace: 0 });

  const dec90 = decodePngToGrayscale(res90.kindlePng);
  assert.equal(dec90.gray[0 * 2 + 1], 0, '90° CW top-left mapped to top-right');
  assert.equal(dec90.gray[0 * 2 + 0], 170, '90° CW bottom-left mapped to top-left');

  const res270 = convertForKindle(srcPng, { rotation: 270, quantizeLevels: 16 });
  const dec270 = decodePngToGrayscale(res270.kindlePng);
  assert.equal(dec270.gray[3 * 2 + 0], 0, '270° CW top-left mapped to bottom-left');
  assert.equal(dec270.gray[0 * 2 + 1], 255, '270° CW bottom-right mapped to top-right');

  const res180 = convertForKindle(srcPng, { rotation: 180, quantizeLevels: 16 });
  const dec180 = decodePngToGrayscale(res180.kindlePng);
  assert.equal(dec180.gray[1 * 4 + 3], 0, '180° top-left mapped to bottom-right');
  assert.equal(dec180.gray[0 * 4 + 0], 255, '180° bottom-right mapped to top-left');

  // Test crop support
  const big = new Uint8Array(10 * 10).fill(255);
  big[5 * 10 + 3] = 0; // (3, 5) black
  const bigPng = encodeGrayscalePng(big, 10, 10);
  const cropped = convertForKindle(bigPng, { rotation: 0, cropWidth: 6, cropHeight: 6 });
  const decCrop = decodePngToGrayscale(cropped.previewPng);
  assert.equal(decCrop.width, 6);
  assert.equal(decCrop.height, 6);
  assert.equal(decCrop.gray[5 * 6 + 3], 0, 'Cropped pixel preserved');
  console.log('✓ PNG Color-Type-0 encode/decode + crop + 90° CW rotation passed');
}

function assertBottomBarIntact(pngBuf, screenId, expectedW = 800, expectedH = 600) {
  const { width, height, gray } = decodePngToGrayscale(pngBuf);
  assert.equal(width, expectedW);
  assert.equal(height, expectedH);

  const barTopY = expectedH - 46;

  // 1. Check .eink-bar 2px black border-top across center span
  const spanStart = 40;
  const spanEnd = expectedW - 40;
  let blackOnDivider = 0;
  for (let x = spanStart; x < spanEnd; x++) {
    if (gray[barTopY * width + x] === 0 && gray[(barTopY + 1) * width + x] === 0) blackOnDivider++;
  }
  const spanLen = spanEnd - spanStart;
  assert.ok(
    blackOnDivider >= spanLen - 10,
    `${screenId} (${expectedW}x${expectedH}): E-ink bottom bar divider missing at y=${barTopY} (found ${blackOnDivider}/${spanLen} black px)`
  );

  // 2. Check .bar-badge solid black icon box
  let darkBadgePixels = 0;
  for (let y = barTopY + 12; y < barTopY + 33; y++) {
    for (let x = 22; x < 44; x++) {
      if (gray[y * width + x] < 64) darkBadgePixels++;
    }
  }
  assert.ok(
    darkBadgePixels >= 140,
    `${screenId} (${expectedW}x${expectedH}): bottom bar badge clipped or missing (only ${darkBadgePixels} dark px)`
  );

  // 3. Check bottom row y=expectedH-1 is clean white (no wrapped top-of-page border!)
  let nonWhiteBottom = 0;
  for (let x = 0; x < width; x++) {
    if (gray[(expectedH - 1) * width + x] < 240) nonWhiteBottom++;
  }
  assert.equal(
    nonWhiteBottom,
    0,
    `${screenId} (${expectedW}x${expectedH}): bottom row has ${nonWhiteBottom} non-white pixels (possible clipping/wrap)`
  );
}

async function invokeServer(server, reqPath, { method = 'GET', body = undefined, headers: extraHeaders = {} } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let statusCode = 200;
    let headers = {};
    const reqHeaders = { host: 'localhost:8080', ...extraHeaders };
    if (method === 'POST' && !('content-type' in reqHeaders)) {
      reqHeaders['content-type'] = 'application/json';
    }
    const req = { method, url: reqPath, headers: reqHeaders, _mockBody: body };
    const res = {
      headersSent: false,
      writeHead(code, hdrs = {}) {
        this.headersSent = true;
        statusCode = code;
        headers = hdrs;
      },
      end(chunk) {
        if (chunk !== undefined && chunk !== null) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        }
        resolve({ status: statusCode, headers, body: Buffer.concat(chunks) });
      },
    };
    try {
      server.emit('request', req, res);
    } catch (err) {
      reject(err);
    }
  });
}

async function testSettingsApi(server) {
  const tmpCfg = path.join(OUT_DIR, 'test-config.json');
  try { fs.unlinkSync(tmpCfg); } catch {}
  const prevCfgPath = process.env.CONFIG_PATH;
  process.env.CONFIG_PATH = tmpCfg;

  try {
    const getRes = await invokeServer(server, '/api/config');
    assert.equal(getRes.status, 200);
    const initial = JSON.parse(getRes.body.toString('utf8'));
    assert.ok(initial.config && Array.isArray(initial.availableScreens));

    const saveRes = await invokeServer(server, '/api/config', {
      method: 'POST',
      body: {
        server: { refreshMinutes: 15 },
        display: { cycleMinutes: 5, kindleRotation: 270, timeFormat: '12h', timezone: 'Europe/London' },
        screens: ['calendar', 'weather'],
        weather: { locationName: 'Bristol', latitude: 51.4545, longitude: -2.5879, units: 'metric' },
        calendar: { ukBankHolidays: true, icloud: { enabled: true, appleId: 'test@icloud.com', appPassword: 'abcd-efgh-ijkl-mnop' } },
      },
    });
    assert.equal(saveRes.status, 200);
    const saved = JSON.parse(saveRes.body.toString('utf8'));
    assert.equal(saved.ok, true);
    assert.equal(saved.config.calendar.ukBankHolidays, true);
    // Secret password must NEVER be echoed back in plaintext
    assert.equal(saved.config.calendar.icloud.appPassword, '');
    assert.equal(saved.config.calendar.icloud.hasAppPassword, true);
    assert.equal(saved.config.display.cycleMinutes, 5);
    assert.deepEqual(saved.config.screens, ['calendar', 'weather']);

    // Saving again with blank password must preserve existing saved password
    const save2 = await invokeServer(server, '/api/config', {
      method: 'POST',
      body: { weather: { locationName: 'Bath' }, calendar: { icloud: { appPassword: '' } } },
    });
    assert.equal(save2.status, 200);
    const saved2 = JSON.parse(save2.body.toString('utf8'));
    assert.equal(saved2.config.calendar.icloud.hasAppPassword, true);
    assert.equal(saved2.config.weather.locationName, 'Bath');

    // Kindle settings txt endpoint reflects updated values
    const ksRes = await invokeServer(server, '/api/kindle-settings.txt');
    assert.equal(ksRes.status, 200);
    const ksTxt = ksRes.body.toString('utf8');
    assert.ok(ksTxt.includes('screens=calendar weather'));
    assert.ok(ksTxt.includes('refresh_seconds=900'));
    assert.ok(ksTxt.includes('cycle_seconds=300'));
    assert.ok(ksTxt.includes('rotation=270'));

    // CSRF check: non-JSON POST and cross-origin POST must be rejected
    const csrf1 = await invokeServer(server, '/api/config', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: { weather: { locationName: 'Evil' } },
    });
    assert.equal(csrf1.status, 415);

    const csrf2 = await invokeServer(server, '/api/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
      body: { weather: { locationName: 'Evil' } },
    });
    assert.equal(csrf2.status, 403);

    // SSRF check: loopback & file:// feed URLs rejected
    const ssrf1 = await invokeServer(server, '/api/config', {
      method: 'POST',
      body: { calendar: { icsFeeds: [{ name: 'Bad', url: 'http://127.0.0.1:8080/health', enabled: true }] } },
    });
    assert.equal(ssrf1.status, 400);

    const ssrf2 = await invokeServer(server, '/api/config', {
      method: 'POST',
      body: { calendar: { icsFeeds: [{ name: 'Bad', url: 'file:///etc/passwd', enabled: true }] } },
    });
    assert.equal(ssrf2.status, 400);

    // Empty latitude must fail validation (no silent Null Island 0,0)
    const emptyLat = await invokeServer(server, '/api/config', {
      method: 'POST',
      body: { weather: { latitude: '' } },
    });
    assert.equal(emptyLat.status, 400);

    // DEMO_MODE=true and env credentials/weather must NEVER leak into saved disk config.json
    const onDisk = JSON.parse(fs.readFileSync(tmpCfg, 'utf8'));
    assert.equal(onDisk.demoMode, false, 'Env DEMO_MODE=true must not overwrite disk demoMode');

    // Verify server-side saveConfigUpdate blocks overwriting env-controlled credentials & weather
    process.env.ICLOUD_APPLE_ID = 'docker-secret@icloud.com';
    process.env.ICLOUD_APP_PASSWORD = 'zzzz-yyyy-xxxx-wwww';
    process.env.WEATHER_CITY = 'DockerTown';
    try {
      const envSaveRes = await invokeServer(server, '/api/config', {
        method: 'POST',
        body: {
          weather: { locationName: 'DockerTown' },
          calendar: { icloud: { enabled: true, appleId: 'docker-secret@icloud.com', appPassword: 'zzzz-yyyy-xxxx-wwww' } },
        },
      });
      assert.equal(envSaveRes.status, 200);
      const envDisk = JSON.parse(fs.readFileSync(tmpCfg, 'utf8'));
      assert.notEqual(envDisk.calendar.icloud.appleId, 'docker-secret@icloud.com', 'Env Apple ID must not be persisted to disk');
      assert.notEqual(envDisk.calendar.icloud.appPassword, 'zzzz-yyyy-xxxx-wwww', 'Env App Password must not be persisted to disk');
      assert.notEqual(envDisk.weather.locationName, 'DockerTown', 'Env WEATHER_CITY must not be persisted to disk');
    } finally {
      delete process.env.ICLOUD_APPLE_ID;
      delete process.env.ICLOUD_APP_PASSWORD;
      delete process.env.WEATHER_CITY;
    }

    // Legacy config migration: file with width=800, height=600, kindleRotation=90 and NO orientation
    // must stay landscape after a partial save (e.g. changing weather location)
    const legacyCfg = path.join(OUT_DIR, 'legacy-config.json');
    fs.writeFileSync(legacyCfg, JSON.stringify({ display: { width: 800, height: 600, kindleRotation: 90 } }), 'utf8');
    process.env.CONFIG_PATH = legacyCfg;
    try {
      const partialRes = await invokeServer(server, '/api/config', {
        method: 'POST',
        body: { weather: { locationName: 'York' } },
      });
      assert.equal(partialRes.status, 200);
      const partialSaved = JSON.parse(partialRes.body.toString('utf8'));
      assert.equal(partialSaved.config.display.orientation, 'landscape');
      assert.equal(partialSaved.config.display.width, 800);
      assert.equal(partialSaved.config.display.height, 600);
      assert.equal(partialSaved.config.display.kindleRotation, 90);

      // Quick-switch to Portrait 0° updates width/height cleanly to 600x800
      const flipRes = await invokeServer(server, '/api/config', {
        method: 'POST',
        body: { display: { orientation: 'portrait', kindleRotation: 0 } },
      });
      assert.equal(flipRes.status, 200);
      const flipped = JSON.parse(flipRes.body.toString('utf8'));
      assert.equal(flipped.config.display.orientation, 'portrait');
      assert.equal(flipped.config.display.width, 600);
      assert.equal(flipped.config.display.height, 800);
      assert.equal(flipped.config.display.kindleRotation, 0);
    } finally {
      try { fs.unlinkSync(legacyCfg); } catch {}
      process.env.CONFIG_PATH = tmpCfg;
    }

    console.log('✓ Settings API (GET/POST /api/config, CSRF/SSRF guards, env-isolation, legacy migration, /api/kindle-settings.txt) passed');
  } finally {
    if (prevCfgPath === undefined) delete process.env.CONFIG_PATH;
    else process.env.CONFIG_PATH = prevCfgPath;
    try { fs.unlinkSync(tmpCfg); } catch {}
  }
}

async function testServerAndRenders() {
  process.env.DEMO_MODE = 'true';
  // Isolate render tests from any user-created data/config.json
  const prevCfgPath = process.env.CONFIG_PATH;
  process.env.CONFIG_PATH = path.resolve(__dirname, '../config.example.json');
  const server = createServer();

  try {
    const health = await invokeServer(server, '/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.toString('utf8').trim(), 'ok');

    const screensRes = await invokeServer(server, '/api/screens.txt');
    assert.equal(screensRes.status, 200);
    const ids = screensRes.body.toString('utf8').trim().split('\n');
    assert.deepEqual(ids, ['home', 'glance', 'overview', 'calendar', 'weather']);

    // 1. Test Portrait mode (600x800, rotation=0)
    for (const id of ids) {
      const prevRes = await invokeServer(server, `/preview/${id}.png?battery=92&charging=1`);
      assert.equal(prevRes.status, 200);
      const prevBuf = prevRes.body;
      const prevHdr = readPngHeader(prevBuf);
      assert.deepEqual(prevHdr, { width: 600, height: 800, bitDepth: 8, colorType: 0, interlace: 0 });
      assertBottomBarIntact(prevBuf, `${id}-portrait`, 600, 800);
      fs.writeFileSync(path.join(OUT_DIR, `portrait-${id}.png`), prevBuf);

      const kRes = await invokeServer(server, `/screen/${id}.png?battery=92&charging=1`);
      assert.equal(kRes.status, 200);
      const kBuf = kRes.body;
      assert.deepEqual(readPngHeader(kBuf), { width: 600, height: 800, bitDepth: 8, colorType: 0, interlace: 0 });

      const shaRes = await invokeServer(server, `/screen/${id}.sha?battery=92&charging=1`);
      assert.equal(shaRes.status, 200);
      const sha = shaRes.body.toString('utf8').trim();
      assert.match(sha, /^[0-9a-f]{16}$/);

      console.log(`✓ Rendered PORTRAIT ${id}: ${prevBuf.length}B (600x800 gray8, bottom bar verified) sha=${sha}`);
    }

    // 2. Test Landscape mode (800x600 preview -> 600x800 rotated Kindle PNG)
    process.env.DISPLAY_ORIENTATION = 'landscape';
    process.env.KINDLE_ROTATION = '90';
    try {
      for (const id of ids) {
        const prevRes = await invokeServer(server, `/preview/${id}.png?battery=92&charging=1`);
        assert.equal(prevRes.status, 200);
        const prevBuf = prevRes.body;
        assert.deepEqual(readPngHeader(prevBuf), { width: 800, height: 600, bitDepth: 8, colorType: 0, interlace: 0 });
        assertBottomBarIntact(prevBuf, `${id}-landscape`, 800, 600);
        fs.writeFileSync(path.join(OUT_DIR, `preview-${id}.png`), prevBuf);

        const kRes = await invokeServer(server, `/screen/${id}.png?battery=92&charging=1`);
        assert.equal(kRes.status, 200);
        assert.deepEqual(readPngHeader(kRes.body), { width: 600, height: 800, bitDepth: 8, colorType: 0, interlace: 0 });
        fs.writeFileSync(path.join(OUT_DIR, `kindle-${id}.png`), kRes.body);

        console.log(`✓ Rendered LANDSCAPE ${id}: preview=${prevBuf.length}B (800x600, bottom bar verified) kindle=${kRes.body.length}B (600x800)`);
      }
    } finally {
      delete process.env.DISPLAY_ORIENTATION;
      delete process.env.KINDLE_ROTATION;
    }

    const studioRes = await invokeServer(server, '/');
    assert.equal(studioRes.status, 200);
    assert.ok(studioRes.body.toString('utf8').includes('Kindle Wall Dashboard Studio'));
    console.log('✓ Interactive Preview Studio HTML served cleanly');

    // 3. Test 1-Page Mode (screens: ["home"]) with Clear Today (UK Bank Holidays only) in Portrait & Landscape
    const clearCfg = path.join(OUT_DIR, 'clear-home-config.json');
    fs.writeFileSync(
      clearCfg,
      JSON.stringify({
        display: { orientation: 'portrait', width: 600, height: 800, kindleRotation: 0, timezone: 'Europe/London', timeFormat: '24h' },
        screens: ['home'],
        demoMode: false,
        weather: { locationName: 'Penryn', latitude: 50.1681, longitude: -5.1042, units: 'metric' },
        calendar: { daysAhead: 14, ukBankHolidays: true, icloud: { enabled: false }, icsFeeds: [] },
      }),
      'utf8'
    );
    const prevDemo = process.env.DEMO_MODE;
    delete process.env.DEMO_MODE;
    process.env.CONFIG_PATH = clearCfg;
    try {
      const clearPortRes = await invokeServer(server, '/preview/home.png?battery=94&charging=1&force=1');
      assert.equal(clearPortRes.status, 200);
      assert.deepEqual(readPngHeader(clearPortRes.body), { width: 600, height: 800, bitDepth: 8, colorType: 0, interlace: 0 });
      assertBottomBarIntact(clearPortRes.body, 'home-clear-portrait', 600, 800);
      fs.writeFileSync(path.join(OUT_DIR, 'portrait-home-clear.png'), clearPortRes.body);

      // Verify offline weather renders honest "Weather Unavailable" (NEVER fake 10°C demo forecast!)
      const offlineHtmlRes = await invokeServer(server, '/preview/home.html');
      assert.equal(offlineHtmlRes.status, 200);
      const offlineHtml = offlineHtmlRes.body.toString('utf8');
      assert.ok(offlineHtml.includes('Weather Unavailable'), 'Offline weather must show honest Weather Unavailable UI');
      assert.ok(!offlineHtml.includes('Partly Cloudy'), 'Offline weather must NEVER render fabricated demo conditions');

      console.log(`✓ Rendered 1-Page Mode CLEAR-TODAY PORTRAIT home (honest offline weather verified): ${clearPortRes.body.length}B`);

      // Also verify Big Glance in 1-Page Clear-Today mode
      const glanceClearCfg = path.join(OUT_DIR, 'clear-glance-config.json');
      fs.writeFileSync(
        glanceClearCfg,
        JSON.stringify({
          display: { orientation: 'portrait', width: 600, height: 800, kindleRotation: 0, timezone: 'Europe/London', timeFormat: '24h' },
          screens: ['glance'],
          demoMode: false,
          weather: { locationName: 'Penryn', latitude: 50.1681, longitude: -5.1042, units: 'metric' },
          calendar: { daysAhead: 14, ukBankHolidays: true, icloud: { enabled: false }, icsFeeds: [] },
        }),
        'utf8'
      );
      process.env.CONFIG_PATH = glanceClearCfg;
      try {
        const gcRes = await invokeServer(server, '/preview/glance.png?battery=94&charging=1&force=1');
        assert.equal(gcRes.status, 200);
        assert.deepEqual(readPngHeader(gcRes.body), { width: 600, height: 800, bitDepth: 8, colorType: 0, interlace: 0 });
        assertBottomBarIntact(gcRes.body, 'glance-clear-portrait', 600, 800);
        fs.writeFileSync(path.join(OUT_DIR, 'portrait-glance-clear.png'), gcRes.body);

        // Verify offline weather on Big Glance renders honest --°C OFFLINE (never fabricated 10°C)
        const gcHtmlRes = await invokeServer(server, '/preview/glance.html');
        assert.equal(gcHtmlRes.status, 200);
        const gcHtml = gcHtmlRes.body.toString('utf8');
        assert.ok(gcHtml.includes('--°C') && gcHtml.includes('OFFLINE'), 'Big Glance must show honest offline weather');
        assert.ok(!gcHtml.includes('Partly Cloudy'), 'Big Glance must never fabricate demo weather when offline');

        // Verify iCloud partial-error + UK Bank Holidays on Big Glance NEVER silently shows "Nothing scheduled today"
        const glanceErrCfg = path.join(OUT_DIR, 'err-glance-config.json');
        fs.writeFileSync(
          glanceErrCfg,
          JSON.stringify({
            display: { orientation: 'portrait', width: 600, height: 800, kindleRotation: 0, timezone: 'Europe/London', timeFormat: '12h' },
            screens: ['glance'],
            demoMode: false,
            weather: { locationName: 'Penryn', latitude: 50.1681, longitude: -5.1042, units: 'metric' },
            calendar: {
              daysAhead: 14,
              ukBankHolidays: true,
              icloud: { enabled: true, appleId: 'offline-test@icloud.com', appPassword: 'xxxx-xxxx-xxxx-xxxx' },
              icsFeeds: [],
            },
          }),
          'utf8'
        );
        process.env.CONFIG_PATH = glanceErrCfg;
        try {
          const errHtmlRes = await invokeServer(server, '/preview/glance.html?force=1');
          assert.equal(errHtmlRes.status, 200);
          const errHtml = errHtmlRes.body.toString('utf8');
          assert.ok(!errHtml.includes('Nothing scheduled today'), 'Big Glance partial/error sync must NEVER say Nothing scheduled today');
          assert.ok(errHtml.includes('Calendar Sync Error') || errHtml.includes('Sync partial'), 'Big Glance must visibly alert on calendar sync failure');
          assert.ok(errHtml.includes('chip-error'), 'Big Glance bottom bar must show ERROR chip on sync failure');
        } finally {
          try { fs.unlinkSync(glanceErrCfg); } catch {}
          process.env.CONFIG_PATH = glanceClearCfg;
        }

        console.log(`✓ Rendered 1-Page Mode CLEAR-TODAY + partial-error PORTRAIT glance: ${gcRes.body.length}B`);
      } finally {
        try { fs.unlinkSync(glanceClearCfg); } catch {}
      }
    } finally {
      process.env.DEMO_MODE = prevDemo;
      process.env.CONFIG_PATH = path.resolve(__dirname, '../config.example.json');
      try { fs.unlinkSync(clearCfg); } catch {}
    }

    await testSettingsApi(server);
  } finally {
    if (prevCfgPath === undefined) delete process.env.CONFIG_PATH;
    else process.env.CONFIG_PATH = prevCfgPath;
  }
}

async function testUkBankHolidays() {
  const bh2027 = await getUkBankHolidays({
    timezone: 'Europe/London',
    windowStart: new Date('2027-01-01T00:00:00Z'),
    windowEnd: new Date('2028-01-01T00:00:00Z'),
    allowRemote: false,
  });
  assert.equal(bh2027.length, 8, `Expected 8 England bank holidays in 2027, got ${bh2027.length}`);
  const uids = bh2027.map((e) => e.uid);
  assert.deepEqual(uids, [
    'uk-bh-2027-01-01',
    'uk-bh-2027-03-26',
    'uk-bh-2027-03-29',
    'uk-bh-2027-05-03',
    'uk-bh-2027-05-31',
    'uk-bh-2027-08-30',
    'uk-bh-2027-12-27',
    'uk-bh-2027-12-28',
  ]);
  assert.ok(bh2027.every((e) => e.allDay === true && e.calendar === 'Bank Holiday'));
  console.log('✓ England & Wales 2027 bank holidays (all 8 dates + substitute days) passed');
}

await testCaldavXmlHelpers();
await testIcsParser();
await testUkBankHolidays();
await testPngPipeline();
await testServerAndRenders();
console.log('\nAll tests & pixel assertions passed!');
