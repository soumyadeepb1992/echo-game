import { describe, expect, it } from 'vitest';
import { lineOfSight, wallsBetween } from '../../src/sim/raycast';
import { grid } from './helpers';

const room = grid('#######', '#.....#', '#..#..#', '#.....#', '#######');

describe('lineOfSight', () => {
  it('is clear across open floor', () => {
    expect(lineOfSight(room, 1.5, 1.5, 5.5, 1.5)).toBe(true);
    expect(lineOfSight(room, 1.5, 1.5, 2.5, 3.5)).toBe(true);
    // This diagonal clips the pillar at (3, 2).
    expect(lineOfSight(room, 1.5, 1.5, 5.5, 3.5)).toBe(false);
  });

  it('is blocked by a wall in between', () => {
    expect(lineOfSight(room, 1.5, 2.5, 5.5, 2.5)).toBe(false);
  });

  it('is blocked by a diagonal pinhole between two walls', () => {
    const g = grid('####', '#.##', '##.#', '####');
    expect(lineOfSight(g, 1.5, 1.5, 2.5, 2.5)).toBe(false);
  });

  it('is symmetric', () => {
    for (const [ax, ay, bx, by] of [
      [1.2, 1.7, 5.3, 3.1],
      [1.5, 2.5, 5.5, 2.5],
      [2.1, 3.4, 4.8, 1.2],
    ] as const) {
      expect(lineOfSight(room, ax, ay, bx, by)).toBe(lineOfSight(room, bx, by, ax, ay));
    }
  });
});

describe('wallsBetween', () => {
  it('counts separate walls crossed', () => {
    const g = grid('.#.#.');
    expect(wallsBetween(g, 0.5, 0.5, 2.5, 0.5)).toBe(1);
    expect(wallsBetween(g, 0.5, 0.5, 4.5, 0.5)).toBe(2);
    expect(wallsBetween(g, 0.5, 0.5, 0.9, 0.5)).toBe(0);
  });

  it('counts a thick wall once', () => {
    expect(wallsBetween(grid('.###.'), 0.5, 0.5, 4.5, 0.5)).toBe(1);
  });
});
