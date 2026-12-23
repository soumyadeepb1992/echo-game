import type Phaser from 'phaser';
import type { SafeArea } from '../viewport';
import { t, type StringKey } from '../../ui/strings';
import { COLORS, FONT } from './theme';

/**
 * Playable without sound (spec 9): every important sound also shows up on screen.
 *  - Direction arcs at the screen edge point at sounds you can't see (red creatures, gold exit,
 *    green fireflies, white stones, blue water).
 *  - Optional subtitles for key sounds, e.g. "[growl, left]".
 */
export type CueKind = 'creature' | 'exit' | 'firefly' | 'stone' | 'water' | 'world';

const CUE_COLOR: Readonly<Record<CueKind, number>> = {
  creature: COLORS.red,
  exit: COLORS.gold,
  firefly: 0xd9ff6a,
  stone: 0xdfe8ee,
  water: 0x3aa0ff,
  world: 0xff9a3c,
};
const CUE_TEXT: Readonly<Record<CueKind, string>> = {
  creature: '#ff6f86',
  exit: '#ffd27a',
  firefly: '#d9ff6a',
  stone: '#dfe8ee',
  water: '#7cc4ff',
  world: '#ffb877',
};

const ARC_MS = 1100;
const SUB_MS = 2400;
const MAX_SUBS = 3;
/** How far in from the screen edge the arcs sit. */
const EDGE = 24;

interface Arc {
  readonly kind: CueKind;
  readonly x: number;
  readonly y: number;
  born: number;
}

interface Sub {
  readonly key: string;
  text: string;
  readonly kind: CueKind;
  born: number;
}

export interface CueOptions {
  readonly viewW: number;
  readonly viewH: number;
  readonly safe: SafeArea;
  readonly renderScale: number;
  readonly textScale: number;
  /** Where the subtitles sit (their bottom line), in CSS px. */
  readonly subtitleY: number;
}

/** "left", "right", "above", "below" or "close", from the listener to a sound (tiles). */
export function directionKey(
  dx: number,
  dy: number,
): 'left' | 'right' | 'above' | 'below' | 'close' {
  if (Math.hypot(dx, dy) < 1.5) return 'close';
  if (Math.abs(dx) >= Math.abs(dy) * 0.6) return dx < 0 ? 'left' : 'right';
  return dy < 0 ? 'above' : 'below';
}

/**
 * Where an arc for an off-screen point goes: the point where the line from `from` (the player
 * on screen) to `to` leaves the screen rectangle, inset by `edge`. Null if `to` is on screen.
 */
export function edgePoint(
  from: { x: number; y: number },
  to: { x: number; y: number },
  rect: { left: number; top: number; right: number; bottom: number },
): { x: number; y: number; angle: number } | null {
  if (to.x >= rect.left && to.x <= rect.right && to.y >= rect.top && to.y <= rect.bottom)
    return null;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  let t = Infinity;
  if (dx > 0) t = Math.min(t, (rect.right - from.x) / dx);
  if (dx < 0) t = Math.min(t, (rect.left - from.x) / dx);
  if (dy > 0) t = Math.min(t, (rect.bottom - from.y) / dy);
  if (dy < 0) t = Math.min(t, (rect.top - from.y) / dy);
  if (!Number.isFinite(t)) return null;
  return { x: from.x + dx * t, y: from.y + dy * t, angle: Math.atan2(dy, dx) };
}

export class SoundCues {
  private arcs: Arc[] = [];
  private subs: Sub[] = [];
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly lines: Phaser.GameObjects.Text[] = [];

  constructor(
    scene: Phaser.Scene,
    layer: Phaser.GameObjects.Container,
    private readonly o: CueOptions,
  ) {
    this.g = scene.add.graphics();
    layer.add(this.g);
    const size = Math.round(14 * o.textScale);
    for (let i = 0; i < MAX_SUBS; i++) {
      const t = scene.add
        .text(o.viewW / 2, 0, '', {
          fontFamily: FONT,
          fontSize: `${size}px`,
          color: '#ffffff',
          resolution: o.renderScale,
          backgroundColor: 'rgba(0,0,0,0.55)',
          padding: { x: 8, y: 3 },
        })
        .setOrigin(0.5, 1)
        .setAlpha(0);
      layer.add(t);
      this.lines.push(t);
    }
  }

  /**
   * A sound at world tile (x, y). `words` is the subtitle without direction ("growl"); `key`
   * merges repeats (a creature's steps) into one updating line. `dx, dy` is the direction from
   * the player in tiles.
   */
  add(
    kind: CueKind,
    x: number,
    y: number,
    dx: number,
    dy: number,
    words: string | null,
    now: number,
    key = words ?? kind,
  ): void {
    const arc = this.arcs.find((a) => a.kind === kind && Math.hypot(a.x - x, a.y - y) < 1);
    if (arc) arc.born = now;
    else this.arcs.push({ kind, x, y, born: now });
    if (!words) return;
    const text = `[${words}, ${t(`dir.${directionKey(dx, dy)}` as StringKey)}]`;
    const sub = this.subs.find((s) => s.key === key);
    if (sub) {
      sub.text = text;
      sub.born = now;
    } else {
      this.subs.push({ key, text, kind, born: now });
      if (this.subs.length > MAX_SUBS) this.subs.shift();
    }
  }

  /** `toScreen` maps a world tile position to CSS px on screen. */
  update(
    now: number,
    toScreen: (x: number, y: number) => { x: number; y: number },
    player: { x: number; y: number },
    showArcs: boolean,
    showSubs: boolean,
  ): void {
    const g = this.g;
    g.clear();
    const { viewW, viewH, safe } = this.o;
    const rect = {
      left: safe.left + EDGE,
      top: safe.top + EDGE,
      right: viewW - safe.right - EDGE,
      bottom: viewH - safe.bottom - EDGE,
    };
    const me = toScreen(player.x, player.y);
    this.arcs = this.arcs.filter((a) => {
      const k = (now - a.born) / ARC_MS;
      if (k >= 1) return false;
      if (!showArcs) return true;
      const p = edgePoint(me, toScreen(a.x, a.y), rect);
      if (!p) return true;
      const alpha = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
      const color = CUE_COLOR[a.kind];
      // Two nested arcs bulging towards the sound, like a ")" pointing at it.
      for (const [r, w, al] of [
        [14, 3, 0.9],
        [22, 2, 0.5],
      ] as const) {
        g.lineStyle(w, color, al * alpha);
        g.beginPath();
        g.arc(
          p.x - Math.cos(p.angle) * 18,
          p.y - Math.sin(p.angle) * 18,
          r,
          p.angle - 0.6,
          p.angle + 0.6,
        );
        g.strokePath();
      }
      return true;
    });

    this.subs = this.subs.filter((s) => now - s.born < SUB_MS);
    const shown = showSubs ? this.subs : [];
    const lineH = Math.round(24 * this.o.textScale);
    this.lines.forEach((t, i) => {
      const s = shown[shown.length - 1 - i];
      if (!s) {
        t.setAlpha(0);
        return;
      }
      const age = now - s.born;
      t.setText(s.text)
        .setColor(CUE_TEXT[s.kind])
        .setY(this.o.subtitleY - i * lineH)
        .setAlpha(age > SUB_MS - 400 ? (SUB_MS - age) / 400 : 1);
    });
  }

  clear(): void {
    this.arcs = [];
    this.subs = [];
  }
}
