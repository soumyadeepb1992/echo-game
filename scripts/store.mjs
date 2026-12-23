// Google Play material from the current build (spec 13.4): phone screenshots at 1080 × 1920
// (Play wants the long side at most twice the short one, so not the phone's 1080 × 2340) and a
// gameplay clip (MP4 for a YouTube trailer, GIF for the README), recorded frame by frame in
// capture mode's film mode, so it is smooth and the same on every run.
// Usage: npm run build && node scripts/store.mjs [outDir]   (needs ffmpeg: FFMPEG=path, or the
// ffmpeg-static package: CI installs it without saving; STORE_ONLY=regex for some items)
import { execFileSync } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const outDir = process.argv[2] ?? 'store-out';
await mkdir(outDir, { recursive: true });

// 1080 × 1920 at the phone's density.
const VIEWPORT = { width: 405, height: 720 };
const DPR = 1080 / 405;

const SCREENSHOTS = [
  { name: 'phone-1-big-ping', query: 'level=3&bot&seed=shot&at=ping:2&hold=36' },
  { name: 'phone-2-crystal-garden', query: 'level=11&bot&seed=shot&at=ping:2&hold=40' },
  { name: 'phone-3-heartbeat', query: 'level=3&bot=caught&seed=shot&at=tick:150&hold=60' },
  { name: 'phone-4-two-hunters', query: 'level=5&bot&seed=shot&at=throw:2&hold=40' },
  { name: 'phone-5-rising-water', query: 'level=10&bot&seed=shot&at=tick:720&hold=30' },
  { name: 'phone-6-level-map', query: 'screen=map&zone=2&hold=20' },
  {
    name: 'phone-7-daily-dive',
    query: 'daily=2026-12-24&bot&seed=shot&at=status:escaped&hold=60&ms=50',
  },
  { name: 'phone-8-start', query: 'screen=menu&tapped&hold=36&ms=50' },
];

/** The clip: level 1 from the first ping to the escape (about 16 s), 30 frames a second. */
const CLIP = {
  name: 'gameplay',
  query: 'level=1&bot&seed=shot&at=tick:1&film&hold=480&ms=33',
  fps: 30,
  viewport: { width: 405, height: 720 },
  dpr: 720 / 405, // 720 × 1280
};

const only = process.env.STORE_ONLY ? new RegExp(process.env.STORE_ONLY) : null;
const wanted = (name) => !only || only.test(name);

function ffmpegPath() {
  if (process.env.FFMPEG) return process.env.FFMPEG;
  return import('ffmpeg-static').then((m) => m.default);
}

const server = await preview({ preview: { port: 4180, strictPort: true, host: '127.0.0.1' } });
const base = 'http://127.0.0.1:4180/';
const channel = process.env.CAPTURE_BROWSER ?? (process.platform === 'win32' ? 'msedge' : 'chrome');
const browser = await chromium.launch({
  channel,
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

const errors = [];
async function open(query, viewport, dpr) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: dpr,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${query}: ${e.message}`));
  await page.goto(`${base}?${query}`);
  return { context, page };
}

try {
  for (const shot of SCREENSHOTS.filter((s) => wanted(s.name))) {
    const { context, page } = await open(shot.query, VIEWPORT, DPR);
    await page.waitForFunction(() => window.__echo?.done === true, undefined, {
      timeout: 240_000,
      polling: 100,
    });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${outDir}/${shot.name}.png` });
    console.log(`${shot.name}.png`);
    await context.close();
  }

  if (wanted(CLIP.name)) {
    const frames = `${outDir}/frames`;
    await rm(frames, { recursive: true, force: true });
    await mkdir(frames, { recursive: true });
    const { context, page } = await open(CLIP.query, CLIP.viewport, CLIP.dpr);
    await page.waitForFunction(() => window.__echo?.filming === true, undefined, {
      timeout: 240_000,
      polling: 100,
    });
    let n = 0;
    for (;;) {
      const state = await page.evaluate(() => window.__echo);
      await page.screenshot({ path: `${frames}/f${String(n).padStart(4, '0')}.png` });
      n++;
      if (state.done) break;
      const before = await page.evaluate(() => {
        window.__echoClock.allow = 1;
        return window.__echoClock.frames;
      });
      await page.waitForFunction((b) => window.__echoClock.frames > b, before, {
        timeout: 30_000,
        polling: 'raf',
      });
      // Let the frame reach the screen before the picture.
      await page.evaluate(() => new Promise((r) => window.requestAnimationFrame(() => r(null))));
    }
    await context.close();
    console.log(`${CLIP.name}: ${n} frames`);

    const ffmpeg = await ffmpegPath();
    const input = [
      '-y',
      '-loglevel',
      'error',
      '-framerate',
      String(CLIP.fps),
      '-i',
      `${frames}/f%04d.png`,
    ];
    execFileSync(ffmpeg, [
      ...input,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '18',
      '-movflags',
      '+faststart',
      `${outDir}/${CLIP.name}.mp4`,
    ]);
    execFileSync(ffmpeg, [
      ...input,
      '-vf',
      'fps=12,scale=270:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=bayer',
      `${outDir}/${CLIP.name}.gif`,
    ]);
    await rm(frames, { recursive: true, force: true });
    console.log(`${CLIP.name}.mp4, ${CLIP.name}.gif`);
  }
} finally {
  await browser.close();
  server.httpServer.close();
}

if (errors.length > 0) {
  console.error(`Errors in the page:\n${errors.join('\n')}`);
  process.exit(1);
}
