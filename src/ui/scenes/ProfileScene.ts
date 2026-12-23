import { COLORS } from '../../game/ui/theme';
import { LEVELS } from '../../levels';
import { meta, totalStars } from '../../services/meta';
import { t } from '../strings';
import { UiScene } from '../UiScene';

/** Username, stats and sign-in status (spec 10, item 9). */
export class ProfileScene extends UiScene {
  constructor() {
    super('Profile');
  }

  protected build(): void {
    let y = this.title(t('profile.title')) + 24;
    const name = meta.user?.username ?? null;
    this.text(
      this.viewW / 2,
      y,
      name ?? t('profile.noName'),
      28,
      name ? COLORS.textBright : COLORS.textDim,
    );
    y += 46;
    y = this.stack(y, [
      {
        label: t(name ? 'profile.change' : 'profile.choose'),
        action: () => this.go('Name', { from: 'Profile' }),
      },
    ]);
    y += 26;
    const ids = LEVELS.map((l) => l.data.id);
    const levels = meta.progress.levels;
    const cleared = ids.filter((id) => levels[id]).length;
    const flies = ids.reduce((s, id) => s + (levels[id]?.bestFireflies ?? 0), 0);
    for (const s of [
      t('profile.cleared', { n: cleared, total: ids.length }),
      t('profile.stars', { n: totalStars(ids), total: ids.length * 3 }),
      t('profile.fireflies', { n: flies }),
      t('profile.pings', { n: meta.progress.totalPings }),
    ]) {
      this.text(this.viewW / 2, y, s, 16, COLORS.textMid);
      y += 34;
    }
    y += 24;
    this.text(this.viewW / 2, y, t('profile.signIn'), 15, COLORS.textDim);
    this.text(this.viewW / 2, y + 26, t('profile.signInNote'), 13, COLORS.textDim);
    this.stack(this.viewH - this.safe.bottom - 80, [
      { label: t('common.back'), action: () => this.back() },
    ]);
  }

  protected back(): void {
    this.go('Menu', { skipIntro: true });
  }
}
