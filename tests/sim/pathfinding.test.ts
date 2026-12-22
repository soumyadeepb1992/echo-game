import { describe, expect, it } from 'vitest';
import { findPath, pathDistance } from '../../src/sim/pathfinding';
import { grid } from './helpers';

const maze = grid('#######', '#.....#', '#####.#', '#.....#', '#######');

describe('findPath', () => {
  it('finds a straight path', () => {
    expect(findPath(maze, [1, 1], [4, 1])).toEqual([
      [1, 1],
      [2, 1],
      [3, 1],
      [4, 1],
    ]);
  });

  it('goes round walls', () => {
    const path = findPath(maze, [1, 1], [1, 3]);
    expect(path?.[0]).toEqual([1, 1]);
    expect(path?.at(-1)).toEqual([1, 3]);
    expect(path).toContainEqual([5, 2]);
  });

  it('does not cut wall corners diagonally', () => {
    const path = findPath(maze, [4, 1], [4, 3]) ?? [];
    for (let i = 1; i < path.length; i++) {
      const [x0, y0] = path[i - 1] as [number, number];
      const [x1, y1] = path[i] as [number, number];
      if (x0 !== x1 && y0 !== y1) {
        expect(maze.isWalkable(x1, y0) && maze.isWalkable(x0, y1)).toBe(true);
      }
    }
  });

  it('returns null when unreachable or blocked', () => {
    const split = grid('#####', '#.#.#', '#####');
    expect(findPath(split, [1, 1], [3, 1])).toBeNull();
    expect(findPath(split, [1, 1], [2, 1])).toBeNull();
  });

  it('is deterministic', () => {
    const open = grid('########', '#......#', '#......#', '#......#', '########');
    expect(findPath(open, [1, 1], [6, 3])).toEqual(findPath(open, [1, 1], [6, 3]));
  });
});

describe('pathDistance', () => {
  it('measures walking distance and respects the limit', () => {
    expect(pathDistance(maze, [1, 1], [4, 1], 10)).toBe(3);
    expect(pathDistance(maze, [1, 1], [1, 3], 100)).toBeGreaterThan(8);
    expect(pathDistance(maze, [1, 1], [1, 3], 3)).toBe(Infinity);
  });
});
