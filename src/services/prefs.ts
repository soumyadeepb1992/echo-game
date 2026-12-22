import { Preferences } from '@capacitor/preferences';

/**
 * Player settings (spec 10, item 8). Saved on the device with Capacitor Preferences (localStorage
 * on the web). The pause menu has sound, music and vibration toggles; the full settings screen
 * comes in milestone 6.
 */
export interface Settings {
  /** Sound effects. */
  sound: boolean;
  /** Music and cave ambience. */
  music: boolean;
  haptics: boolean;
  /** "Reduce flashing & motion" (spec 7): tones down shake, flashes, vignette pulses and split. */
  reduceMotion: boolean;
}

const KEY = 'echo.settings.v1';

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  sound: true,
  music: true,
  haptics: true,
  reduceMotion: false,
};

/** The live settings. Read anywhere; change them with `updateSettings`. */
export const prefs: Settings = { ...DEFAULT_SETTINGS };

/** Keeps only known keys with the right types, so an old or damaged save can't break the game. */
export function sanitizeSettings(raw: unknown): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS };
  if (raw && typeof raw === 'object') {
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
      const v = (raw as Record<string, unknown>)[key];
      if (typeof v === 'boolean') out[key] = v;
    }
  }
  return out;
}

export async function loadSettings(): Promise<Settings> {
  try {
    const { value } = await Preferences.get({ key: KEY });
    Object.assign(prefs, sanitizeSettings(value ? JSON.parse(value) : null));
  } catch {
    Object.assign(prefs, DEFAULT_SETTINGS);
  }
  return prefs;
}

const listeners = new Set<(s: Settings) => void>();

/** Called with the new settings whenever they change. Returns an unsubscribe function. */
export function onSettingsChange(fn: (s: Settings) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function updateSettings(change: Partial<Settings>): void {
  Object.assign(prefs, change);
  for (const fn of listeners) fn(prefs);
  void Preferences.set({ key: KEY, value: JSON.stringify(prefs) }).catch(() => undefined);
}
