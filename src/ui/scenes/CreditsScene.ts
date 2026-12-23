import { COLORS } from '../../game/ui/theme';
import { appVersion } from '../../services/platform';
import { t } from '../strings';
import { UiScene } from '../UiScene';

/** Credits, licences and the privacy note (spec 10, item 10). */
export class CreditsScene extends UiScene {
  private version = '';

  constructor() {
    super('Credits');
  }

  protected build(): void {
    let y = this.title(t('credits.title')) + 20;
    const line = (key: Parameters<typeof t>[0], color: string = COLORS.textMid, gap = 44): void => {
      this.text(this.viewW / 2, y, t(key, { v: this.version }), 15, color);
      y += gap;
    };
    line('credits.made', COLORS.textBright);
    line('credits.code');
    line('credits.art', COLORS.textMid, 64);
    line('credits.privacy');
    line('credits.policy', COLORS.textDim, 64);
    const version = this.text(
      this.viewW / 2,
      y,
      t('credits.version', { v: '…' }),
      13,
      COLORS.textDim,
    );
    void appVersion().then((v) => {
      this.version = v;
      if (version.active) version.setText(t('credits.version', { v }));
    });
    this.stack(this.viewH - this.safe.bottom - 80, [
      { label: t('common.back'), action: () => this.back() },
    ]);
  }

  protected back(): void {
    this.go('Menu', { skipIntro: true });
  }
}
