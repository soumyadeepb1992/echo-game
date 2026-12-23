import { t, type StringKey } from './strings';

/** A line segment in tiles (a wall piece the player revealed). */
export interface CardSegment {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
}

export interface CardData {
  /** "Level 2" (or a Daily Dive date later). */
  readonly kicker: string;
  readonly title: string;
  readonly stars: number;
  readonly pings: number;
  readonly par: number;
  readonly timeMs: number;
  readonly fireflies: number;
  readonly totalFireflies: number;
  readonly caught: number;
  readonly username: string;
  /** The cave as the player revealed it. */
  readonly walls: readonly CardSegment[];
  readonly start: { readonly x: number; readonly y: number };
  readonly exit: { readonly x: number; readonly y: number };
}

/** The shared picture is 1080 × 1350 (portrait 4:5, spec 10 item 7). */
export const CARD_W = 1080;
export const CARD_H = 1350;

const CYAN = '#2de2e6';
const GOLD = '#ffd27a';
const AMBER = '#ffc46b';
const TEXT = '#e8f6f7';
const MID = '#8fb3b8';
const DIM = '#5a7a80';
const FONT = 'system-ui, -apple-system, Roboto, sans-serif';

export function formatTime(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Fits the revealed cave into a box: scale and offset, keeping its proportions. */
export function fitCave(
  walls: readonly CardSegment[],
  extra: readonly { x: number; y: number }[],
  box: { x: number; y: number; w: number; h: number },
): { scale: number; ox: number; oy: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const take = (x: number, y: number): void => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  for (const w of walls) {
    take(w.ax, w.ay);
    take(w.bx, w.by);
  }
  for (const p of extra) take(p.x, p.y);
  if (!Number.isFinite(minX)) return { scale: 1, ox: box.x, oy: box.y };
  const cw = Math.max(1, maxX - minX);
  const ch = Math.max(1, maxY - minY);
  const scale = Math.min(box.w / cw, box.h / ch);
  return {
    scale,
    ox: box.x + (box.w - cw * scale) / 2 - minX * scale,
    oy: box.y + (box.h - ch * scale) / 2 - minY * scale,
  };
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.45;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
}

/**
 * Draws the result card (spec 10 item 7): logo, level, stars, pings vs par, time, fireflies, a
 * small neon render of the cave you revealed, and your name. Drawn with the 2D canvas so the same
 * picture is shown on screen and shared as a PNG.
 */
export function drawResultCard(ctx: CanvasRenderingContext2D, d: CardData): void {
  const W = CARD_W;
  const H = CARD_H;
  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, W, H);
  // A faint teal frame and a warm glow where the exit light was.
  const bg = ctx.createRadialGradient(W / 2, 420, 40, W / 2, 420, 620);
  bg.addColorStop(0, 'rgba(255,196,107,0.10)');
  bg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(45,226,230,0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, W - 72, H - 72);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Logo.
  ctx.shadowColor = CYAN;
  ctx.shadowBlur = 24;
  ctx.fillStyle = TEXT;
  ctx.font = `300 64px ${FONT}`;
  ctx.fillText('E  C  H  O', W / 2, 110);
  ctx.shadowBlur = 0;

  // The revealed cave.
  const box = { x: 120, y: 190, w: W - 240, h: 520 };
  const fit = fitCave(d.walls, [d.start, d.exit], box);
  const px = (x: number): number => fit.ox + x * fit.scale;
  const py = (y: number): number => fit.oy + y * fit.scale;
  ctx.lineCap = 'round';
  for (const [width, alpha, blur] of [
    [9, 0.18, 18],
    [3, 0.95, 6],
  ] as const) {
    ctx.strokeStyle = `rgba(45,226,230,${alpha})`;
    ctx.lineWidth = width;
    ctx.shadowColor = CYAN;
    ctx.shadowBlur = blur;
    ctx.beginPath();
    for (const w of d.walls) {
      ctx.moveTo(px(w.ax), py(w.ay));
      ctx.lineTo(px(w.bx), py(w.by));
    }
    ctx.stroke();
  }
  const glow = (x: number, y: number, color: string, r: number): void => {
    ctx.shadowColor = color;
    ctx.shadowBlur = r * 2.5;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(px(x), py(y), r, 0, Math.PI * 2);
    ctx.fill();
  };
  glow(d.exit.x, d.exit.y, GOLD, 16);
  glow(d.start.x, d.start.y, AMBER, 9);
  ctx.shadowBlur = 0;

  // Level and stars.
  ctx.fillStyle = MID;
  ctx.font = `500 34px ${FONT}`;
  ctx.fillText(d.kicker.toUpperCase(), W / 2, 772);
  ctx.fillStyle = TEXT;
  ctx.font = `400 64px ${FONT}`;
  ctx.fillText(d.title, W / 2, 836);
  for (let i = 0; i < 3; i++) {
    const x = W / 2 + (i - 1) * 120;
    star(ctx, x, 950, 46);
    if (i < d.stars) {
      ctx.shadowColor = GOLD;
      ctx.shadowBlur = 28;
      ctx.fillStyle = GOLD;
      ctx.fill();
      ctx.shadowBlur = 0;
    } else {
      ctx.strokeStyle = DIM;
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  }

  // Stats.
  const stats: [StringKey, string, string][] = [
    ['card.pings', String(d.pings), t('card.par', { par: d.par })],
    ['card.time', formatTime(d.timeMs), ''],
    ['card.fireflies', `${d.fireflies}/${d.totalFireflies}`, ''],
  ];
  stats.forEach(([label, value, sub], i) => {
    const x = W / 2 + (i - 1) * 300;
    ctx.fillStyle = DIM;
    ctx.font = `500 28px ${FONT}`;
    ctx.fillText(t(label).toUpperCase(), x, 1066);
    ctx.fillStyle = TEXT;
    ctx.font = `400 56px ${FONT}`;
    ctx.fillText(value, x, 1122);
    if (sub) {
      ctx.fillStyle = d.pings <= d.par ? GOLD : MID;
      ctx.font = `400 28px ${FONT}`;
      ctx.fillText(sub, x, 1172);
    }
  });
  if (d.caught > 0) {
    ctx.fillStyle = DIM;
    ctx.font = `400 28px ${FONT}`;
    ctx.fillText(t('card.caught', { n: d.caught }), W / 2 + 300, 1172);
  }

  // Name and tagline.
  ctx.fillStyle = CYAN;
  ctx.font = `500 36px ${FONT}`;
  ctx.fillText(d.username, W / 2, 1238);
  ctx.fillStyle = DIM;
  ctx.font = `400 28px ${FONT}`;
  ctx.fillText(t('menu.tagline'), W / 2, 1284);
  ctx.restore();
}
