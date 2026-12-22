import type Phaser from 'phaser';
import { haptics } from '../../services/platform';
import { COLORS, FONT } from './theme';

export interface DialogButton {
  readonly label: string;
  readonly action: () => void;
}

interface ButtonHit {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly box: Phaser.GameObjects.Rectangle;
  readonly button: DialogButton;
}

export interface DialogOptions {
  readonly viewW: number;
  readonly viewH: number;
  readonly renderScale: number;
  readonly title: string;
  readonly lines?: readonly string[];
  readonly buttons: readonly DialogButton[];
}

/**
 * Modal panel with a title, optional text lines and a vertical stack of buttons (≥ 48 dp).
 * Hit-testing is done by the owning scene in CSS pixels (press/release), so it works the same
 * with any camera setup.
 */
export class Dialog {
  private readonly objects: Phaser.GameObjects.GameObject[] = [];
  private readonly hits: ButtonHit[] = [];
  private pressed: ButtonHit | null = null;

  constructor(scene: Phaser.Scene, layer: Phaser.GameObjects.Container, o: DialogOptions) {
    const text = (x: number, y: number, value: string, size: number, color: string) =>
      scene.add
        .text(x, y, value, {
          fontFamily: FONT,
          fontSize: `${size}px`,
          color,
          resolution: o.renderScale,
          align: 'center',
        })
        .setOrigin(0.5);

    const shade = scene.add.rectangle(0, 0, o.viewW, o.viewH, COLORS.black, 0.82).setOrigin(0);
    this.objects.push(shade);

    const bw = Math.min(260, o.viewW - 64);
    const bh = 52;
    const gap = 12;
    const lines = o.lines ?? [];
    const stackH = o.buttons.length * bh + (o.buttons.length - 1) * gap;
    const textH = 44 + lines.length * 24;
    let y = o.viewH / 2 - (stackH + textH) / 2;

    this.objects.push(text(o.viewW / 2, y + 14, o.title, 26, COLORS.textBright));
    y += 44;
    for (const line of lines) {
      this.objects.push(text(o.viewW / 2, y + 10, line, 15, COLORS.textMid));
      y += 24;
    }
    y += 12;

    for (const button of o.buttons) {
      const cx = o.viewW / 2;
      const cy = y + bh / 2;
      const box = scene.add
        .rectangle(cx, cy, bw, bh, COLORS.panel, 1)
        .setStrokeStyle(1.5, COLORS.cyan, 0.85);
      this.objects.push(box, text(cx, cy, button.label, 17, COLORS.textCyan));
      this.hits.push({ x: cx - bw / 2, y, w: bw, h: bh, box, button });
      y += bh + gap;
    }
    layer.add(this.objects);
  }

  private hitAt(x: number, y: number): ButtonHit | null {
    return this.hits.find((h) => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) ?? null;
  }

  press(x: number, y: number): void {
    this.pressed = this.hitAt(x, y);
    this.pressed?.box.setScale(0.96);
  }

  release(x: number, y: number): void {
    const pressed = this.pressed;
    this.pressed = null;
    pressed?.box.setScale(1);
    if (pressed && this.hitAt(x, y) === pressed) {
      haptics.light();
      pressed.button.action();
    }
  }

  destroy(): void {
    for (const o of this.objects) o.destroy();
    this.objects.length = 0;
  }
}
