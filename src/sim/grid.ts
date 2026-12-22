/** What a tile is made of. Solid tiles block movement, pulses and (partly) sound. */
export const Tile = {
  Floor: 0,
  Wall: 1,
  /** Walkable, but every step splashes loudly (spec 5). */
  Water: 2,
  /** Walkable nook: standing still inside it, creatures can't catch you (spec 5). */
  Alcove: 3,
  /** Solid; reflects pulses once (spec 5). */
  Crystal: 4,
  /** Solid until its lever is pulled. */
  Door: 5,
  /** Solid until the player arrives with a key. */
  LockedDoor: 6,
} as const;
export type Tile = (typeof Tile)[keyof typeof Tile];

/** Characters in level rows → tile material. Anything else is floor (items sit on floor). */
const CHAR_TILE: Readonly<Record<string, Tile>> = {
  '#': Tile.Wall,
  '~': Tile.Water,
  h: Tile.Alcove,
  C: Tile.Crystal,
  D: Tile.Door,
  X: Tile.LockedDoor,
};

const SOLID_BY_DEFAULT = new Set<Tile>([Tile.Wall, Tile.Crystal, Tile.Door, Tile.LockedDoor]);

/**
 * The level's tile grid. Out-of-bounds tiles count as solid rock. Doors can open at run time
 * (`setSolid`), so anything derived from solidity must check `version`.
 */
export class TileGrid {
  private readonly solid: Uint8Array;
  private readonly tiles: Uint8Array;
  /** Bumped whenever solidity changes (a door opens). */
  version = 0;

  constructor(
    readonly width: number,
    readonly height: number,
    tiles: Uint8Array,
  ) {
    if (tiles.length !== width * height) throw new RangeError('grid size mismatch');
    this.tiles = tiles;
    this.solid = tiles.map((t) => (SOLID_BY_DEFAULT.has(t as Tile) ? 1 : 0));
  }

  /** Builds a grid from text rows (see CHAR_TILE); `solidChars` are extra wall characters. */
  static fromRows(rows: readonly string[], solidChars = '#'): TileGrid {
    const height = rows.length;
    const width = rows[0]?.length ?? 0;
    const tiles = new Uint8Array(width * height);
    rows.forEach((row, y) => {
      if (row.length !== width)
        throw new RangeError(`row ${y} has length ${row.length}, expected ${width}`);
      for (let x = 0; x < width; x++) {
        const ch = row[x] ?? '#';
        tiles[y * width + x] = solidChars.includes(ch) ? Tile.Wall : (CHAR_TILE[ch] ?? Tile.Floor);
      }
    });
    return new TileGrid(width, height, tiles);
  }

  /** An independent copy (doors open per simulation, never in the shared level). */
  clone(): TileGrid {
    const copy = new TileGrid(this.width, this.height, this.tiles.slice());
    copy.solid.set(this.solid);
    copy.version = this.version;
    return copy;
  }

  inBounds(tx: number, ty: number): boolean {
    return tx >= 0 && ty >= 0 && tx < this.width && ty < this.height;
  }

  isSolid(tx: number, ty: number): boolean {
    if (!this.inBounds(tx, ty)) return true;
    return this.solid[ty * this.width + tx] === 1;
  }

  isWalkable(tx: number, ty: number): boolean {
    return !this.isSolid(tx, ty);
  }

  /** Is the world point (x, y) inside a solid tile? */
  isSolidAt(x: number, y: number): boolean {
    return this.isSolid(Math.floor(x), Math.floor(y));
  }

  /** The material of a tile (out of bounds = wall). */
  tileAt(tx: number, ty: number): Tile {
    if (!this.inBounds(tx, ty)) return Tile.Wall;
    return this.tiles[ty * this.width + tx] as Tile;
  }

  tileAtPoint(x: number, y: number): Tile {
    return this.tileAt(Math.floor(x), Math.floor(y));
  }

  /** Opens (or closes) a door tile. */
  setSolid(tx: number, ty: number, solid: boolean): void {
    if (!this.inBounds(tx, ty)) return;
    const i = ty * this.width + tx;
    const v = solid ? 1 : 0;
    if (this.solid[i] === v) return;
    this.solid[i] = v;
    this.version++;
  }

  index(tx: number, ty: number): number {
    return ty * this.width + tx;
  }
}
