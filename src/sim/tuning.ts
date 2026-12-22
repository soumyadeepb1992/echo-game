/**
 * Gameplay tuning (spec 3–5). Distances in tiles, speeds in tiles per second, times in ticks
 * (60 per second). Tune in playtesting; bot-route tests catch levels that a change breaks.
 */
export const TUNING = {
  player: {
    radius: 0.28,
    /** Joystick magnitude below this = standing still. */
    deadZone: 0.15,
    /** Below this = sneak; above runMin = run; in between = walk (spec 3.4). */
    sneakMax: 0.5,
    runMin: 0.8,
    speed: { sneak: 1.5, walk: 2.7, run: 4.3 },
    /** Distance between footsteps. */
    stride: 0.65,
  },
  noise: {
    step: { sneak: 0.5, walk: 1.5, run: 3.5 },
    /** Any step in water splashes at least this loud (spec 5). */
    splash: 3,
    pingSmall: 4,
    pingBig: 8,
    stone: 6,
    lever: 6,
    unlock: 1.5,
  },
  pulse: {
    revealSmall: 5,
    revealBig: 9,
    /** Speed of the expanding ring. */
    ringSpeed: 12,
    cooldownTicks: 36, // 0.6 s
  },
  stone: {
    maxCarried: 3,
    /** Furthest throw, and how far a quick tap throws. */
    maxRange: 7,
    speed: 11,
    /** The landing lights up the walls this close (spec 5). */
    reveal: 2.5,
    cooldownTicks: 30,
  },
  /** How close the player must come to pick up, pull or open something. */
  touch: 0.6,
  /** The Stalker forgets trail points older than this. */
  trailTicks: 20 * 60,
  creatures: {
    radius: 0.32,
    searchTicks: 240, // 4 s
    searchRadius: 2,
    listener: {
      patrolSpeed: 1.2,
      /** Slower than a running player (4.3): you can outrun a Listener in a straight line (spec 4). */
      chaseSpeed: 3.4,
      searchSpeed: 0.9,
      stride: 0.8,
    },
    sleeper: {
      patrolSpeed: 0,
      /** Faster than a running player: you can't outrun a Sleeper's rush (spec 4). */
      chaseSpeed: 5,
      searchSpeed: 1,
      stride: 0.9,
      breathTicks: 170,
    },
    stalker: {
      patrolSpeed: 1,
      chaseSpeed: 2,
      /** Slower than walking, faster than sneaking. */
      trackSpeed: 2,
      searchSpeed: 0.9,
      stride: 0.6,
    },
    mimic: {
      patrolSpeed: 1.1,
      chaseSpeed: 3.2,
      searchSpeed: 0.9,
      stride: 0.8,
      fakePingMin: 6 * 60,
      fakePingMax: 9 * 60,
      callTicks: 144, // the exit's rhythm, 2.4 s
      /** A fake ping lights walls this far, shifted by up to `fakeShift` tiles. */
      fakeReveal: 6,
      fakeShift: 2,
    },
  },
  exitRadius: 0.45,
  /** After a restart the flood starts this many rows below the checkpoint (if that's closer). */
  floodRestartGap: 7,
} as const;
