import { describe, expect, it } from 'vitest';
import {
  normalizeUsername,
  usernameKey,
  validateUsername,
} from '../../src/services/profile/username';

const errorOf = (name: string) => {
  const r = validateUsername(name);
  return r.ok ? null : r.error;
};

describe('validateUsername', () => {
  it.each(['Sam', 'night_owl', 'Echo_Diver_2026', 'abc', 'A1B2C3D4E5F6G7H8'])('accepts %s', (n) => {
    expect(validateUsername(n)).toEqual({ ok: true, username: n });
  });

  it('trims surrounding whitespace', () => {
    expect(validateUsername('  bat_ears  ')).toEqual({ ok: true, username: 'bat_ears' });
  });

  it('enforces length 3–16', () => {
    expect(errorOf('')).toBe('empty');
    expect(errorOf('   ')).toBe('empty');
    expect(errorOf('ab')).toBe('too_short');
    expect(errorOf('a'.repeat(17))).toBe('too_long');
    expect(errorOf('a'.repeat(16))).toBeNull();
  });

  it.each(['has space', 'dash-name', 'émile', 'emoji🙂', 'dot.name', 'semi;colon'])(
    'rejects invalid characters: %s',
    (n) => {
      expect(errorOf(n)).toBe('invalid_chars');
    },
  );

  it.each(['admin', 'ADMIN', 'Adm1n', 'ad_min', 'echo', 'Echo', 'guest', 'null', 'system'])(
    'blocks reserved name %s',
    (n) => {
      expect(errorOf(n)).toBe('reserved');
    },
  );

  it.each(['shithead', 'SH1T_lord', 'xxFuCkxx', 'b1tch'])('blocks profanity: %s', (n) => {
    expect(errorOf(n)).toBe('blocked');
  });

  it.each(['peacock', 'Dickens_fan', 'classic', 'torpedo', 'spicy', 'Hancock'])(
    'allows ordinary words that contain short roots: %s',
    (n) => {
      expect(errorOf(n)).toBeNull();
    },
  );

  it('documents a known false positive of substring matching', () => {
    // Accepted for Phase 1; Phase 2 can add an allowlist on the server.
    expect(errorOf('Scunthorpe')).toBe('blocked');
  });
});

describe('normalizeUsername / usernameKey', () => {
  it('normalises case, underscores and leetspeak', () => {
    expect(normalizeUsername('H3ll0_W0rld')).toBe('helloworld');
  });

  it('uses a case-insensitive key for uniqueness', () => {
    expect(usernameKey('NightOwl')).toBe(usernameKey(' nightowl '));
  });
});
