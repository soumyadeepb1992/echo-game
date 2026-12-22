/**
 * Username rules (spec section 11, Phase 1):
 * 3–16 characters, letters / numbers / underscore, a basic profanity blocklist, reserved names blocked.
 * Pure functions so they run in tests and, later, mirror the server-side check.
 */

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 16;

export type UsernameError =
  'empty' | 'too_short' | 'too_long' | 'invalid_chars' | 'reserved' | 'blocked';

export type UsernameValidation =
  | { readonly ok: true; readonly username: string }
  | { readonly ok: false; readonly error: UsernameError };

const ALLOWED = /^[A-Za-z0-9_]+$/;

/** Exact names nobody may take (compared after normalisation). */
const RESERVED = new Set([
  'admin',
  'administrator',
  'moderator',
  'mod',
  'staff',
  'support',
  'system',
  'root',
  'echo',
  'echogame',
  'official',
  'developer',
  'dev',
  'guest',
  'player',
  'anonymous',
  'null',
  'undefined',
  'nan',
  'none',
  'unknown',
  'everyone',
  'here',
  'google',
  'android',
  'supabase',
]);

/**
 * Basic blocklist of offensive roots, matched as substrings of the normalised name.
 * Deliberately short and only clear-cut terms, to limit false positives ("Scunthorpe problem").
 */
const BLOCKED_SUBSTRINGS = [
  'fuck',
  'shit',
  'cunt',
  'bitch',
  'whore',
  'slut',
  'nigger',
  'nigga',
  'faggot',
  'retard',
  'rapist',
  'nazi',
  'hitler',
  'pedophile',
  'porn',
  'pussy',
  'penis',
  'vagina',
  'asshole',
  'bastard',
  'wank',
  'twat',
  'kike',
  'chink',
];

const LEET: Readonly<Record<string, string>> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '8': 'b',
  '9': 'g',
};

/** Lower-case, strip underscores and undo common digit substitutions, for comparisons only. */
export function normalizeUsername(name: string): string {
  return name
    .toLowerCase()
    .replace(/_/g, '')
    .replace(/[0-9]/g, (d) => LEET[d] ?? d);
}

export function validateUsername(input: string): UsernameValidation {
  const username = input.trim();
  if (username.length === 0) return { ok: false, error: 'empty' };
  if (username.length < USERNAME_MIN_LENGTH) return { ok: false, error: 'too_short' };
  if (username.length > USERNAME_MAX_LENGTH) return { ok: false, error: 'too_long' };
  if (!ALLOWED.test(username)) return { ok: false, error: 'invalid_chars' };

  const lower = username.toLowerCase();
  const normalized = normalizeUsername(username);
  const lettersOnly = lower.replace(/[^a-z]/g, '');
  if (RESERVED.has(lower) || RESERVED.has(normalized) || RESERVED.has(lettersOnly)) {
    return { ok: false, error: 'reserved' };
  }
  if (BLOCKED_SUBSTRINGS.some((word) => normalized.includes(word) || lower.includes(word))) {
    return { ok: false, error: 'blocked' };
  }
  return { ok: true, username };
}

/** Case-insensitive key used for uniqueness (mirrors the `citext` column planned for Phase 2). */
export function usernameKey(username: string): string {
  return username.trim().toLowerCase();
}
