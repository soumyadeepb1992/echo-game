import type Phaser from 'phaser';
import { haptics } from '../../services/platform';
import { COLORS } from '../ui/theme';

/** Holding shorter than this is a tap: a small ping. */
const TAP_MS = 160;
/** Time from TAP_MS to a full charge. */
const CHARGE_MS = 900;

/**
 * The Pulse button (spec 3.2, 3.4): tap = small ping; hold to charge a bigger ping (~1 s), release
 * to fire. Charging gives haptic ticks so the hold has feel before the release.
 */
export class PulseButton {
  readonly radius = 42;
  pointerId: number | null = null;
  private pressedAt = 0;
  private ticksGiven = 0;

  constructor(
    public x: number,
    public y: number,
  ) {}

  contains(px: number, py: number): boolean {
    // Generous hit area: a thumb is not precise.
    return Math.hypot(px - this.x, py - this.y) <= this.radius + 14;
  }

  press(pointerId: number, now: number): void {
    this.pointerId = pointerId;
    this.pressedAt = now;
    this.ticksGiven = 0;
  }

  /** Current charge 0..1 while held, else null. */
  charge(now: number): number | null {
    if (this.pointerId === null) return null;
    const held = now - this.pressedAt;
    if (held < TAP_MS) return 0;
    return Math.min(1, (held - TAP_MS) / CHARGE_MS);
  }

  /** Call every frame: haptic ticks at charge start, half and full. */
  update(now: number): void {
    if (this.pointerId === null) return;
    const held = now - this.pressedAt;
    const c = this.charge(now) ?? 0;
    if (this.ticksGiven === 0 && held >= TAP_MS) {
      haptics.light();
      this.ticksGiven = 1;
    } else if (this.ticksGiven === 1 && c >= 0.5) {
      haptics.light();
      this.ticksGiven = 2;
    } else if (this.ticksGiven === 2 && c >= 1) {
      haptics.medium();
      this.ticksGiven = 3;
    }
  }

  /** Releases the button and returns the charge to fire with. */
  release(now: number): number {
    const c = this.charge(now) ?? 0;
    this.pointerId = null;
    return c;
  }

  /** `empty`: the level's ping limit is used up, so the button is drawn spent. */
  draw(g: Phaser.GameObjects.Graphics, now: number, cooldown01: number, empty = false): void {
    const held = this.pointerId !== null;
    const ready = cooldown01 <= 0 && !empty;
    const r = held ? this.radius * 0.94 : this.radius;
    g.fillStyle(COLORS.panel, 0.85);
    g.fillCircle(this.x, this.y, r);
    g.lineStyle(2, COLORS.cyan, ready ? 0.9 : 0.35);
    g.strokeCircle(this.x, this.y, r);
    // Sonar glyph: a dot and two arcs.
    g.fillStyle(COLORS.cyan, ready ? 1 : 0.4);
    g.fillCircle(this.x, this.y, 4);
    g.lineStyle(2, COLORS.cyan, ready ? 0.8 : 0.3);
    g.beginPath();
    g.arc(this.x, this.y, 12, -Math.PI * 0.75, -Math.PI * 0.25);
    g.strokePath();
    g.beginPath();
    g.arc(this.x, this.y, 20, -Math.PI * 0.8, -Math.PI * 0.2);
    g.strokePath();
    if (empty) {
      // A slash through the glyph: the sonar is silent for the rest of the level.
      g.lineStyle(2, 0xff9fb0, 0.7);
      g.lineBetween(this.x - 16, this.y + 14, this.x + 16, this.y - 18);
    } else if (!ready) {
      g.lineStyle(3, 0xffffff, 0.25);
      g.beginPath();
      g.arc(this.x, this.y, r + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * cooldown01);
      g.strokePath();
    }
    const c = this.charge(now);
    if (c !== null && c > 0) {
      g.lineStyle(4, c >= 1 ? COLORS.ringCore : COLORS.cyan, 1);
      g.beginPath();
      g.arc(this.x, this.y, r + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * c);
      g.strokePath();
    }
  }
}
