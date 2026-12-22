import { describe, expect, it } from 'vitest';
import { canHear, type Noise } from '../../src/sim/noise';
import { grid } from './helpers';

const noise = (x: number, y: number, radius: number): Noise => ({ x, y, radius, source: 'ping' });

describe('canHear', () => {
  const open = grid('############', '#..........#', '############');

  it('hears within the radius in open space, not beyond', () => {
    expect(canHear(open, noise(1.5, 1.5, 4), 5.4, 1.5)).toBe(true);
    expect(canHear(open, noise(1.5, 1.5, 4), 5.6, 1.5)).toBe(false);
  });

  it('halves the radius for each wall in between (spec 3.3)', () => {
    const walled = grid('#########', '#...#...#', '#########');
    // 4 tiles apart through 1 wall: needs radius ≥ 8
    expect(canHear(walled, noise(1.5, 1.5, 7), 5.5, 1.5)).toBe(false);
    expect(canHear(walled, noise(1.5, 1.5, 8), 5.5, 1.5)).toBe(true);
  });

  it('travels round corners by walking distance', () => {
    const corner = grid('#####', '#...#', '###.#', '#...#', '#####');
    // Straight line crosses a wall, but the way round (≈4.8 tiles) is within 6
    expect(canHear(corner, noise(1.5, 1.5, 6), 1.5, 3.5)).toBe(true);
    expect(canHear(corner, noise(1.5, 1.5, 3), 1.5, 3.5)).toBe(false);
  });
});
