/** Minimal 2D vector helpers. World units are tiles: tile (x, y) covers [x, x+1) × [y, y+1). */

export interface Vec2 {
  x: number;
  y: number;
}

export const vec = (x: number, y: number): Vec2 => ({ x, y });

export const distance = (ax: number, ay: number, bx: number, by: number): number =>
  Math.hypot(bx - ax, by - ay);

export const clamp = (v: number, min: number, max: number): number =>
  v < min ? min : v > max ? max : v;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Centre of tile (tx, ty) in world units. */
export const tileCenter = (tx: number, ty: number): Vec2 => ({ x: tx + 0.5, y: ty + 0.5 });
