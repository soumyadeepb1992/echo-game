import { Preferences } from '@capacitor/preferences';

/**
 * Player settings (spec 10, item 8). Saved on the device with Capacitor Preferences (localStorage
 * on the web). Changed from Settings in the pause menu (milestone 5); the main-menu settings screen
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
  /** Arcs at the screen edge pointing at off-screen sounds (spec 9). On by default. */
  cues: boolean;
  /** Captions for key sounds, e.g. "[growl, left]" (spec 9). */
  subtitles: boolean;
  /** Text size: 1, 1.15 or 1.3 (spec 9). */
  textScale: number;
  /** Left-handed mode: the sonar and stone buttons move to the bottom left (spec 10). */
  leftHanded: boolean;
  /** Battery saver: cap the frame rate at 60 fps instead of the screen's 120 Hz (spec 10). */
  fps60: boolean;
}

export const TEXT_SCALES: readonly number[] = [1, 1.15, 1.3];

const KEY = 'echo.settings.v1';

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  sound: true,
  music: true,
  haptics: true,
  reduceMotion: false,
  cues: true,
  subtitles: false,
  textScale: 1,
  leftHanded: false,
  fps60: false,
};

/** The live settings. Read anywhere; change them with `updateSettings`. */
export const prefs: Settings = { ...DEFAULT_SETTINGS };

/** Keeps only known keys with the right types, so an old or damaged save can't break the game. */
export function sanitizeSettings(raw: unknown): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS };
  if (raw && typeof raw === 'object') {
    const r = raw as Record<string, unknown>;
    for (const key of [
      'sound',
      'music',
      'haptics',
      'reduceMotion',
      'cues',
      'subtitles',
      'leftHanded',
      'fps60',
    ] as const) {
      const v = r[key];
      if (typeof v === 'boolean') out[key] = v;
    }
    if (typeof r.textScale === 'number' && TEXT_SCALES.includes(r.textScale))
      out.textScale = r.textScale;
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
