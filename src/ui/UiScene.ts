import Phaser from 'phaser';
import {
  captureClock,
  publishCaptureState,
  readScreenCapture,
  useVirtualClock,
  type ScreenCapture,
} from '../game/debug/capture';
import { Dialog, type DialogButton } from '../game/ui/Dialog';
import { COLORS, FONT } from '../game/ui/theme';
import { readSafeArea, type SafeArea } from '../game/viewport';
import { audio } from '../services/audio';
import { haptics, listenToLifecycle } from '../services/platform';
import { prefs } from '../services/prefs';
import { Buttons } from './Buttons';

const FADE_MS = 220;

/**
 * Base for the menu screens (spec 10): camera zoom for high-DPI, safe areas, buttons, a modal
 * dialog, the Android back button (one screen back), app pause/resume and capture mode.
 */
export abstract class UiScene extends Phaser.Scene {
  protected rs = 1;
  protected viewW = 0;
  protected viewH = 0;
  protected safe: SafeArea = { top: 0, right: 0, bottom: 0, left: 0 };
  protected now = 0;
  protected ui!: Phaser.GameObjects.Container;
  protected buttons!: Buttons;
  protected dialog: Dialog | null = null;
  protected capture: ScreenCapture | null = null;
  private captureFrame = 0;
  /** Screens with a text box set this false: the phone keyboard resizes the page. */
  protected restartOnResize = true;
  private leaving = false;
  private fadeAt = 0;

  /** Draws the screen. Called from create() and again when the screen is rebuilt. */
  protected abstract build(): void;

  /** The Android back button and Esc. */
  protected abstract back(): void;

  /** Per-frame animation (optional). */
  protected tick(_now: number, _delta: number): void {}

  create(): void {
    this.rs = (this.registry.get('renderScale') as number | undefined) ?? 1;
    this.viewW = this.scale.width / this.rs;
    this.viewH = this.scale.height / this.rs;
    this.safe = readSafeArea();
    this.now = this.time.now;
    this.leaving = false;
    this.dialog = null;
    this.fadeAt = this.now;
    this.cameras.main.setOrigin(0, 0).setZoom(this.rs).setBackgroundColor(COLORS.black);
    this.capture = readScreenCapture();
    this.captureFrame = 0;
    if (this.capture) {
      useVirtualClock(this.game.loop);
      captureClock.next = this.capture.frameMs;
      haptics.enabled = false;
    }
    this.prepare();
    this.ui = this.add.container(0, 0).setDepth(20);
    this.buttons = new Buttons(this, this.ui, this.rs, prefs.textScale);
    this.build();

    this.input.on(Phaser.Input.Events.POINTER_DOWN, (p: Phaser.Input.Pointer) => {
      audio.unlock();
      const x = p.x / this.rs;
      const y = p.y / this.rs;
      if (this.dialog) this.dialog.press(x, y);
      else if (!this.buttonsLive() || !this.buttons.press(x, y)) this.onTap(x, y);
    });
    const up = (p: Phaser.Input.Pointer): void => {
      const x = p.x / this.rs;
      const y = p.y / this.rs;
      if (this.dialog) this.dialog.release(x, y);
      else this.buttons.release(x, y);
    };
    this.input.on(Phaser.Input.Events.POINTER_UP, up);
    this.input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, up);
    this.input.keyboard?.on('keydown-ESC', () => this.onBack());
    this.input.keyboard?.on('keydown', () => audio.unlock());

    const unlisten = listenToLifecycle({
      onPause: () => audio.suspend(),
      onResume: () => audio.resume(),
      onBack: () => this.onBack(),
    });
    const onResize = (): void => {
      if (this.restartOnResize) this.scene.restart(this.restartData());
    };
    this.scale.on(Phaser.Scale.Events.RESIZE, onResize);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      unlisten();
      this.scale.off(Phaser.Scale.Events.RESIZE, onResize);
      this.cleanup();
    });
  }

  /** Builds anything that sits under the UI layer (backgrounds). */
  protected prepare(): void {}

  /** Data for a restart after a resize. */
  protected restartData(): object {
    return {};
  }

  /** Tear-down for DOM elements and the like. */
  protected cleanup(): void {}

  /** False while the buttons are hidden (the start screen before its first tap). */
  protected buttonsLive(): boolean {
    return true;
  }

  /** A tap that hit no button. */
  protected onTap(_x: number, _y: number): void {}

  private onBack(): void {
    if (this.leaving) return;
    if (this.dialog) {
      this.closeDialog();
      return;
    }
    this.back();
  }

  override update(time: number, delta: number): void {
    if (this.capture) {
      const done = this.captureFrame >= this.capture.hold;
      publishCaptureState({
        tick: this.captureFrame,
        frame: this.captureFrame,
        status: this.scene.key,
        pings: 0,
        done,
        renderer: this.renderer.type === Phaser.WEBGL ? 'webgl' : 'canvas',
        walls: { pieces: 0, runs: 0 },
        now: time,
        filming: false,
      });
      if (done) {
        captureClock.next = 0;
        return;
      }
      this.captureFrame++;
    }
    this.now = time;
    // Fade in from black when the screen opens.
    const k = Math.min(1, (time - this.fadeAt) / FADE_MS);
    this.ui.setAlpha(this.leaving ? 1 - k : k);
    this.tick(time, delta);
  }

  /** Goes to another scene with a short fade. */
  protected go(key: string, data?: object): void {
    if (this.leaving) return;
    this.leaving = true;
    this.fadeAt = this.now;
    this.time.delayedCall(FADE_MS, () => this.scene.start(key, data));
  }

  /** Rebuilds the screen in place (after a setting changes). */
  protected rebuild(): void {
    this.closeDialog();
    this.buttons.clear();
    this.ui.removeAll(true);
    this.buttons = new Buttons(this, this.ui, this.rs, prefs.textScale);
    this.build();
  }

  protected text(
    x: number,
    y: number,
    value: string,
    size: number,
    color: string = COLORS.textBright,
    originX = 0.5,
  ): Phaser.GameObjects.Text {
    const t = this.add
      .text(x, y, value, {
        fontFamily: FONT,
        fontSize: `${Math.round(size * prefs.textScale)}px`,
        color,
        resolution: this.rs,
        align: originX === 0.5 ? 'center' : 'left',
        wordWrap: { width: this.viewW - 48 },
      })
      .setOrigin(originX, 0.5);
    this.ui.add(t);
    return t;
  }

  /** Screen title near the top, under the safe area. */
  protected title(value: string): number {
    const y = this.safe.top + 56;
    this.text(this.viewW / 2, y, value, 26);
    return y + 44;
  }

  /** A standard stack of full-width buttons from y downwards. Returns the y below the stack. */
  protected stack(
    y: number,
    items: readonly { label: string; action: () => void; disabled?: boolean }[],
    h = 50,
    gap = 10,
  ): number {
    const w = Math.min(300, this.viewW - 48);
    for (const it of items) {
      this.buttons.add({ x: this.viewW / 2, y: y + h / 2, w, h, ...it });
      y += h + gap;
    }
    return y;
  }

  protected openDialog(title: string, lines: string[], buttons: DialogButton[]): void {
    this.closeDialog();
    this.dialog = new Dialog(this, this.ui, {
      viewW: this.viewW,
      viewH: this.viewH,
      renderScale: this.rs,
      textScale: prefs.textScale,
      title,
      lines,
      buttons,
    });
  }

  protected closeDialog(): void {
    this.dialog?.destroy();
    this.dialog = null;
  }
}
