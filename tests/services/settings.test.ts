import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../src/services/prefs';

describe('settings', () => {
  it('fills in defaults for a missing or broken save', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings('nonsense')).toEqual(DEFAULT_SETTINGS);
  });

  it('accepts only the offered text sizes', () => {
    expect(sanitizeSettings({ textScale: 1.3 }).textScale).toBe(1.3);
    expect(sanitizeSettings({ textScale: 4 }).textScale).toBe(1);
  });

  it('keeps saved choices and ignores unknown or wrongly typed values', () => {
    expect(sanitizeSettings({ music: false, sound: 'no', extra: 1 })).toEqual({
      ...DEFAULT_SETTINGS,
      music: false,
    });
  });
});

import {
  campaign,
  campaignOptions,
  levelsOpen,
  sanitizeCampaign,
} from '../../src/services/campaign';

describe('campaign save', () => {
  it('starts at level 1 with nothing saved', () => {
    expect(sanitizeCampaign(null, 5)).toEqual({ unlocked: 0, current: 0 });
  });

  it('keeps a save inside the levels that exist', () => {
    expect(sanitizeCampaign({ unlocked: 9, current: 7 }, 5)).toEqual({ unlocked: 4, current: 4 });
    expect(sanitizeCampaign({ unlocked: 2, current: 3 }, 5)).toEqual({ unlocked: 2, current: 2 });
    expect(sanitizeCampaign({ unlocked: -1, current: 'x' }, 5)).toEqual({
      unlocked: 0,
      current: 0,
    });
  });
});

describe('levels open', () => {
  it('are the unlocked ones, or all of them in a test build', () => {
    Object.assign(campaign, { unlocked: 1, current: 0 });
    expect(levelsOpen(5)).toBe(2);
    campaignOptions.allLevelsOpen = true;
    expect(levelsOpen(5)).toBe(5);
    campaignOptions.allLevelsOpen = false;
  });
});
