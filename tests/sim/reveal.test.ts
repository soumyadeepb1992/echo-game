import { describe, expect, it } from 'vitest';
import { computeReveal } from '../../src/sim/reveal';
import { buildWallSegments } from '../../src/sim/walls';
import { grid } from './helpers';

const pillarRoom = grid(
  '###########',
  '#.........#',
  '#.........#',
  '#....#....#',
  '#.........#',
  '#.........#',
  '###########',
);
const walls = buildWallSegments(pillarRoom);

describe('computeReveal', () => {
  it('lights only walls facing the origin, within the radius, sorted by distance', () => {
    const pieces = computeReveal(pillarRoom, walls, 2.5, 3.5, 20);
    expect(pieces.length).toBeGreaterThan(0);
    for (let i = 1; i < pieces.length; i++) {
      expect(pieces[i]!.dist).toBeGreaterThanOrEqual(pieces[i - 1]!.dist);
    }
    // The pillar's far face (x = 6) faces away from the origin.
    expect(pieces.some((p) => p.ax === 6 && p.bx === 6)).toBe(false);
    // Its near face (x = 5) is lit.
    expect(pieces.some((p) => p.ax === 5 && p.bx === 5)).toBe(true);
  });

  it("keeps walls in the pillar's shadow dark", () => {
    const pieces = computeReveal(pillarRoom, walls, 2.5, 3.5, 20);
    // The right wall (x = 10) right behind the pillar, at y ≈ 3.5, is hidden.
    const behind = pieces.filter((p) => p.ax === 10 && p.ay >= 3 && p.by <= 4);
    expect(behind).toHaveLength(0);
    // But the right wall near the corners is visible.
    expect(pieces.some((p) => p.ax === 10 && p.by <= 2)).toBe(true);
  });

  it('respects the radius', () => {
    const near = computeReveal(pillarRoom, walls, 2.5, 3.5, 2);
    expect(near.every((p) => p.dist <= 2)).toBe(true);
    expect(near.length).toBeLessThan(computeReveal(pillarRoom, walls, 2.5, 3.5, 20).length);
  });

  it('gives pieces stable keys across pulses', () => {
    const a = computeReveal(pillarRoom, walls, 2.5, 3.5, 20).map((p) => p.key);
    const b = computeReveal(pillarRoom, walls, 2.6, 3.4, 20).map((p) => p.key);
    expect(new Set(a).size).toBe(a.length);
    expect(a.filter((k) => b.includes(k)).length).toBeGreaterThan(a.length * 0.8);
  });
});
