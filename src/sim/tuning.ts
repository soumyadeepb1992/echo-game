/**
 * Gameplay tuning (spec 3–4). Distances in tiles, speeds in tiles per second, times in ticks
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
    pingSmall: 4,
    pingBig: 8,
  },
  pulse: {
    revealSmall: 5,
    revealBig: 9,
    /** Speed of the expanding ring. */
    ringSpeed: 12,
    cooldownTicks: 36, // 0.6 s
  },
  listener: {
    radius: 0.32,
    patrolSpeed: 1.2,
    /** Slower than a running player (4.3): you can outrun a Listener in a straight line (spec 4). */
    chaseSpeed: 3.4,
    searchSpeed: 0.9,
    searchTicks: 240, // 4 s
    searchRadius: 2,
    stride: 0.8,
  },
  exitRadius: 0.45,
} as const;
