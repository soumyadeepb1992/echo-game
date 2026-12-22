import type { TileGrid } from './grid';
import type { Vec2 } from './vec';

/**
 * Pushes a circle (centre p, radius r) out of solid tiles, in place. Pushing along the contact
 * normal makes movement slide smoothly along walls and round corners. Radius must be < 0.5.
 */
export function resolveCircle(grid: TileGrid, p: Vec2, r: number): void {
  for (let iteration = 0; iteration < 3; iteration++) {
    let moved = false;
    const minX = Math.floor(p.x - r);
    const maxX = Math.floor(p.x + r);
    const minY = Math.floor(p.y - r);
    const maxY = Math.floor(p.y + r);
    for (let ty = minY; ty <= maxY; ty++) {
      for (let tx = minX; tx <= maxX; tx++) {
        if (!grid.isSolid(tx, ty)) continue;
        const cx = Math.min(Math.max(p.x, tx), tx + 1);
        const cy = Math.min(Math.max(p.y, ty), ty + 1);
        const dx = p.x - cx;
        const dy = p.y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        if (d2 > 1e-12) {
          const d = Math.sqrt(d2);
          p.x += (dx / d) * (r - d);
          p.y += (dy / d) * (r - d);
        } else {
          // Centre inside the tile: leave by the nearest face.
          const left = p.x - tx;
          const right = tx + 1 - p.x;
          const up = p.y - ty;
          const down = ty + 1 - p.y;
          const m = Math.min(left, right, up, down);
          if (m === left) p.x = tx - r;
          else if (m === right) p.x = tx + 1 + r;
          else if (m === up) p.y = ty - r;
          else p.y = ty + 1 + r;
        }
        moved = true;
      }
    }
    if (!moved) return;
  }
}
