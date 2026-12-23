import type { LocalAuthService } from '../auth/LocalAuthService';
import type { ProfileService } from './ProfileService';
import { validateUsername, type UsernameValidation } from './username';

/** A name for players who skip choosing one, e.g. "Diver_4821" (spec 10). */
export function generateGuestName(random: () => number = Math.random): string {
  return `Diver_${1000 + Math.floor(random() * 9000)}`;
}

/** Phase 1 (spec 11): the username lives in the local guest profile. */
export class LocalProfileService implements ProfileService {
  constructor(private readonly auth: LocalAuthService) {}

  async getUsername(): Promise<string | null> {
    return (await this.auth.getCurrentUser())?.username ?? null;
  }

  async setUsername(username: string): Promise<UsernameValidation> {
    const v = validateUsername(username);
    if (v.ok) await this.auth.saveGuest(v.username);
    return v;
  }

  validateUsername(username: string): UsernameValidation {
    return validateUsername(username);
  }

  isUsernameAvailable(): Promise<boolean> {
    return Promise.resolve(true); // names are only unique per device until milestone 9
  }
}
