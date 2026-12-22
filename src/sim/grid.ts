/** The level's tile grid. Out-of-bounds tiles count as solid rock. */
export class TileGrid {
  private readonly solid: Uint8Array;

  constructor(
    readonly width: number,
    readonly height: number,
    solid: Uint8Array,
  ) {
    if (solid.length !== width * height) throw new RangeError('grid size mismatch');
    this.solid = solid;
  }

  /** Builds a grid from text rows; `solidChars` are walls, everything else is floor. */
  static fromRows(rows: readonly string[], solidChars = '#'): TileGrid {
    const height = rows.length;
    const width = rows[0]?.length ?? 0;
    const solid = new Uint8Array(width * height);
    rows.forEach((row, y) => {
      if (row.length !== width)
        throw new RangeError(`row ${y} has length ${row.length}, expected ${width}`);
      for (let x = 0; x < width; x++)
        solid[y * width + x] = solidChars.includes(row[x] ?? '#') ? 1 : 0;
    });
    return new TileGrid(width, height, solid);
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

  index(tx: number, ty: number): number {
    return ty * this.width + tx;
  }
}
