import { describe, expect, it } from 'vitest';
import { buildWallSegments } from '../../src/sim/walls';
import { grid } from './helpers';

describe('buildWallSegments', () => {
  it('outlines a single open tile with four inward-facing edges', () => {
    const segs = buildWallSegments(grid('###', '#.#', '###'));
    expect(segs).toHaveLength(4);
    for (const s of segs) {
      expect(Math.hypot(s.bx - s.ax, s.by - s.ay)).toBe(1);
      // The normal points from the edge towards the open tile's centre (1.5, 1.5).
      const mx = (s.ax + s.bx) / 2;
      const my = (s.ay + s.by) / 2;
      expect((1.5 - mx) * s.nx + (1.5 - my) * s.ny).toBeGreaterThan(0);
    }
  });

  it('merges straight runs into long segments', () => {
    const segs = buildWallSegments(grid('######', '#....#', '#....#', '######'));
    expect(segs).toHaveLength(4);
    const lengths = segs.map((s) => Math.hypot(s.bx - s.ax, s.by - s.ay)).sort();
    expect(lengths).toEqual([2, 2, 4, 4]);
  });

  it('treats the map border as wall', () => {
    expect(buildWallSegments(grid('..', '..'))).toHaveLength(4);
  });

  it('adds both faces around an inner pillar', () => {
    const segs = buildWallSegments(grid('#####', '#...#', '#.#.#', '#...#', '#####'));
    // 4 outer room walls + 4 pillar faces
    expect(segs).toHaveLength(8);
  });
});
