import Phaser from 'phaser';
import { audio } from '../../services/audio';
import { haptics } from '../../services/platform';
import { Buttons, type ButtonSpec } from '../../ui/Buttons';
import { CARD_H, CARD_W } from '../../ui/resultCard';
import type { SafeArea } from '../viewport';
import { COLORS } from './theme';

/** When each part of the sequence happens, in ms after the escape. */
export const COMPLETE_TIMING = {
  /** The exit light floods the screen. */
  floodMs: 700,
  /** The first star lands; then one every `starGapMs`. */
  firstStarMs: 900,
  starGapMs: 380,
  /** Stars done: the card (or the name screen) comes next. */
  cardMs: 2300,
} as const;

const CARD_TEXTURE = 'echo-result-card';

export interface CompleteOptions {
  readonly viewW: number;
  readonly viewH: number;
  readonly safe: SafeArea;
  readonly renderScale: number;
  readonly textScale: number;
  /** Where the player escaped, on screen (CSS px): the light floods out from here. */
  readonly origin: { readonly x: number; readonly y: number };
  readonly stars: number;
  readonly calm: boolean;
}

/** Points of a five-pointed star. */
function starPoints(x: number, y: number, r: number): Phaser.Math.Vector2[] {
  const pts: Phaser.Math.Vector2[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.45;
    pts.push(new Phaser.Math.Vector2(x + Math.cos(a) * rr, y + Math.sin(a) * rr));
  }
  return pts;
}

const backOut = (k: number): number => {
  const c = 1.9;
  return 1 + (c + 1) * (k - 1) ** 3 + c * (k - 1) ** 2;
};

/**
 * Level complete (spec 10 item 7): the exit light floods the screen, the stars land one by one
 * with a chime each, then the result card with Next / Retry / Map / Share. Driven by game time,
 * so capture mode can photograph any moment of it.
 */
export class LevelComplete {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly startedAt: number;
  private landed = 0;
  private buttons: Buttons | null = null;
  private card: Phaser.GameObjects.Image | null = null;
  private cardAt: number | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly layer: Phaser.GameObjects.Container,
    private readonly o: CompleteOptions,
    now: number,
  ) {
    this.startedAt = now;
    this.g = scene.add.graphics();
    layer.add(this.g);
  }

  get cardShown(): boolean {
    return this.card !== null;
  }

  update(now: number): void {
    const { viewW: W, viewH: H, origin } = this.o;
    const t = now - this.startedAt;
    const g = this.g;
    g.clear();

    // 1. The exit light floods out from where you escaped, then settles into a dark backdrop.
    const k = Math.min(1, t / COMPLETE_TIMING.floodMs);
    const reach = Math.hypot(Math.max(origin.x, W - origin.x), Math.max(origin.y, H - origin.y));
    const r = reach * (1 - (1 - k) ** 3) * 1.05;
    const fade = Math.min(1, Math.max(0, (t - COMPLETE_TIMING.floodMs) / 500));
    const light = (this.o.calm ? 0.35 : 0.6) * (1 - fade * 0.75);
    for (const [rr, a] of [
      [r, 0.35],
      [r * 0.7, 0.45],
      [r * 0.4, 0.6],
    ] as const) {
      g.fillStyle(COLORS.gold, a * light);
      g.fillCircle(origin.x, origin.y, rr);
    }
    g.fillStyle(COLORS.black, 0.78 * fade);
    g.fillRect(0, 0, W, H);

    // 2. Stars land one by one (until the card, which shows them itself).
    if (this.card) {
      const c = Math.min(1, (now - (this.cardAt ?? now)) / 320);
      this.card.setAlpha(c);
      this.card.setScale(this.cardScale * (0.94 + 0.06 * backOut(c)));
      return;
    }
    const cy = H * 0.42;
    for (let i = 0; i < 3; i++) {
      const x = W / 2 + (i - 1) * 76;
      const at = COMPLETE_TIMING.firstStarMs + i * COMPLETE_TIMING.starGapMs;
      const shown = t >= COMPLETE_TIMING.firstStarMs;
      if (!shown) continue;
      if (i >= this.o.stars) {
        g.lineStyle(2, 0x5a7a80, 0.8);
        g.strokePoints(starPoints(x, cy, 30), true);
        continue;
      }
      const s = (t - at) / 260;
      if (s < 0) continue;
      if (i >= this.landed) {
        this.landed = i + 1;
        audio.star(i);
        haptics.light();
      }
      const kk = Math.min(1, s);
      const size = 30 * (this.o.calm ? 1 : 2.2 - 1.2 * backOut(kk));
      // A soft halo, then the star.
      g.fillStyle(COLORS.gold, 0.1 * kk);
      g.fillCircle(x, cy, size * 1.15);
      g.fillStyle(COLORS.gold, 0.08 * kk);
      g.fillCircle(x, cy, size * 0.8);
      g.fillStyle(COLORS.gold, kk);
      g.fillPoints(starPoints(x, cy, size), true);
    }
  }

  private cardScale = 1;

  /** Shows the result card picture and its buttons. */
  showCard(canvas: HTMLCanvasElement, buttons: readonly ButtonSpec[], now: number): void {
    const { viewW: W, viewH: H, safe } = this.o;
    const textures = this.scene.textures;
    if (textures.exists(CARD_TEXTURE)) textures.remove(CARD_TEXTURE);
    textures.addCanvas(CARD_TEXTURE, canvas);
    // The card takes the space above two rows of buttons.
    const buttonsH = 2 * 52 + 12 + 24;
    const availH = H - safe.top - safe.bottom - buttonsH - 24;
    const w = Math.min(W - 40, (availH * CARD_W) / CARD_H);
    this.cardScale = w / CARD_W;
    const cardH = CARD_H * this.cardScale;
    const top = safe.top + 12 + Math.max(0, (availH - cardH) / 2);
    this.card = this.scene.add
      .image(W / 2, top + cardH / 2, CARD_TEXTURE)
      .setScale(this.cardScale)
      .setAlpha(0);
    this.layer.add(this.card);
    this.cardAt = now;
    this.buttons = new Buttons(this.scene, this.layer, this.o.renderScale, this.o.textScale);
    for (const b of buttons) this.buttons.add({ ...b, y: top + cardH + 20 + b.y });
  }

  press(x: number, y: number): void {
    this.buttons?.press(x, y);
  }

  release(x: number, y: number): void {
    this.buttons?.release(x, y);
  }

  destroy(): void {
    this.buttons?.clear();
    this.card?.destroy();
    this.g.destroy();
  }
}
