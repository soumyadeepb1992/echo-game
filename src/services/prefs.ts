/**
 * Player preferences. Milestone 6 adds the settings screen and saves these with
 * Capacitor Preferences; until then they are defaults the game reads at run time.
 */
export const prefs = {
  sound: true,
  haptics: true,
  /** "Reduce flashing & motion" (spec 7): tones down shake, flashes, vignette pulses and split. */
  reduceMotion: false,
};
