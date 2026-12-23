import type { BotStep } from '../../sim/level';

/**
 * Capture mode for automated screenshots (spec 13.4, milestone 3 review). Only active on the web
 * build when the URL has `?bot`; the app never has URL parameters.
 *
 * The scene then runs on a virtual clock, so captures don't depend on how fast the machine draws:
 * it fast-forwards to a moment, plays `hold` frames at exactly 60 fps, and then stops.
 *
 * - `level=N` picks level N (1-based, default 1); `daily=YYYY-MM-DD` picks that day's Daily Dive.
 * - `bot` plays the level's bot route; `bot=caught` plays a route that walks into the Listener of
 *   level 3.
 * - `seed=x` fixes the seed.
 * - `at=tick:N`, `at=ping:N` (after the N-th ping), `at=throw:N` (after the N-th stone) or
 *   `at=status:caught` picks the moment.
 * - `hold=F` frames to play after the moment (default 0); `freeze` stops the simulation at the
 *   moment while the effects keep playing; `pause` opens the pause menu at the moment, `settings`
 *   the settings menu; `subs` shows subtitles; `film` waits after the moment for the script to
 *   grant each frame (`window.__echoClock.allow`), for gameplay clips (scripts/store.mjs).
 * - The page exposes `window.__echo`; `done` turns true once the picture is ready.
 */
export interface CaptureState {
  tick: number;
  frame: number;
  status: string;
  pings: number;
  done: boolean;
  renderer: string;
  walls: { pieces: number; runs: number };
  now: number;
  /** Film mode: the moment is reached and frames now wait for the script. */
  filming: boolean;
}

export type CaptureMoment =
  | { readonly kind: 'tick'; readonly value: number }
  | { readonly kind: 'ping'; readonly value: number }
  | { readonly kind: 'throw'; readonly value: number }
  | { readonly kind: 'status'; readonly value: string };

export interface CaptureConfig {
  /** Index into LEVELS. */
  readonly level: number;
  readonly route: 'level' | 'caught';
  readonly seed: string | null;
  readonly at: CaptureMoment | null;
  readonly hold: number;
  readonly freeze: boolean;
  readonly pause: boolean;
  /** Ticks per frame after the moment (`ms=50` → 3): fewer slow frames for long sequences. */
  readonly holdTicks: number;
  readonly settings: boolean;
  readonly subs: boolean;
  /** `look=future|classic` forces a visual style (default: future). */
  readonly look: 'classic' | 'future' | null;
  /** `film`: after the moment, one frame per picture the script asks for (`hold` frames). */
  readonly film: boolean;
  /** `daily=YYYY-MM-DD` plays that day's Daily Dive instead of a level. */
  readonly daily: string | null;
}

/** Ticks simulated per frame while fast-forwarding to the moment. */
export const CAPTURE_FAST_TICKS = 30;

/** Level 3 ("The Listener"): walks straight into the Listener's patrol. */
export const CAUGHT_LEVEL = 2;
export const CAUGHT_ROUTE: readonly BotStep[] = [
  { do: 'ping' },
  { do: 'goto', to: [3, 17], pace: 'walk' },
  { do: 'goto', to: [3, 14], pace: 'walk' },
  { do: 'ping', charge: 1 },
  { do: 'goto', to: [3, 12], pace: 'run' },
  { do: 'goto', to: [5, 11], pace: 'run' },
  { do: 'wait', ticks: 600 },
];

function parseMoment(raw: string | null): CaptureMoment | null {
  if (!raw) return null;
  const [kind, value = ''] = raw.split(':');
  if (kind === 'tick' || kind === 'ping' || kind === 'throw') return { kind, value: Number(value) };
  if (kind === 'status') return { kind, value };
  return null;
}

export function readCaptureConfig(): CaptureConfig | null {
  if (typeof window === 'undefined') return null;
  const q = new URLSearchParams(window.location.search);
  if (!q.has('bot')) return null;
  return {
    level: Math.max(0, Number(q.get('level') ?? 1) - 1),
    route: q.get('bot') === 'caught' ? 'caught' : 'level',
    seed: q.get('seed'),
    at: parseMoment(q.get('at')),
    hold: Number(q.get('hold') ?? 0),
    freeze: q.has('freeze'),
    pause: q.has('pause'),
    holdTicks: Math.max(1, Math.min(6, Math.round(Number(q.get('ms') ?? 1000 / 60) / (1000 / 60)))),
    settings: q.has('settings'),
    subs: q.has('subs'),
    look: q.get('look') === 'future' ? 'future' : q.get('look') === 'classic' ? 'classic' : null,
    film: q.has('film'),
    daily: /^\d{4}-\d{2}-\d{2}$/.test(q.get('daily') ?? '') ? q.get('daily') : null,
  };
}

/**
 * Capture of a menu screen: `?screen=menu&hold=50&ms=50` (plus flags such as `tapped`). `ms` is the
 * virtual frame length: longer frames reach a moment in fewer (slow, software-rendered) frames.
 */
export interface ScreenCapture {
  readonly screen: string;
  readonly hold: number;
  readonly frameMs: number;
  readonly flags: ReadonlySet<string>;
  /** Every query parameter (e.g. `zone=3` for the map). */
  readonly params: URLSearchParams;
}

export function readScreenCapture(): ScreenCapture | null {
  if (typeof window === 'undefined') return null;
  const q = new URLSearchParams(window.location.search);
  const screen = q.get('screen');
  if (!screen || q.has('bot')) return null;
  return {
    screen,
    hold: Number(q.get('hold') ?? 60),
    frameMs: Math.min(100, Math.max(1, Number(q.get('ms') ?? 1000 / 60))),
    flags: new Set(q.keys()),
    params: q,
  };
}

export function momentReached(
  at: CaptureMoment | null,
  sim: { tick: number; pingsUsed: number; stonesThrown: number; status: string },
): boolean {
  if (!at) return true;
  switch (at.kind) {
    case 'tick':
      return sim.tick >= at.value;
    case 'ping':
      return sim.pingsUsed >= at.value;
    case 'throw':
      return sim.stonesThrown >= at.value;
    case 'status':
      return sim.status === at.value;
  }
}

/**
 * The virtual clock: main.ts feeds Phaser `next` ms per frame instead of real time, and the
 * scene sets `next` for the following frame (long frames while fast-forwarding, 0 when done).
 */
export const captureClock = {
  next: 1000 / 60,
  /** Film mode: when gated, a frame runs only while `allow` > 0 (the script grants one per picture). */
  gated: false,
  allow: 0,
  /** Frames run so far (the film script waits for it to move). */
  frames: 0,
};

type LoopCallback = (time: number, delta: number) => void;

/**
 * Replace the game loop's real time with the virtual clock. The scene is created before Phaser
 * starts its loop (which installs the callback), so both the current callback and `start` are
 * wrapped. Safe to call again.
 */
export function useVirtualClock(loop: {
  callback: LoopCallback;
  start: (callback: LoopCallback) => void;
}): void {
  const tagged = loop as { __virtual?: boolean };
  if (tagged.__virtual) return;
  tagged.__virtual = true;
  let time = 0;
  const wrap =
    (real: LoopCallback): LoopCallback =>
    () => {
      if (captureClock.gated) {
        if (captureClock.allow <= 0) return;
        captureClock.allow--;
      }
      captureClock.frames++;
      const delta = captureClock.next;
      time += delta;
      real(time, delta);
    };
  loop.callback = wrap(loop.callback);
  const start = loop.start.bind(loop);
  loop.start = (callback) => start(wrap(callback));
}

export function publishCaptureState(state: CaptureState): void {
  const w = window as unknown as { __echo?: CaptureState; __echoClock?: typeof captureClock };
  w.__echo = state;
  w.__echoClock = captureClock;
}
