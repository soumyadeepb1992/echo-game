import { applyRow, settingRows } from '../settingsRows';
import { t } from '../strings';
import { UiScene } from '../UiScene';

/** Settings from the main menu (spec 10, item 8). */
export class SettingsScene extends UiScene {
  constructor() {
    super('Settings');
  }

  protected build(): void {
    let y = this.title(t('settings.title'));
    const rows = settingRows(true).map((row) => ({
      label: row.label,
      action: () => {
        applyRow(row);
        this.rebuild();
      },
    }));
    // Eleven rows: slightly shorter buttons so everything fits a phone screen.
    const avail = this.viewH - this.safe.bottom - 16 - y;
    const h = Math.max(44, Math.min(50, Math.floor(avail / 12) - 6));
    y = this.stack(y, rows, h, 6);
    this.text(this.viewW / 2, y + h / 2 - 6, t('settings.language'), 14, '#5a7a80');
    this.stack(
      y + h - 4,
      [
        { label: t('settings.diagnostics'), action: () => this.go('Diagnostics') },
        { label: t('common.back'), action: () => this.back() },
      ],
      h,
      6,
    );
  }

  protected back(): void {
    this.go('Menu', { skipIntro: true });
  }
}
