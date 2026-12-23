import { readJson, type KeyValueStore } from '../storage';
import { AuthNotAvailableError, type AuthService, type User } from './AuthService';

/** Where the guest profile is saved. */
export const PROFILE_KEY = 'echo.profile.v1';

/** A new random id (RFC 4122 v4), for the guest profile. */
export function newGuestId(random: () => number = Math.random): string {
  if (random === Math.random && typeof crypto !== 'undefined' && 'randomUUID' in crypto)
    return crypto.randomUUID();
  const hex = (n: number): string =>
    Array.from({ length: n }, () => Math.floor(random() * 16).toString(16)).join('');
  const variant = (Math.floor(random() * 4) + 8).toString(16);
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${variant}${hex(3)}-${hex(12)}`;
}

/** Checks a saved guest profile; anything malformed counts as no profile. */
export function sanitizeUser(raw: unknown): User | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== 'string' || typeof o.username !== 'string') return null;
  return {
    id: o.id,
    username: o.username,
    isGuest: true,
    createdAt: typeof o.createdAt === 'string' ? o.createdAt : new Date(0).toISOString(),
  };
}

/**
 * Phase 1 (spec 11): a guest profile saved on the device. Sign-in arrives in milestone 9 with a
 * Supabase implementation behind `VITE_AUTH_BACKEND`.
 */
export class LocalAuthService implements AuthService {
  constructor(private readonly store: KeyValueStore) {}

  async getCurrentUser(): Promise<User | null> {
    return sanitizeUser(await readJson(this.store, PROFILE_KEY));
  }

  /** Creates the guest profile, or renames it. */
  async saveGuest(username: string, now = new Date()): Promise<User> {
    const existing = await this.getCurrentUser();
    const user: User = existing
      ? { ...existing, username }
      : { id: newGuestId(), username, isGuest: true, createdAt: now.toISOString() };
    await this.store.set(PROFILE_KEY, JSON.stringify(user));
    return user;
  }

  signInWithGoogle(): Promise<User> {
    return Promise.reject(new AuthNotAvailableError('Google sign-in'));
  }

  signInWithEmail(): Promise<void> {
    return Promise.reject(new AuthNotAvailableError('Email sign-in'));
  }

  signOut(): Promise<void> {
    return Promise.resolve(); // a guest is never signed in
  }

  linkGuestToAccount(): Promise<void> {
    return Promise.reject(new AuthNotAvailableError('Linking a guest profile'));
  }

  deleteAccount(): Promise<void> {
    return Promise.reject(new AuthNotAvailableError('Account deletion'));
  }
}
