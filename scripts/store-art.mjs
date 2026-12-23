// Renders the Google Play icon and feature graphic from store/art/*.html into store/*.png
// (spec 13.4). Run locally once when the art changes and commit the PNGs (fonts differ between
// machines, so the pictures are made in one place): node scripts/store-art.mjs
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

const ART = [
  { page: 'store/art/icon.html', out: 'store/icon-512.png', width: 512, height: 512 },
  { page: 'store/art/feature.html', out: 'store/feature-1024x500.png', width: 1024, height: 500 },
];

const channel = process.env.CAPTURE_BROWSER ?? (process.platform === 'win32' ? 'msedge' : 'chrome');
const browser = await chromium.launch({ channel, headless: true });
try {
  for (const art of ART) {
    const page = await browser.newPage({
      viewport: { width: art.width, height: art.height },
      deviceScaleFactor: 1,
    });
    await page.goto(pathToFileURL(resolve(art.page)).href);
    await page.waitForTimeout(300);
    await page.screenshot({ path: art.out, omitBackground: false });
    console.log(`${art.out}: ${art.width} × ${art.height}`);
    await page.close();
  }
} finally {
  await browser.close();
}
