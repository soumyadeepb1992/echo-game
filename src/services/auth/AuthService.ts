/**
 * Authentication boundary (spec section 11).
 *
 * Phase 1 ships LocalAuthService (guest only). Phase 2 (milestone 9) adds a Supabase
 * implementation behind the `VITE_AUTH_BACKEND` flag. Game code depends only on this interface.
 */

export interface User {
  /** Guest UUID in Phase 1; the auth provider's user id once signed in. */
  readonly id: string;
  readonly username: string;
  readonly isGuest: boolean;
  /** Only set for signed-in accounts. */
  readonly email?: string;
  readonly createdAt: string; // ISO-8601
}

export interface AuthService {
  /** The current user: a guest profile or a signed-in account. Null before a username is chosen. */
  getCurrentUser(): Promise<User | null>;
  signInWithGoogle(): Promise<User>;
  /** Sends a magic link; the user finishes signing in via the deep link. */
  signInWithEmail(email: string): Promise<void>;
  signOut(): Promise<void>;
  /** Attaches the local guest profile and progress to the signed-in account (keeps the best per level). */
  linkGuestToAccount(): Promise<void>;
  /** Deletes the account and its server data (Google Play requirement). */
  deleteAccount(): Promise<void>;
}

/** Thrown by backends that do not support an operation yet (e.g. sign-in before milestone 9). */
export class AuthNotAvailableError extends Error {
  constructor(operation: string) {
    super(`${operation} is not available yet`);
    this.name = 'AuthNotAvailableError';
  }
}
