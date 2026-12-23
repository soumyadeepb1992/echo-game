import type Phaser from 'phaser';
import { COLORS } from '../../game/ui/theme';
import { LEVELS } from '../../levels';
import { campaign, levelsOpen } from '../../services/campaign';
import { meta, totalStars } from '../../services/meta';
import { starText, t } from '../strings';
import { UiScene } from '../UiScene';

interface Node {
  readonly x: number;
  readonly y: number;
  readonly index: number;
  readonly open: boolean;
}

const NODE_R = 26;
const LATER_ZONES = ['map.zone2', 'map.zone3'] as const;

/** Zone map / level select with stars and locks (spec 10, item 4). */
export class MapScene extends UiScene {
  private nodes: Node[] = [];
  private g!: Phaser.GameObjects.Graphics;
  private toast: Phaser.GameObjects.Text | null = null;
  private toastAt = -Infinity;
  private motes: { x: number; y: number; v: number; r: number }[] = [];
  /** Where each later zone's row sits. */
  private laterY: number[] = [];

  constructor() {
    super('Map');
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
    y += 26;

    // Space: zone 1's path, then a short row for each later zone, then Back.
    const bottom = this.viewH - this.safe.bottom - 78;
    const laterH = 84;
    const zone1H = bottom - y - laterH * LATER_ZONES.length;
    this.text(this.viewW / 2, y, t('map.zone1'), 17, COLORS.textCyan);
    const open = levelsOpen(LEVELS.length);
    const step = Math.min(84, (zone1H - 50) / LEVELS.length);
    const top = y + 30 + step / 2;
    this.nodes = LEVELS.map((_, i) => ({
      index: i,
      open: i < open,
      x: this.viewW * (0.5 + 0.22 * Math.sin(i * 1.25 + 0.4)),
      y: top + i * step,
    }));
    for (const n of this.nodes) {
      const level = LEVELS[n.index];
      if (!level) continue;
      const best = meta.progress.levels[level.data.id];
      const color = n.open ? COLORS.textBright : COLORS.textDim;
      this.text(n.x, n.y, String(n.index + 1), 18, n.open ? COLORS.textCyan : COLORS.textDim);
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

    let zy = top + LEVELS.length * step - step / 2 + 30;
    this.laterY = [];
    for (const key of LATER_ZONES) {
      this.laterY.push(zy);
      this.text(this.viewW / 2, zy, t(key), 16, COLORS.textDim);
      this.text(this.viewW / 2, zy + 54, t('map.soon'), 13, COLORS.textDim);
      zy += laterH;
    }
    this.stack(bottom + 8, [{ label: t('common.back'), action: () => this.back() }]);
    this.toast = this.text(this.viewW / 2, bottom - 8, '', 14, '#ff9fb0').setAlpha(0);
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
    g.clear();
    // Dust drifting up through the dark.
    for (const m of this.motes) {
      const yy = (((m.y - now * m.v * 0.001) % 1) + 1) % 1;
      g.fillStyle(COLORS.cyan, 0.12);
      g.fillCircle(m.x * this.viewW, yy * this.viewH, m.r);
    }
    // The path between levels.
    for (let i = 1; i < this.nodes.length; i++) {
      const a = this.nodes[i - 1];
      const b = this.nodes[i];
      if (!a || !b) continue;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const dots = Math.floor(len / 9);
      g.fillStyle(b.open ? COLORS.cyan : 0x2a3a3e, b.open ? 0.45 : 0.6);
      for (let d = 2; d < dots - 1; d++) {
        const k = d / dots;
        g.fillCircle(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, 1.4);
      }
    }
    const current = Math.min(campaign.current, this.nodes.length - 1);
    for (const n of this.nodes) {
      const level = LEVELS[n.index];
      const done = level ? Boolean(meta.progress.levels[level.data.id]) : false;
      g.fillStyle(COLORS.panel, 1);
      g.fillCircle(n.x, n.y, NODE_R);
      g.lineStyle(2, n.open ? COLORS.cyan : 0x2a3a3e, n.open ? (done ? 1 : 0.7) : 1);
      g.strokeCircle(n.x, n.y, NODE_R);
      if (n.index === current && n.open) {
        const k = (now % 1800) / 1800;
        g.lineStyle(2, COLORS.cyan, 0.6 * (1 - k));
        g.strokeCircle(n.x, n.y, NODE_R + 4 + 14 * k);
      }
    }
    // Later zones: five dim, locked stones each.
    for (const zy of this.laterY) {
      for (let i = 0; i < 5; i++) {
        const x = this.viewW / 2 + (i - 2) * 30;
        g.lineStyle(1.5, 0x2a3a3e, 1);
        g.strokeCircle(x, zy + 28, 7);
      }
    }
    if (this.toast && this.toast.alpha > 0)
      this.toast.setAlpha(Math.max(0, 1 - (now - this.toastAt - 1600) / 400));
  }

  protected back(): void {
    this.go('Menu', { skipIntro: true });
  }
}
