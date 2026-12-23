import { Preferences } from '@capacitor/preferences';

/**
 * Where the player is in the levels (milestone 4): the first launch goes straight into level 1
 * (spec 10), later launches continue the level last played. Milestone 6 folds this into the
 * ProgressStore with stars and best results.
 */
export interface Campaign {
  /** Index of the furthest level unlocked (0 = only level 1). */
  unlocked: number;
  /** Index of the level last played. */
  current: number;
}

/** Test builds open every level (see `isTestBuild`); the save itself is unchanged. */
export const campaignOptions = { allLevelsOpen: false };

/** How many levels can be chosen. */
export function levelsOpen(levelCount: number): number {
  return campaignOptions.allLevelsOpen ? levelCount : Math.min(levelCount, campaign.unlocked + 1);
}

const KEY = 'echo.campaign.v1';

export const campaign: Campaign = { unlocked: 0, current: 0 };

/** Keeps a saved campaign inside the levels that exist. */
export function sanitizeCampaign(raw: unknown, levelCount: number): Campaign {
  const max = Math.max(0, levelCount - 1);
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const int = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) ? v : 0);
  const unlocked = Math.min(max, Math.max(0, int(o.unlocked)));
  const current = Math.min(unlocked, Math.max(0, int(o.current)));
  return { unlocked, current };
}

export async function loadCampaign(levelCount: number): Promise<Campaign> {
  try {
    const { value } = await Preferences.get({ key: KEY });
    Object.assign(campaign, sanitizeCampaign(value ? JSON.parse(value) : null, levelCount));
  } catch {
    Object.assign(campaign, { unlocked: 0, current: 0 });
  }
  return campaign;
}

function save(): void {
  void Preferences.set({ key: KEY, value: JSON.stringify(campaign) }).catch(() => undefined);
}

/** The player started a level. */
export function playLevel(index: number): void {
  campaign.current = campaignOptions.allLevelsOpen ? index : Math.min(index, campaign.unlocked);
  save();
}

/** The player escaped from a level: the next one unlocks. */
export function completeLevel(index: number, levelCount: number): void {
  campaign.unlocked = Math.min(levelCount - 1, Math.max(campaign.unlocked, index + 1));
  save();
}
