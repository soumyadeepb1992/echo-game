import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../src/services/prefs';

describe('settings', () => {
  it('fills in defaults for a missing or broken save', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings('nonsense')).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps saved choices and ignores unknown or wrongly typed values', () => {
    expect(sanitizeSettings({ music: false, sound: 'no', extra: 1 })).toEqual({
      ...DEFAULT_SETTINGS,
      music: false,
    });
  });
});
