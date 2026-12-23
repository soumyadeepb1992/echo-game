// Measures how loud each synthesised sound is, in full range and as a phone speaker plays it
// (everything below ~250 Hz removed). Renders offline in a headless browser, so nothing is heard.
// Fails (exit 1) if a sound is quieter on a phone speaker than its minimum, so a change can't make
// the game silent on phones again (the first cave drone was all below 110 Hz).
// Usage: node scripts/audio-levels.mjs
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({ server: { port: 5181, strictPort: true, host: '127.0.0.1' } });
await server.listen();
const channel = process.env.CAPTURE_BROWSER ?? (process.platform === 'win32' ? 'msedge' : 'chrome');
const browser = await chromium.launch({ channel, headless: true });
const page = await browser.newPage();
await page.goto('http://127.0.0.1:5181/');

const rows = await page.evaluate(async () => {
  const { AudioEngine } = await import('/src/services/audio.ts');
  const RATE = 48000;

  // 4th-order high-pass at 250 Hz (two RBJ biquads): a rough phone-speaker response.
  function highpass(x) {
    const f = 250;
    const w = (2 * Math.PI * f) / RATE;
    const q = Math.SQRT1_2;
    const a = Math.sin(w) / (2 * q);
    const c = Math.cos(w);
    const b0 = (1 + c) / 2,
      b1 = -(1 + c),
      b2 = (1 + c) / 2;
    const a0 = 1 + a,
      a1 = -2 * c,
      a2 = 1 - a;
    let y = x;
    for (let pass = 0; pass < 2; pass++) {
      const out = new Float32Array(y.length);
      let x1 = 0,
        x2 = 0,
        y1 = 0,
        y2 = 0;
      for (let i = 0; i < y.length; i++) {
        const v = (b0 * y[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
        x2 = x1;
        x1 = y[i];
        y2 = y1;
        y1 = v;
        out[i] = v;
      }
      y = out;
    }
    return y;
  }
  const db = (v) => (v <= 0 ? -120 : 20 * Math.log10(v));
  /** Loudest 100 ms window (RMS), or the RMS of a whole range for steady sounds. */
  function level(x, from, to, steady) {
    const a = Math.floor(from * RATE),
      b = Math.floor(to * RATE);
    if (steady) {
      let s = 0;
      for (let i = a; i < b; i++) s += x[i] * x[i];
      return db(Math.sqrt(s / (b - a)));
    }
    const win = RATE / 10;
    let best = 0;
    for (let i = a; i + win <= b; i += win / 4) {
      let s = 0;
      for (let j = i; j < i + win; j++) s += x[j] * x[j];
      best = Math.max(best, Math.sqrt(s / win));
    }
    return db(best);
  }

  async function measure(name, min, seconds, ambience, play, steady = false, from = 0) {
    const ctx = new OfflineAudioContext(2, RATE * seconds, RATE);
    const e = new AudioEngine();
    e.attachOffline(ctx, ambience);
    e.setListener(0, 0);
    play(e);
    const buf = await ctx.startRendering();
    const l = buf.getChannelData(0),
      r = buf.getChannelData(1);
    const mono = new Float32Array(l.length);
    for (let i = 0; i < l.length; i++) mono[i] = (l[i] + r[i]) / 2;
    return {
      name,
      min,
      full: level(mono, from, seconds, steady).toFixed(1),
      speaker: level(highpass(mono), from, seconds, steady).toFixed(1),
    };
  }

  return [
    await measure('ambience, calm', -40, 6, true, (e) => e.setTension(0), true, 2),
    await measure('ambience, hunted', -32, 6, true, (e) => e.setTension(1), true, 2),
    await measure('heartbeat 0.5', -34, 1, false, (e) => e.heartbeat(0.5)),
    await measure('heartbeat 1', -31, 1, false, (e) => e.heartbeat(1)),
    await measure('ping small', -27, 2, false, (e) => e.ping(0)),
    await measure('ping big', -24, 3, false, (e) => e.ping(1)),
    await measure('step sneak', -52, 0.5, false, (e) => e.playerStep('sneak')),
    await measure('step walk', -44, 0.5, false, (e) => e.playerStep('walk')),
    await measure('creature step, 2 tiles', -42, 0.5, false, (e) => e.creatureStep(2, 0, false)),
    await measure('creature step, 6 tiles', -55, 0.5, false, (e) => e.creatureStep(6, 0, false)),
    await measure('caught', -25, 1.5, false, (e) => e.caught()),
    await measure('step in water', -36, 0.5, false, (e) => e.playerStep('sneak', true)),
    await measure('stalker step, 2 tiles', -42, 0.5, false, (e) =>
      e.creatureStep(2, 0, false, 'stalker'),
    ),
    await measure('sleeper rushing, 2 tiles', -34, 0.5, false, (e) =>
      e.creatureStep(2, 0, true, 'sleeper'),
    ),
    await measure('sleeper breath, 3 tiles', -42, 2, false, (e) => e.sleeperBreath(3, 0)),
    await measure('sleeper wakes', -37, 1, false, (e) => e.sleeperWake(3, 0)),
    await measure('stone lands, 4 tiles', -35, 1, false, (e) => e.stoneLand(4, 0)),
    await measure('stone thrown', -42, 0.6, false, (e) => e.stoneThrow()),
    await measure('pickup stone', -40, 0.5, false, (e) => e.pickup('stone')),
    await measure('pickup key', -40, 0.6, false, (e) => e.pickup('key')),
    await measure('pickup firefly', -36, 0.8, false, (e) => e.pickup('firefly')),
    await measure('lever', -32, 1, false, (e) => e.lever(1, 0)),
    await measure('door opens', -35, 1.5, false, (e) => e.doorOpen(2, 0)),
    await measure('unlock', -39, 0.5, false, (e) => e.unlockDoor()),
    await measure('checkpoint', -31, 1.6, false, (e) => e.checkpoint()),
    await measure('fake ping, 5 tiles', -37, 1, false, (e) => e.fakePing(5, 0)),
    await measure('exit call, 4 tiles', -40, 1.6, false, (e) => e.exitCall(4, 0)),
    await measure('flood', -30, 2, false, (e) => e.setFlood(1), true, 1),
    await measure('firefly hum', -49, 2, false, (e) => e.setFireflyHum(1, 0), true, 1),
    await measure('star 1', -35, 1, false, (e) => e.star(0)),
    await measure('star 3', -35, 1, false, (e) => e.star(2)),
    await measure('exit hum', -45, 2, false, (e) => e.setExitHum(1, 0), true, 1),
    await measure('music, calm', -44, 14, false, (e) => e.previewMusic(14, 0), true, 3),
    await measure('music, hunted', -43, 8, false, (e) => e.previewMusic(8, 1), true, 2),
  ];
});

console.log(
  'dBFS (loudest 100 ms; ambience = average)  full range  phone speaker (>250 Hz)  minimum',
);
let failed = false;
for (const r of rows) {
  const low = Number(r.speaker) < r.min;
  failed ||= low;
  const cols = [r.full, r.speaker, String(r.min)].map((v) => v.padStart(8)).join('   ');
  console.log(`${r.name.padEnd(42)} ${cols}${low ? '  TOO QUIET' : ''}`);
}
await browser.close();
await server.close();
if (failed) process.exit(1);
