// Takes tall-phone screenshots of the game in capture mode (spec 13.4; milestone 3 review).
// Uses a browser that is already installed: Chrome on CI, Edge or Chrome on Windows.
// Usage: npm run build && node scripts/capture.mjs [outDir]   (CAPTURE_ONLY=regex for some shots)
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const outDir = process.argv[2] ?? 'captures';
await mkdir(outDir, { recursive: true });

// The user's phone: 1080 × 2340 px at a device pixel ratio of 2.625.
const VIEWPORT = { width: 411, height: 891 };
const DPR = 2.625;

/** Each shot: a name and the capture-mode query (see src/game/debug/capture.ts). */
const SHOTS = [
  { name: '01-first-ping-sweep', query: 'level=1&bot&seed=shot&at=ping:1&hold=20&freeze' },
  { name: '02-first-ping-lit', query: 'level=1&bot&seed=shot&at=ping:1&hold=60&freeze' },
  { name: '03-big-ping-hall', query: 'level=3&bot&seed=shot&at=ping:2&hold=36' },
  { name: '04-heartbeat', query: 'level=3&bot=caught&seed=shot&at=tick:150&hold=60' },
  { name: '05-caught', query: 'level=3&bot=caught&seed=shot&at=status:caught&hold=6' },
  { name: '06-escaped', query: 'level=1&bot&seed=shot&at=status:escaped&hold=80' },
  { name: '07-pause-menu', query: 'level=1&bot&seed=shot&at=ping:1&hold=30&pause' },
  { name: '08-sleeper', query: 'level=2&bot&seed=shot&at=ping:1&hold=40' },
  { name: '09-moss-and-stones', query: 'level=4&bot&seed=shot&at=ping:1&hold=50' },
  { name: '10-stone-lands', query: 'level=4&bot&seed=shot&at=throw:1&hold=36' },
  { name: '11-two-hunters', query: 'level=5&bot&seed=shot&at=throw:2&hold=40' },
  { name: '12-subtitles', query: 'level=5&bot&seed=shot&at=throw:2&hold=70&subs' },
  { name: '13-settings', query: 'level=1&bot&seed=shot&at=ping:1&hold=30&settings' },
  { name: '14-start-screen', query: 'screen=menu&hold=52&ms=50' },
  { name: '15-start-menu', query: 'screen=menu&tapped&hold=36&ms=50' },
  { name: '16-level-map', query: 'screen=map&hold=20' },
  { name: '17-stars-land', query: 'level=1&bot&seed=shot&at=status:escaped&hold=40&ms=50' },
  { name: '18-result-card', query: 'level=1&bot&seed=shot&at=status:escaped&hold=60&ms=50' },
  { name: '19-choose-name', query: 'screen=name&hold=20' },
  { name: '20-profile', query: 'screen=profile&hold=20' },
  { name: '21-map-zone3', query: 'screen=map&zone=3&hold=20' },
  { name: '22-puddles', query: 'level=6&bot&seed=shot&at=ping:1&hold=50' },
  { name: '23-lockers', query: 'level=8&bot&seed=shot&at=tick:700&hold=20' },
  { name: '24-blackout-flood', query: 'level=10&bot&seed=shot&at=tick:720&hold=30' },
  { name: '25-crystal-garden', query: 'level=11&bot&seed=shot&at=ping:2&hold=40' },
  { name: '26-echo-chamber', query: 'level=13&bot&seed=shot&at=throw:1&hold=50' },
  { name: '27-silent-path', query: 'level=14&bot&seed=shot&at=ping:3&hold=40' },
  // The futuristic trial look on level 3, next to the classic look at the same moments.
  { name: '28-look-classic-ping', query: 'level=3&bot&seed=shot&at=ping:1&hold=14&look=classic' },
  { name: '29-look-future-ping', query: 'level=3&bot&seed=shot&at=ping:1&hold=14&look=future' },
  { name: '30-look-classic-big', query: 'level=3&bot&seed=shot&at=ping:2&hold=20&look=classic' },
  { name: '31-look-future-big', query: 'level=3&bot&seed=shot&at=ping:2&hold=20&look=future' },
  {
    name: '32-look-future-hunt',
    query: 'level=3&bot=caught&seed=shot&at=tick:150&hold=60&look=future',
  },
];

const server = await preview({ preview: { port: 4179, strictPort: true, host: '127.0.0.1' } });
const base = 'http://127.0.0.1:4179/';

const channel = process.env.CAPTURE_BROWSER ?? (process.platform === 'win32' ? 'msedge' : 'chrome');
const browser = await chromium.launch({
  channel,
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

const errors = [];
try {
  // CAPTURE_ONLY=<regex> takes only the matching shots (for a quick local look).
  const only = process.env.CAPTURE_ONLY ? new RegExp(process.env.CAPTURE_ONLY) : null;
  for (const shot of SHOTS.filter((s) => !only || only.test(s.name))) {
    const context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: DPR,
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`${shot.name}: ${e.message}`));
    page.on('console', (m) => {
      // Failed requests are reported below with their URL.
      if (m.type() === 'error' && !m.text().startsWith('Failed to load resource'))
        errors.push(`${shot.name}: ${m.text()}`);
    });
    page.on('response', (r) => {
      if (r.status() >= 400 && !r.url().endsWith('/favicon.ico'))
        errors.push(`${shot.name}: HTTP ${r.status()} ${r.url()}`);
    });
    await page.goto(`${base}?${shot.query}`);
    await page.waitForFunction(() => window.__echo?.done === true, undefined, {
      timeout: 180_000,
      polling: 100,
    });
    // The picture is frozen now; give the GPU a moment (shaders compile on the first page).
    await page.waitForTimeout(500);
    const state = await page.evaluate(() => window.__echo);
    await page.screenshot({ path: `${outDir}/${shot.name}.png` });
    console.log(`${shot.name}: tick ${state.tick}, ${state.status}, ${state.renderer}`);
    await context.close();
  }
} finally {
  await browser.close();
  server.httpServer.close();
}

if (errors.length > 0) {
  console.error(`Errors in the page:\n${errors.join('\n')}`);
  process.exit(1);
}
