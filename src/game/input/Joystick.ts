import type Phaser from 'phaser';
import { TUNING } from '../../sim/tuning';
import { COLORS } from '../ui/theme';

export type PaceLabel = 'still' | 'sneak' | 'walk' | 'run';

/**
 * Floating joystick (spec 3.4): appears where the thumb lands; push distance sets the pace.
 * Inner ring = sneak, middle = walk, beyond = run, with the knob colour showing the pace.
 */
export class Joystick {
  readonly radius = 58;
  pointerId: number | null = null;
  private originX = 0;
  private originY = 0;
  private knobX = 0;
  private knobY = 0;

  start(pointerId: number, x: number, y: number): void {
    this.pointerId = pointerId;
    this.originX = this.knobX = x;
    this.originY = this.knobY = y;
  }

  move(x: number, y: number): void {
    const dx = x - this.originX;
    const dy = y - this.originY;
    const d = Math.hypot(dx, dy);
    const k = d > this.radius ? this.radius / d : 1;
    this.knobX = this.originX + dx * k;
    this.knobY = this.originY + dy * k;
  }

  end(): void {
    this.pointerId = null;
  }

  /** Joystick vector, length 0..1. */
  get vector(): { x: number; y: number } {
    if (this.pointerId === null) return { x: 0, y: 0 };
    return {
      x: (this.knobX - this.originX) / this.radius,
      y: (this.knobY - this.originY) / this.radius,
    };
  }

  get pace(): PaceLabel {
    const v = this.vector;
    const m = Math.hypot(v.x, v.y);
    const P = TUNING.player;
    if (m < P.deadZone) return 'still';
    return m < P.sneakMax ? 'sneak' : m > P.runMin ? 'run' : 'walk';
  }

  draw(g: Phaser.GameObjects.Graphics): void {
    if (this.pointerId === null) return;
    const P = TUNING.player;
    const r = this.radius;
    const pace = this.pace;
    const color = pace === 'run' ? COLORS.run : pace === 'walk' ? COLORS.walk : COLORS.sneak;
    g.lineStyle(1.5, 0xffffff, 0.18);
    g.strokeCircle(this.originX, this.originY, r);
    g.lineStyle(1, 0xffffff, 0.08);
    g.strokeCircle(this.originX, this.originY, r * P.sneakMax);
    g.strokeCircle(this.originX, this.originY, r * P.runMin);
    g.fillStyle(color, pace === 'still' ? 0.25 : 0.55);
    g.fillCircle(this.knobX, this.knobY, 22);
    g.lineStyle(2, color, 0.9);
    g.strokeCircle(this.knobX, this.knobY, 22);
  }
}
