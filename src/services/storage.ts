import { Preferences } from '@capacitor/preferences';

/**
 * Small key-value storage boundary for saved data (profile, progress). On the phone it is
 * Capacitor Preferences (Android SharedPreferences); tests use the in-memory store.
 */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export const preferencesStore: KeyValueStore = {
  async get(key) {
    try {
      return (await Preferences.get({ key })).value;
    } catch {
      return null;
    }
  },
  async set(key, value) {
    try {
      await Preferences.set({ key, value });
    } catch {
      // Storage unavailable (private browsing): progress lasts for this session only.
    }
  },
  async remove(key) {
    try {
      await Preferences.remove({ key });
    } catch {
      // see set()
    }
  },
};

export function memoryStore(initial: Record<string, string> = {}): KeyValueStore {
  const data = new Map(Object.entries(initial));
  return {
    get: (key) => Promise.resolve(data.get(key) ?? null),
    set: (key, value) => {
      data.set(key, value);
      return Promise.resolve();
    },
    remove: (key) => {
      data.delete(key);
      return Promise.resolve();
    },
  };
}

/** Reads a JSON value, or null if it is missing or unreadable. */
export async function readJson(store: KeyValueStore, key: string): Promise<unknown> {
  const raw = await store.get(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}
