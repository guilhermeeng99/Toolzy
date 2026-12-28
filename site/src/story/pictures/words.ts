// The transcript: under every word of the real sentence lies a small block of tiles.
import { COVER, FLAT, type Moment, PAPER, type Picture, TILES, type Tile } from "../tiles.ts";

/** Where a word of the sentence landed on the page, in px. */
export interface WordBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const ROWS = 6;

interface Block extends WordBox {
  cols: number;
  /** Tiles before this block. */
  first: number;
}

/** The smallest number of rows per word that keeps the whole sentence within the tiles. */
export function blocksFor(
  words: readonly WordBox[],
  rows = ROWS,
): { blocks: Block[]; rows: number } {
  let first = 0;
  const blocks = words.map((word) => {
    const cols = Math.max(1, Math.round(word.w / (word.h / rows)));
    const block = { ...word, cols, first };
    first += cols * rows;
    return block;
  });
  return first <= TILES || rows === 1 ? { blocks, rows } : blocksFor(words, rows - 1);
}

export class Words implements Picture {
  readonly layers = FLAT;
  /** Per slot: its word, and where it sits in the block. */
  readonly word = new Int16Array(TILES);
  readonly col = new Int16Array(TILES);
  readonly row = new Int16Array(TILES);
  /** Reading order. */
  readonly keys = new Float32Array(TILES);
  private readonly blocks: Block[];
  private readonly rows: number;

  constructor(words: readonly WordBox[]) {
    const { blocks, rows } = blocksFor(words);
    this.blocks = blocks;
    this.rows = rows;
    const used = blocks.reduce((sum, { cols }) => sum + cols * rows, 0);
    for (let i = 0; i < TILES; i++) {
      const at = i < used ? i : (i * 7919) % used;
      const word = blocks.findIndex(({ first, cols }) => at < first + cols * rows);
      const inside = at - blocks[word].first;
      this.keys[i] = at;
      this.word[i] = word;
      this.col[i] = inside % blocks[word].cols;
      this.row[i] = Math.floor(inside / blocks[word].cols);
    }
  }

  prepare(_: Moment): void {}

  place(slot: number, out: Tile): void {
    const { x, y, w, h, cols } = this.blocks[this.word[slot]];
    const [across, down] = [w / cols, h / this.rows];
    out.x = x + (this.col[slot] + 0.5) * across;
    out.y = y + (this.row[slot] + 0.5) * down;
    out.size = Math.min(across, down) * COVER;
    out.angle = 0;
    out.tone = PAPER;
    out.flip = 1;
  }
}
