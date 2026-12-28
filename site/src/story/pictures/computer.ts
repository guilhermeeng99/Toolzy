// A computer with a folder on its screen: the sound file is in it, and the words that came out
// of it drop in as a second file.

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
  type Tile,
  cellFor,
  layersBy,
  range,
  withSpares,
} from "../tiles.ts";
import { clamp01, droppedAt, lerp, snap } from "../timeline.ts";

export const COMPUTER = { cols: 50, rows: 37 };
const FRAME = { rows: 32, thick: 2 };
/** The part of the frame that is screen, in cells. */
export const SCREEN = {
  left: FRAME.thick,
  top: FRAME.thick,
  right: COMPUTER.cols - FRAME.thick,
  bottom: FRAME.rows - FRAME.thick,
};
const NECK = { cols: 8, rows: 3 };
const FOOT = { cols: 20, rows: 2 };
const TASKBAR = SCREEN.bottom - 2;

const FILE = { cols: 12, rows: 13 };
/** The folder: its left edge and width, and the rows where its tab, back and front start. */
const FOLDER = { left: 6, cols: 38, tab: 12, back: 14, front: 18, end: 27 };
const TAB_COLS = 8;
/** The old file and the new one: the columns they start at, and the row where both rest. */
export const FILES = { left: [15, 30], cols: FILE.cols, top: 10 } as const;
/** How many rows above its place the new file waits. */
const LIFT = 7.5;
const TILT = -0.12;

/** What a tile is part of. Also the order in which the computer is put together. */
export const PARTS = ["stand", "frame", "taskbar", "back", "front", "old", "new"] as const;
type Part = (typeof PARTS)[number];

const SOUND = [3, 5, 1, 5, 3];
/** Length of each written line, by row. */
const LINES: Record<number, number> = { 2: 6, 4: 8, 6: 7, 8: 8, 10: 5 };

const within = (x: number, from: number, length: number) => x >= from && x < from + length;

/** One cell of a sheet with a folded corner: sound bars on the old file, writing on the new. */
function fileTone(part: "old" | "new", c: number, r: number): number {
  const fold = c - (FILE.cols - 3);
  if (fold > r) return -1;
  if (fold >= 0 && r < 3) return HAZE;
  if (part === "new") return within(c, 2, LINES[r] ?? 0) ? INK : PAPER;
  const bar = c % 2 === 1 ? 0 : (SOUND[c / 2 - 1] ?? 0);
  return Math.abs(r - 4) <= bar / 2 - 0.5 ? BLUE : PAPER;
}

function frameTone(c: number, r: number): number {
  const [across, down] = [Math.min(c, COMPUTER.cols - 1 - c), Math.min(r, FRAME.rows - 1 - r)];
  const corner = across === 0 && down === 0;
  return !corner && down >= 0 && (across < FRAME.thick || down < FRAME.thick) ? INK : -1;
}

function standTone(c: number, r: number): number {
  const down = r - FRAME.rows;
  if (down < 0) return -1;
  const { cols } = down < NECK.rows ? NECK : FOOT;
  return within(c, (COMPUTER.cols - cols) / 2, cols) ? INK : -1;
}

function taskbarTone(c: number, r: number): number {
  if (r < TASKBAR || r >= SCREEN.bottom || !within(c, SCREEN.left, SCREEN.right - SCREEN.left))
    return -1;
  return within(c, SCREEN.left + 1, 2) ? BLUE : HAZE;
}

function backTone(c: number, r: number): number {
  // Nobody ever sees the part behind the old file.
  if (within(c, FILES.left[0], FILE.cols) && fileTone("old", c - FILES.left[0], r - FILES.top) >= 0)
    return -1;
  const tab = r >= FOLDER.tab && within(c, FOLDER.left, TAB_COLS);
  const back = r >= FOLDER.back && within(c, FOLDER.left, FOLDER.cols);
  return r < FOLDER.front && (tab || back) ? DEEP : -1;
}

function frontTone(c: number, r: number): number {
  const across = Math.min(c - FOLDER.left, FOLDER.left + FOLDER.cols - 1 - c);
  if (across < 0 || r < FOLDER.front || r >= FOLDER.end) return -1;
  return across === 0 && r === FOLDER.end - 1 ? -1 : BLUE;
}

const filePart = (part: "old" | "new", rows: number) => (c: number, r: number) => {
  const [x, y] = [c - FILES.left[part === "old" ? 0 : 1], r - FILES.top];
  return within(x, 0, FILE.cols) && within(y, 0, rows) ? fileTone(part, x, y) : -1;
};

const TONES: Record<Part, (c: number, r: number) => number> = {
  stand: standTone,
  frame: frameTone,
  taskbar: taskbarTone,
  back: backTone,
  front: frontTone,
  // The front of the folder hides the rest of it.
  old: filePart("old", FOLDER.front - FILES.top),
  new: filePart("new", FILE.rows),
};

export const COMPUTER_CELLS: readonly (Cell & { part: Part })[] = withSpares(
  PARTS.flatMap((part) =>
    range(COMPUTER.cols * COMPUTER.rows)
      .map((i) => ({ part, c: i % COMPUTER.cols, r: Math.floor(i / COMPUTER.cols) }))
      .map((cell) => ({ ...cell, tone: TONES[part](cell.c, cell.r) }))
      .filter(({ tone }) => tone >= 0),
  ),
);

const rowsUp = (r: number, c: number) => (COMPUTER.rows - r) * 100 + c;

/** Which places fill up first: from the foot up, then the folder, and the new file last. */
export const computerKeys = Float32Array.from(
  COMPUTER_CELLS,
  ({ part, c, r }) => PARTS.indexOf(part) * 1e4 + rowsUp(r, c),
);

/** Which tiles leave first: the folder from its lowest row, then the files, the frame last. */
const PACKED: readonly Part[] = ["front", "back", "taskbar", "new", "old", "stand", "frame"];
export const packingKeys = Float32Array.from(
  COMPUTER_CELLS,
  ({ part, c, r }) => PACKED.indexOf(part) * 1e4 + rowsUp(r, c),
);

export class Computer implements Picture {
  /** The new file slips in between the back and the front of the folder. */
  readonly layers = layersBy(
    (slot) => ["new", "front"].indexOf(COMPUTER_CELLS[slot].part) + 1,
    [false, true, true],
  );
  readonly cell: number;
  readonly left: number;
  readonly top: number;
  private dropped = 0;
  private sway = 0;

  constructor(area: Area) {
    this.cell = cellFor(area, COMPUTER.cols, COMPUTER.rows);
    this.left = area.x + (area.w - COMPUTER.cols * this.cell) / 2;
    this.top = area.y + (area.h - COMPUTER.rows * this.cell) / 2;
  }

  prepare(m: Moment): void {
    this.dropped = snap(droppedAt(m.s), 0, 1);
    this.sway = Math.sin(m.time * 2) * 0.25 * m.life * (1 - clamp01(this.dropped));
  }

  place(slot: number, out: Tile): void {
    const { part, c, r, tone } = COMPUTER_CELLS[slot];
    let [x, y] = [c + 0.5, r + 0.5];
    out.angle = 0;
    if (part === "new") {
      out.angle = lerp(TILT, 0, clamp01(this.dropped));
      const [cos, sin] = [Math.cos(out.angle), Math.sin(out.angle)];
      const middle = { x: FILES.left[1] + FILE.cols / 2, y: FILES.top + FILE.rows / 2 };
      const [dx, dy] = [x - middle.x, y - middle.y];
      x = middle.x + dx * cos - dy * sin;
      y = middle.y + dx * sin + dy * cos - (1 - this.dropped) * LIFT + this.sway;
    }
    out.x = this.left + x * this.cell;
    out.y = this.top + y * this.cell;
    out.size = this.cell * COVER;
    out.tone = tone;
    out.flip = 1;
  }
}
