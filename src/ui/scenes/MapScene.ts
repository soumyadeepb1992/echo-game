import type Phaser from 'phaser';
import { readScreenCapture } from '../../game/debug/capture';
import { COLORS } from '../../game/ui/theme';
import { LEVELS } from '../../levels';
import { campaign, levelsOpen } from '../../services/campaign';
import { meta, totalStars } from '../../services/meta';
import { starText, t, type StringKey } from '../strings';
import { UiScene } from '../UiScene';

interface Node {
  readonly x: number;
  readonly y: number;
  readonly index: number;
  readonly open: boolean;
}

export interface MapSceneData {
  /** Which zone page to show (0-based); defaults to the zone of the level last played. */
  readonly zone?: number;
}

const NODE_R = 26;
export const LEVELS_PER_ZONE = 5;
/** Each zone's accent: the caves are cyan, the station is a colder blue, the hollow violet. */
const ZONE_TINT = [COLORS.cyan, 0x6fb7ff, 0xb48cff] as const;
const ZONE_TEXT = [COLORS.textCyan, '#8fc8ff', '#c9a8ff'] as const;
const ZONE_NAMES: readonly (readonly [StringKey, StringKey])[] = [
  ['map.zone1', 'map.zone1.blurb'],
  ['map.zone2', 'map.zone2.blurb'],
  ['map.zone3', 'map.zone3.blurb'],
];

/** The zone of a level index (0-based). */
export const zoneOfIndex = (index: number): number => Math.floor(index / LEVELS_PER_ZONE);

/** Zone map / level select with stars and locks (spec 10, item 4): one page per zone. */
export class MapScene extends UiScene {
  private nodes: Node[] = [];
  private g!: Phaser.GameObjects.Graphics;
  private toast: Phaser.GameObjects.Text | null = null;
  private toastAt = -Infinity;
  private motes: { x: number; y: number; v: number; r: number }[] = [];
  private zone = 0;
  private dotsY = 0;

  constructor() {
    super('Map');
  }

  private get zoneCount(): number {
    return Math.ceil(LEVELS.length / LEVELS_PER_ZONE);
  }

  init(data: MapSceneData): void {
    const fallback = zoneOfIndex(Math.min(campaign.current, LEVELS.length - 1));
    const shot = Number(readScreenCapture()?.params.get('zone') ?? NaN) - 1; // capture: zone=1..3
    const zone = data.zone ?? (Number.isInteger(shot) ? shot : fallback);
    this.zone = Math.max(0, Math.min(this.zoneCount - 1, zone));
  }

  protected override restartData(): object {
    return { zone: this.zone };
  }

  protected override prepare(): void {
    this.g = this.add.graphics();
    this.motes = Array.from({ length: 40 }, (_, i) => ({
      x: ((i * 97) % 101) / 101,
      y: ((i * 53) % 89) / 89,
      v: 0.004 + ((i * 31) % 7) * 0.002,
      r: 0.6 + ((i * 17) % 5) * 0.25,
    }));
  }

  protected build(): void {
    const ids = LEVELS.map((l) => l.data.id);
    let y = this.title(t('map.title'));
    this.text(
      this.viewW / 2,
      y - 12,
      t('map.stars', { n: totalStars(ids), total: ids.length * 3 }),
      15,
      '#ffd27a',
    );
    y += 30;

    // Zone header: ‹ name ›, with a dot per zone underneath.
    const z = this.zone;
    const [nameKey, blurbKey] = ZONE_NAMES[z] ?? ZONE_NAMES[0] ?? ['map.zone1', 'map.zone1.blurb'];
    this.text(this.viewW / 2, y, t(nameKey), 17, ZONE_TEXT[z] ?? COLORS.textCyan);
    this.text(this.viewW / 2, y + 22, t(blurbKey), 13, COLORS.textDim);
    const arrow = (dx: number, label: string, to: number) =>
      this.buttons.add({
        x: this.viewW / 2 + dx,
        y: y + 8,
        w: 48,
        h: 48,
        label,
        style: 'ghost',
        size: 22,
        disabled: to < 0 || to >= this.zoneCount,
        action: () => this.showZone(to),
      });
    const reach = Math.min(this.viewW / 2 - 30, 170);
    arrow(-reach, '‹', z - 1);
    arrow(reach, '›', z + 1);
    this.dotsY = y + 44;

    // The zone's five levels on a winding path.
    const bottom = this.viewH - this.safe.bottom - 78;
    const first = z * LEVELS_PER_ZONE;
    const count = Math.min(LEVELS_PER_ZONE, LEVELS.length - first);
    const top = this.dotsY + 30;
    const step = Math.min(100, (bottom - top - 20) / count);
    const open = levelsOpen(LEVELS.length);
    this.nodes = Array.from({ length: count }, (_, k) => {
      const i = first + k;
      return {
        index: i,
        open: i < open,
        x: this.viewW * (0.5 + 0.22 * Math.sin(i * 1.25 + 0.4)),
        y: top + step / 2 + k * step,
      };
    });
    for (const n of this.nodes) {
      const level = LEVELS[n.index];
      if (!level) continue;
      const best = meta.progress.levels[level.data.id];
      const color = n.open ? COLORS.textBright : COLORS.textDim;
      this.text(
        n.x,
        n.y,
        String(n.index + 1),
        18,
        n.open ? (ZONE_TEXT[z] ?? COLORS.textCyan) : COLORS.textDim,
      );
      // Name and stars beside the node, on the side with more room.
      const right = n.x < this.viewW / 2;
      const tx = n.x + (right ? NODE_R + 14 : -NODE_R - 14);
      this.text(tx, n.y - 9, level.data.name, 15, color, right ? 0 : 1);
      this.text(
        tx,
        n.y + 12,
        n.open ? starText(best?.stars ?? 0) : '🔒',
        n.open ? 14 : 12,
        best ? '#ffd27a' : COLORS.textDim,
        right ? 0 : 1,
      );
    }

    this.stack(bottom + 8, [{ label: t('common.back'), action: () => this.back() }]);
    this.toast = this.text(this.viewW / 2, bottom - 8, '', 14, '#ff9fb0').setAlpha(0);
  }

  private showZone(zone: number): void {
    if (zone < 0 || zone >= this.zoneCount || zone === this.zone) return;
    this.zone = zone;
    this.rebuild();
  }

  protected override onTap(x: number, y: number): void {
    const n = this.nodes.find((m) => Math.hypot(m.x - x, m.y - y) <= NODE_R + 10);
    if (!n) return;
    if (n.open) {
      this.go('Game', { level: n.index });
      return;
    }
    this.toast?.setText(t('map.locked', { n: n.index })).setAlpha(1);
    this.toastAt = this.now;
  }

  protected override tick(now: number): void {
    const g = this.g;
    const tint = ZONE_TINT[this.zone] ?? COLORS.cyan;
    g.clear();
    // Dust drifting up through the dark.
    for (const m of this.motes) {
      const yy = (((m.y - now * m.v * 0.001) % 1) + 1) % 1;
      g.fillStyle(tint, 0.12);
      g.fillCircle(m.x * this.viewW, yy * this.viewH, m.r);
    }
    // Page dots.
    for (let i = 0; i < this.zoneCount; i++) {
      const x = this.viewW / 2 + (i - (this.zoneCount - 1) / 2) * 16;
      g.fillStyle(i === this.zone ? tint : 0x2a3a3e, 1);
      g.fillCircle(x, this.dotsY, i === this.zone ? 3.5 : 2.5);
    }
    // The path between levels.
    for (let i = 1; i < this.nodes.length; i++) {
      const a = this.nodes[i - 1];
      const b = this.nodes[i];
      if (!a || !b) continue;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const dots = Math.floor(len / 9);
      g.fillStyle(b.open ? tint : 0x2a3a3e, b.open ? 0.45 : 0.6);
      for (let d = 2; d < dots - 1; d++) {
        const k = d / dots;
        g.fillCircle(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, 1.4);
      }
    }
    const current = Math.min(campaign.current, LEVELS.length - 1);
    for (const n of this.nodes) {
      const level = LEVELS[n.index];
      const done = level ? Boolean(meta.progress.levels[level.data.id]) : false;
      g.fillStyle(COLORS.panel, 1);
      g.fillCircle(n.x, n.y, NODE_R);
      g.lineStyle(2, n.open ? tint : 0x2a3a3e, n.open ? (done ? 1 : 0.7) : 1);
      g.strokeCircle(n.x, n.y, NODE_R);
      if (n.index === current && n.open) {
        const k = (now % 1800) / 1800;
        g.lineStyle(2, tint, 0.6 * (1 - k));
        g.strokeCircle(n.x, n.y, NODE_R + 4 + 14 * k);
      }
    }
    if (this.toast && this.toast.alpha > 0)
      this.toast.setAlpha(Math.max(0, 1 - (now - this.toastAt - 1600) / 400));
  }

  protected back(): void {
    this.go('Menu', { skipIntro: true });
  }
}
