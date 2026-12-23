import { COLORS } from '../../game/ui/theme';
import { meta, saveUsername } from '../../services/meta';
import { generateGuestName } from '../../services/profile/LocalProfileService';
import { validateUsername, USERNAME_MAX_LENGTH } from '../../services/profile/username';
import { t } from '../strings';
import { UiScene } from '../UiScene';

export interface NameSceneData {
  /** 'Game': shown over the level after the first escape; 'Profile': changing the name. */
  readonly from?: 'Game' | 'Profile';
}

/** Event on game.events when the name screen over a level closes. */
export const NAME_DONE = 'echo-name-done';

/**
 * Choose your username (spec 10, 11): after level 1 on first launch, or from Profile. Skippable:
 * skipping keeps a generated name such as Diver_4821. Uses a real text box so the phone keyboard,
 * autocorrect off and paste all work.
 */
export class NameScene extends UiScene {
  private from: 'Game' | 'Profile' = 'Profile';
  private field: HTMLInputElement | null = null;
  private error: Phaser.GameObjects.Text | null = null;
  private done = false;

  constructor() {
    super('Name');
  }

  init(data: NameSceneData): void {
    this.from = data.from ?? 'Profile';
    this.restartOnResize = false;
    this.done = false;
  }

  protected override prepare(): void {
    // Over a level, hide it.
    this.add.rectangle(0, 0, this.viewW, this.viewH, COLORS.black, 0.94).setOrigin(0);
  }

  protected build(): void {
    const top = this.safe.top + Math.min(120, this.viewH * 0.12);
    this.text(this.viewW / 2, top, t('name.title'), 26);
    this.text(this.viewW / 2, top + 38, t('name.lead'), 15, COLORS.textMid);
    const inputY = top + 96;
    this.makeInput(inputY, meta.user?.username ?? '');
    this.text(this.viewW / 2, inputY + 44, t('name.rules'), 13, COLORS.textDim);
    this.error = this.text(this.viewW / 2, inputY + 70, '', 14, '#ff6f86');
    const w = Math.min(300, this.viewW - 48);
    const y = inputY + 118;
    this.buttons.add({
      x: this.viewW / 2,
      y,
      w,
      h: 50,
      label: t('name.save'),
      style: 'primary',
      action: () => void this.save(this.field?.value ?? ''),
    });
    this.buttons.add({
      x: this.viewW / 2,
      y: y + 60,
      w,
      h: 50,
      label: t('name.random'),
      action: () => {
        if (this.field) this.field.value = generateGuestName();
        this.error?.setText('');
      },
    });
    this.buttons.add({
      x: this.viewW / 2,
      y: y + 120,
      w,
      h: 50,
      label: this.from === 'Game' ? t('name.skip') : t('common.back'),
      style: 'ghost',
      action: () => this.back(),
    });
  }

  private makeInput(y: number, value: string): void {
    this.field?.remove();
    const el = document.createElement('input');
    el.type = 'text';
    el.value = value;
    el.maxLength = USERNAME_MAX_LENGTH;
    el.placeholder = t('name.placeholder');
    el.autocomplete = 'off';
    el.spellcheck = false;
    el.setAttribute('autocapitalize', 'off');
    el.setAttribute('autocorrect', 'off');
    el.setAttribute('enterkeyhint', 'done');
    el.setAttribute('aria-label', t('name.placeholder'));
    const w = Math.min(300, this.viewW - 48);
    el.style.cssText = [
      'position:fixed',
      `top:${y - 24}px`,
      `left:calc(50% - ${w / 2}px)`,
      `width:${w}px`,
      'height:48px',
      'box-sizing:border-box',
      'padding:0 14px',
      'background:#041214',
      'border:1.5px solid #2de2e6',
      'border-radius:0',
      'color:#e8f6f7',
      'font:18px system-ui,-apple-system,Roboto,sans-serif',
      'text-align:center',
      'outline:none',
      'z-index:10',
    ].join(';');
    el.addEventListener('input', () => this.error?.setText(''));
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') void this.save(el.value);
      e.stopPropagation();
    });
    document.body.appendChild(el);
    this.field = el;
  }

  private async save(raw: string): Promise<void> {
    if (this.done) return;
    const v = validateUsername(raw);
    if (!v.ok) {
      this.error?.setText(t(`name.error.${v.error}`));
      return;
    }
    this.field?.blur();
    await saveUsername(v.username);
    this.finish();
  }

  private finish(): void {
    if (this.done) return;
    this.done = true;
    this.field?.remove();
    this.field = null;
    if (this.from === 'Game') {
      this.game.events.emit(NAME_DONE);
      this.scene.stop();
    } else {
      this.go('Profile');
    }
  }

  protected back(): void {
    if (this.from === 'Game') {
      // Skipping keeps a generated name (spec 10), so the result card has one.
      void (meta.user ? Promise.resolve() : saveUsername(generateGuestName())).then(() =>
        this.finish(),
      );
    } else {
      this.finish();
    }
  }

  protected override cleanup(): void {
    this.field?.remove();
    this.field = null;
  }
}
