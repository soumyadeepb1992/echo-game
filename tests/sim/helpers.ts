import { TileGrid } from '../../src/sim/grid';
import { parseLevel, type CreatureSpec, type ParsedLevel } from '../../src/sim/level';

export const grid = (...rows: string[]): TileGrid => TileGrid.fromRows(rows);

export function level(
  rows: string[],
  creatures: CreatureSpec[] = [],
  botRoute: unknown[] = [{ do: 'ping' }],
): ParsedLevel {
  return parseLevel({
    id: 'test',
    name: 'Test',
    twist: 'A level made for a unit test.',
    par: 3,
    tiles: rows,
    creatures,
    botRoute,
  });
}
