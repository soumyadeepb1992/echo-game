import type Phaser from 'phaser';
import { COLORS } from '../ui/theme';

/** A drag shorter than this (CSS px) is a tap. */
const TAP_DRAG = 14;
/** Dragging this far aims at the full range. */
const FULL_DRAG = 110;

/**
 * The echo-stone button (spec 5): tap to throw a stone ahead of you; press and drag to aim
 * (direction and distance), release to throw. Only shown while you carry stones.
 */
export class StoneButton {
  readonly radius = 30;
  pointerId: number | null = null;
  private startX = 0;
  private startY = 0;
  private curX = 0;
  private curY = 0;

  constructor(
    public x: number,
    public y: number,
  ) {}

  contains(px: number, py: number): boolean {
    return Math.hypot(px - this.x, py - this.y) <= this.radius + 12;
  }

  press(pointerId: number, x: number, y: number): void {
    this.pointerId = pointerId;
    this.startX = this.curX = x;
    this.startY = this.curY = y;
  }

  move(x: number, y: number): void {
    this.curX = x;
    this.curY = y;
  }

  /** The aim while dragging: unit direction and strength 0.2..1, or null for a tap. */
  get aim(): { dx: number; dy: number; k: number } | null {
    if (this.pointerId === null) return null;
    const dx = this.curX - this.startX;
    const dy = this.curY - this.startY;
    const len = Math.hypot(dx, dy);
    if (len < TAP_DRAG) return null;
    return { dx: dx / len, dy: dy / len, k: Math.min(1, Math.max(0.2, len / FULL_DRAG)) };
  }

  /** Releases the button; returns the aim (null = a tap). */
  release(): { dx: number; dy: number; k: number } | null {
    const a = this.aim;
    this.pointerId = null;
    return a;
  }

  cancel(): void {
    this.pointerId = null;
  }

  draw(g: Phaser.GameObjects.Graphics, count: number): void {
    const held = this.pointerId !== null;
    const r = held ? this.radius * 0.92 : this.radius;
    g.fillStyle(COLORS.panel, 0.85);
    g.fillCircle(this.x, this.y, r);
    g.lineStyle(2, 0xdfe8ee, 0.85);
    g.strokeCircle(this.x, this.y, r);
    // A pebble with a small arc above it: "throw".
    g.fillStyle(0xdfe8ee, 0.95);
    g.fillEllipse(this.x, this.y + 5, 14, 10);
    g.lineStyle(2, 0xdfe8ee, 0.7);
    g.beginPath();
    g.arc(this.x, this.y + 6, 13, -Math.PI * 0.85, -Math.PI * 0.25);
    g.strokePath();
    // Count badge.
    g.fillStyle(0xdfe8ee, 1);
    g.fillCircle(this.x + r * 0.72, this.y - r * 0.72, 9);
    for (let i = 0; i < count; i++) {
      g.fillStyle(COLORS.panel, 1);
      g.fillCircle(this.x + r * 0.72 + (i - (count - 1) / 2) * 5, this.y - r * 0.72, 1.7);
    }
    if (held) {
      g.lineStyle(1.5, 0xdfe8ee, 0.4);
      g.lineBetween(this.startX, this.startY, this.curX, this.curY);
    }
  }
}
