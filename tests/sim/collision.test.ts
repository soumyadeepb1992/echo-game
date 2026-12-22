import { describe, expect, it } from 'vitest';
import { resolveCircle } from '../../src/sim/collision';
import { grid } from './helpers';

const g = grid('#####', '#...#', '#...#', '#...#', '#####');

describe('resolveCircle', () => {
  it('leaves a circle in open space alone', () => {
    const p = { x: 2.5, y: 2.5 };
    resolveCircle(g, p, 0.3);
    expect(p).toEqual({ x: 2.5, y: 2.5 });
  });

  it('pushes a circle out of a wall to exactly its radius', () => {
    const p = { x: 1.1, y: 2.5 };
    resolveCircle(g, p, 0.3);
    expect(p.x).toBeCloseTo(1.3, 9);
    expect(p.y).toBeCloseTo(2.5, 9);
  });

  it('resolves corners diagonally', () => {
    const p = { x: 1.1, y: 1.1 };
    resolveCircle(g, p, 0.3);
    expect(p.x).toBeCloseTo(1.3, 9);
    expect(p.y).toBeCloseTo(1.3, 9);
  });

  it('never ends inside a wall while sliding along it', () => {
    const p = { x: 1.3, y: 2.0 };
    for (let i = 0; i < 100; i++) {
      p.x -= 0.05; // pushing into the left wall
      p.y += 0.01; // while moving down: should slide
      resolveCircle(g, p, 0.3);
      expect(p.x).toBeGreaterThanOrEqual(1.3 - 1e-9);
    }
    expect(p.y).toBeGreaterThan(2.5);
  });
});
