import type { UsernameValidation } from './username';

/**
 * Username / profile boundary (spec section 11).
 * Phase 1: stored locally. Phase 2: usernames become globally unique, checked on the server.
 */
export interface ProfileService {
  getUsername(): Promise<string | null>;
  /** Validates (locally, and on the server in Phase 2) and stores the username. */
  setUsername(username: string): Promise<UsernameValidation>;
  /** Local rules only; fast enough to call on every keystroke. */
  validateUsername(username: string): UsernameValidation;
  /** Phase 2 only: server-side, case-insensitive uniqueness. Phase 1 always resolves true. */
  isUsernameAvailable(username: string): Promise<boolean>;
}
