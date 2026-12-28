// A folder with two files in it, side by side: the sound and the words that came out of it.
import {
  type Area,
  BLUE,
  COVER,
  type Cell,
  DEEP,
  HAZE,
  INK,
  type Moment,
  PAPER,
  type Picture,
  SKY,
  type Tile,
  cellFor,
  withSpares,
} from "../tiles.ts";

export const FOLDER = { cols: 48, rows: 25 };
/** The two files, as columns of the folder. */
export const FILES = [
  { left: 14, right: 27 },
  { left: 31, right: 44 },
] as const;
/** The tab, the back of the folder and its front, by the row where each starts. */
const TAB = { top: 6, right: 11 };
const BACK_TOP = 8;
const FRONT_TOP = 15;

const SOUND = [3, 7, 4, 9, 5, 2];
const LINES = [10, 8, 10, 6];

/** The file at the left holds sound bars, the other one lines of writing. */
function fileTone(file: number, c: number, r: number): number {
  // The folded corner.
  if (c - r > 9) return -1;
  if (c > 9 && r < 4) return HAZE;
  if (file === 0) {
    const bar = SOUND[(c - 1) / 2];
    return bar && Math.abs(r - 8) <= bar / 2 ? BLUE : PAPER;
  }
  const line = LINES[(r - 4) / 3] ?? 0;
  return c >= 2 && c < 2 + line ? INK : PAPER;
}

/** Rounds the two lower corners of the front by one tile. */
const isCorner = (c: number, r: number) =>
  r === FOLDER.rows - 1 && (c === 0 || c === FOLDER.cols - 1);

function folderTone(c: number, r: number): number {
  if (r >= FRONT_TOP) return isCorner(c, r) ? -1 : BLUE;
  const file = FILES.findIndex(({ left, right }) => c >= left && c <= right);
  const tone = file < 0 ? -1 : fileTone(file, c - FILES[file].left, r);
  if (tone >= 0) return tone;
  if (r >= BACK_TOP) return DEEP;
  return r >= TAB.top && c <= TAB.right ? DEEP : -1;
}

export const FOLDER_CELLS: readonly Cell[] = withSpares(
  Array.from({ length: FOLDER.cols * FOLDER.rows }, (_, i) => {
    const [c, r] = [i % FOLDER.cols, Math.floor(i / FOLDER.cols)];
    return { c, r, tone: folderTone(c, r) };
  }).filter(({ tone }) => tone >= 0),
);

/** Which slots fill up first: the folder from the bottom, then one file after the other. */
export const folderKeys = Float32Array.from(FOLDER_CELLS, ({ c, r }) => {
  const file = FILES.findIndex(({ left, right }) => c >= left && c <= right);
  if (r >= FRONT_TOP || file < 0) return (FOLDER.rows - r) / FOLDER.rows + c / 4000;
  return 2 + file + (FOLDER.rows - r) / FOLDER.rows + c / 4000;
});

export class Folder implements Picture {
  readonly cell: number;
  readonly left: number;
  readonly top: number;

  constructor(area: Area) {
    this.cell = cellFor(area, FOLDER.cols, FOLDER.rows);
    this.left = area.x + (area.w - FOLDER.cols * this.cell) / 2;
    this.top = area.y + (area.h - FOLDER.rows * this.cell) / 2;
  }

  prepare(_: Moment): void {}

  place(slot: number, out: Tile): void {
    const { c, r, tone } = FOLDER_CELLS[slot];
    out.x = this.left + (c + 0.5) * this.cell;
    out.y = this.top + (r + 0.5) * this.cell;
    out.size = this.cell * COVER;
    out.angle = 0;
    out.tone = tone;
    out.flip = 1;
  }
}
