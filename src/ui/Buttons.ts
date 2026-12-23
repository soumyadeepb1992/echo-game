import type Phaser from 'phaser';
import { COLORS, FONT } from '../game/ui/theme';
import { haptics } from '../services/platform';

export interface ButtonSpec {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly label: string;
  readonly action: () => void;
  /** 'primary' is filled cyan; 'ghost' is a quiet outline; disabled buttons ignore taps. */
  readonly style?: 'normal' | 'primary' | 'ghost';
  readonly disabled?: boolean;
  readonly size?: number;
}

interface Live {
  readonly spec: ButtonSpec;
  readonly box: Phaser.GameObjects.Rectangle;
  readonly label: Phaser.GameObjects.Text;
}

/**
 * Buttons for menu screens (≥ 48 dp tall), hit-tested in CSS pixels by the owning scene, like
 * Dialog. Press scales the button down a little ("squash", spec 7); release on it fires.
 */
export class Buttons {
  private items: Live[] = [];
  private pressed: Live | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly layer: Phaser.GameObjects.Container,
    private readonly renderScale: number,
    private readonly textScale: number,
  ) {}

  add(spec: ButtonSpec): Live {
    const style = spec.style ?? 'normal';
    const fill = style === 'primary' ? COLORS.cyan : COLORS.panel;
    const box = this.scene.add
      .rectangle(spec.x, spec.y, spec.w, spec.h, fill, style === 'ghost' ? 0 : 1)
      .setStrokeStyle(1.5, COLORS.cyan, style === 'ghost' ? 0.35 : 0.85);
    const color = style === 'primary' ? '#021012' : COLORS.textCyan;
    const label = this.scene.add
      .text(spec.x, spec.y, spec.label, {
        fontFamily: FONT,
        fontSize: `${Math.round((spec.size ?? 17) * this.textScale)}px`,
        color,
        resolution: this.renderScale,
        align: 'center',
      })
      .setOrigin(0.5);
    if (spec.disabled) {
      box.setAlpha(0.35);
      label.setAlpha(0.45);
    }
    this.layer.add([box, label]);
    const live = { spec, box, label };
    this.items.push(live);
    return live;
  }

  /** Fades all buttons (for staggered entrances). */
  setAlpha(index: number, alpha: number): void {
    const b = this.items[index];
    if (!b) return;
    const k = b.spec.disabled ? 0.4 : 1;
    b.box.setAlpha(alpha * k);
    b.label.setAlpha(alpha * k);
  }

  get count(): number {
    return this.items.length;
  }

  private hitAt(x: number, y: number): Live | null {
    return (
      this.items.find(
        ({ spec: s }) =>
          !s.disabled &&
          x >= s.x - s.w / 2 &&
          x <= s.x + s.w / 2 &&
          y >= s.y - s.h / 2 &&
          y <= s.y + s.h / 2,
      ) ?? null
    );
  }

  press(x: number, y: number): boolean {
    this.pressed = this.hitAt(x, y);
    this.pressed?.box.setScale(0.96);
    this.pressed?.label.setScale(0.96);
    return this.pressed !== null;
  }

  release(x: number, y: number): void {
    const p = this.pressed;
    this.pressed = null;
    if (!p) return;
    p.box.setScale(1);
    p.label.setScale(1);
    if (this.hitAt(x, y) === p) {
      haptics.light();
      p.spec.action();
    }
  }

  clear(): void {
    for (const b of this.items) {
      b.box.destroy();
      b.label.destroy();
    }
    this.items = [];
    this.pressed = null;
  }
}
