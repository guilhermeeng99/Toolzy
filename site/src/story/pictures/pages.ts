// Four pages that are dealt out, put on one pile, squeezed smaller and locked.

import {
  type Area,
  BLUE,
  COVER,
  type Cell,
  DEEP,
  HAZE,
  INK,
  type Layer,
  type Moment,
  PAPER,
  type Picture,
  SKY,
  TILES,
  type Tile,
  clamp,
  layersBy,
  range,
  smooth,
  traceOutline,
} from "../tiles.ts";
import {
  clamp01,
  dealtAt,
  lerp,
  liftedAt,
  lockedAt,
  mergedAt,
  ramp,
  snap,
  squeezedAt,
} from "../timeline.ts";

export const PAGE = { cols: 15, rows: 20, count: 4 };
const PER_PAGE = PAGE.cols * PAGE.rows;
const GAP = 3;
const SQUEEZE = 0.66;

/** Right edge of each written line, page by page; 0 leaves the row empty. */
const LINES: readonly (readonly number[])[] = [
  [0, 0, 9, 9, 0, 0, 13, 0, 12, 0, 13, 0, 8, 0, 13, 0, 11, 0, 6, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 13, 0, 11, 0, 13, 0, 7, 0],
  [0, 0, 13, 0, 11, 0, 13, 0, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 7, 0, 13, 0, 12, 0, 13, 0, 5, 0, 13, 0, 10, 0, 0, 0, 0, 0],
];

/** What a page has besides lines: a picture, a chart, a stamp. */
function figure(page: number, c: number, r: number): number {
  if (page === 1 && r >= 2 && r <= 9 && c >= 2 && c <= 12) {
    return r >= 9 - Math.max(0, 5 - Math.abs(c - 5) * 1.2, 3.4 - Math.abs(c - 10)) ? DEEP : HAZE;
  }
  if (page === 2 && r >= 11 && r <= 17 && c >= 2 && c <= 12 && c % 3 !== 1) {
    return r >= 17 - [2, 4, 3, 6][Math.floor((c - 2) / 3)] ? BLUE : -1;
  }
  if (page === 3 && Math.hypot(c - 10, r - 16) < 2.4) return SKY;
  return -1;
}

function pageTone(page: number, c: number, r: number): number {
  const drawn = figure(page, c, r);
  if (drawn >= 0) return drawn;
  const written = c >= 2 && c < LINES[page][r];
  if (!written) return PAPER;
  return page === 0 && r < 4 ? BLUE : INK;
}

export const PAGE_CELLS: readonly (Cell & { page: number })[] = Array.from(
  { length: TILES },
  (_, i) => {
    const page = Math.floor(i / PER_PAGE);
    const [c, r] = [i % PAGE.cols, Math.floor((i % PER_PAGE) / PAGE.cols)];
    return { page, c, r, tone: pageTone(page, c, r) };
  },
);

/** A padlock on the page's own grid: `#` body, `o` shackle, `.` keyhole. */
const LOCK = [
  "..ooooo..",
  ".oo...oo.",
  ".oo...oo.",
  ".oo...oo.",
  "#########",
  "#########",
  "####.####",
  "####.####",
  "#########",
  "#########",
];
const LOCK_AT = { c: 3, r: 5 };
const lockCells = LOCK.flatMap((row, r) =>
  [...row].flatMap((mark, c) =>
    mark === "." ? [] : [{ c: c + LOCK_AT.c, r: r + LOCK_AT.r, shackle: mark === "o" }],
  ),
);
const BACK = PAGE.count - 1;
/**
 * Per slot: its place in the lock, or -1. The lock is made of the tiles of the last page that lie
 * right behind it, where the pile hides them.
 */
const partOf = new Int16Array(TILES).fill(-1);
lockCells.forEach(({ c, r }, part) => {
  partOf[BACK * PER_PAGE + r * PAGE.cols + c] = part;
});
/** The rows of the lock set off one after the other, the lowest first. Shares of `locked`. */
const LOCK_STEP = 0.025;
const LOCK_TRIP = 0.5;
const setsOff = (r: number) => (LOCK.length - (r - LOCK_AT.r)) * LOCK_STEP;
/** Where each column of it turns round: past the edge of the last page, a little closed up. */
const turnsAt = (c: number) => PAGE.cols + 0.2 + (c - LOCK_AT.c) * 0.92;
const BARE = { left: 2, right: 12, top: 3, bottom: 16 };

/** The front page and the lock on it: the tiles that leave the pile last. */
export const FRONT_TILES = PER_PAGE + lockCells.length;
export const isFront = (slot: number) => PAGE_CELLS[slot].page === 0 || partOf[slot] >= 0;
/** The column of the front page a tile of it is on. */
export const frontCol = (slot: number) => lockCells[partOf[slot]]?.c ?? PAGE_CELLS[slot].c;
export const frontRow = (slot: number) => lockCells[partOf[slot]]?.r ?? PAGE_CELLS[slot].r;

/** The pages, each one solid, from the back one to the front one. */
const UNLOCKED: readonly Layer[] = layersBy(
  (slot) => BACK - PAGE_CELLS[slot].page,
  [true, true, true, true],
);
/**
 * The same while the lock goes on, by how many of its rows have come round to the front. The others
 * are still behind the pile, so they can only come into view past its edge.
 */
const LOCKING: readonly (readonly Layer[])[] = range(LOCK.length + 1).map((round) =>
  layersBy(
    (slot) => {
      const lock = lockCells[partOf[slot]];
      if (!lock) return PAGE.count - PAGE_CELLS[slot].page;
      return LOCK_AT.r + LOCK.length - lock.r <= round ? PAGE.count + 1 : 0;
    },
    [false, true, true, true, true, false],
  ),
);

interface Frame {
  x: number;
  y: number;
  cell: number;
  angle: number;
}

/** Largest cell with which the dealt pages fit in `area`, in `cols` columns. */
function dealtCell(area: Area, cols: number): number {
  const wide = cols * (PAGE.cols + GAP) - GAP;
  const tall = (PAGE.count / cols) * (PAGE.rows + GAP) - GAP;
  return Math.max(0.5, Math.min(area.w / wide, area.h / tall));
}

export class Pages implements Picture {
  /** Middle of each page when dealt, and of the pile. */
  readonly dealt: { x: number; y: number }[];
  readonly pile: { x: number; y: number };
  readonly cell: number;
  readonly pileCell: number;
  /** The pile before it is squeezed. */
  readonly outline: Area;
  private readonly start: { x: number; y: number };
  private readonly frames: Frame[] = Array.from({ length: PAGE.count }, () => ({
    x: 0,
    y: 0,
    cell: 1,
    angle: 0,
  }));
  private locked = 0;
  private piled = 0;
  private squeezed = 0;
  private lifted = 0;
  /** Where the pile goes to have the film pulled out of it: as tall as the film, in its middle. */
  private lead = { y: 0, cell: 1 };

  /** `above` is the height the pile's first name needs over it, `from` where the pages start. */
  constructor(area: Area, above: number, from: { x: number; y: number }) {
    // Two by two, or all in one row when that makes them larger.
    const cols = dealtCell(area, 4) > dealtCell(area, 2) ? 4 : 2;
    const rows = PAGE.count / cols;
    this.cell = dealtCell(area, cols);
    const middle = area.y + area.h / 2;
    this.pile = { x: area.x + area.w / 2, y: middle + above / 2 };
    this.pileCell = Math.max(
      0.5,
      Math.min(area.w / 19, (area.h - above) / (PAGE.rows + BACK), this.cell * 1.6),
    );
    const [w, h] = [(PAGE.cols + BACK) * this.pileCell, (PAGE.rows + BACK) * this.pileCell];
    this.outline = { x: this.pile.x - w / 2, y: this.pile.y - h / 2, w, h };
    this.start = from;
    this.dealt = Array.from({ length: PAGE.count }, (_, page) => ({
      x: this.pile.x + ((page % cols) - (cols - 1) / 2) * (PAGE.cols + GAP) * this.cell,
      y: middle + (Math.floor(page / cols) - (rows - 1) / 2) * (PAGE.rows + GAP) * this.cell,
    }));
  }

  /** Tells the pile how tall the film is and where it goes, so the film can hide behind it. */
  leadTo(film: { middle: number; height: number }): void {
    this.lead = { y: film.middle, cell: film.height / PAGE.rows };
  }

  get layers(): readonly Layer[] {
    if (this.locked === 0) return UNLOCKED;
    // A row is right at its turning point, clear of the pile, when it changes sides.
    const round = Math.floor((this.locked - LOCK_TRIP / 2) / LOCK_STEP);
    return LOCKING[clamp(round, 0, LOCK.length)];
  }

  /** Lower edge of the pile once it is squeezed. */
  get squeezedBottom(): number {
    return this.pile.y + (this.outline.h / 2) * SQUEEZE;
  }

  prepare(m: Moment): void {
    this.locked = lockedAt(m.s);
    this.piled = mergedAt(m.s);
    this.squeezed = squeezedAt(m.s);
    this.lifted = liftedAt(m.s);
    for (let page = 0; page < PAGE.count; page++) {
      const frame = this.frames[page];
      const deal = ramp(dealtAt(m.s), page * 0.17, page * 0.17 + 0.42);
      const pile = snap(this.piled, page * 0.1, page * 0.1 + 0.7);
      const to = this.dealt[page];
      const cell =
        lerp(this.cell, this.pileCell, smooth(clamp01(pile))) * lerp(1, SQUEEZE, this.squeezed);
      const lift = Math.sin(Math.PI * deal) * this.cell * 7;
      frame.x = lerp(lerp(this.start.x, to.x, deal), this.pile.x + (page - BACK / 2) * cell, pile);
      frame.y = lerp(
        lerp(this.start.y, to.y, deal) - lift,
        this.pile.y - (page - BACK / 2) * cell,
        pile,
      );
      frame.cell = cell;
      frame.angle =
        (1 - deal) * (page % 2 === 0 ? -0.5 : 0.4) +
        Math.sin(Math.PI * clamp01(pile)) * 0.08 * (page - 1.5);
      this.lift(frame);
    }
  }

  /** The pile becomes one sheet and moves to where the film will be. */
  private lift(frame: Frame): void {
    frame.x = lerp(frame.x, this.pile.x, this.lifted);
    frame.y = lerp(frame.y, this.lead.y, this.lifted);
    frame.cell = lerp(frame.cell, this.lead.cell, this.lifted);
  }

  mark(ctx: CanvasRenderingContext2D, shown: number): void {
    const drawn = ramp(this.squeezed, 0, 0.7) * shown;
    if (drawn > 0) traceOutline(ctx, this.outline, drawn);
  }

  place(slot: number, out: Tile): void {
    const { page, c, r, tone } = PAGE_CELLS[slot];
    this.onPage(this.frames[page], c, r, out);
    out.tone =
      page === 0 && this.locked > 0 && isBare(c, r) ? this.clearing(c, r, tone, out) : tone;
    if (partOf[slot] >= 0 && this.locked > 0) this.toLock(partOf[slot], out);
  }

  /** Puts cell `c`, `r` of a page on the screen. */
  private onPage(frame: Frame, c: number, r: number, out: Tile): void {
    const [cos, sin] = [Math.cos(frame.angle), Math.sin(frame.angle)];
    const x = (c + 0.5 - PAGE.cols / 2) * frame.cell;
    const y = (r + 0.5 - PAGE.rows / 2) * frame.cell;
    out.x = frame.x + x * cos - y * sin;
    out.y = frame.y + x * sin + y * cos;
    out.size = frame.cell * COVER;
    out.angle = frame.angle;
    out.flip = 1;
  }

  /** The writing under the lock turns over to blank paper, so the lock stands out. */
  private clearing(c: number, r: number, tone: number, out: Tile): number {
    const k = ramp(this.locked, (r / PAGE.rows) * 0.2, (r / PAGE.rows) * 0.2 + 0.25);
    if (tone !== PAPER) out.flip = Math.abs(Math.cos(Math.PI * k));
    return k < 0.5 ? tone : PAPER;
  }

  /** Out from behind the pile on the right, then round to the front. */
  private toLock(part: number, out: Tile): void {
    const { c, r, shackle } = lockCells[part];
    const k = ramp(this.locked, setsOff(r), setsOff(r) + LOCK_TRIP);
    if (k === 0) return;
    const { x, y } = out;
    this.onPage(this.frames[0], c, r, out);
    // The shackle waits open above the body and drops in last.
    if (shackle) out.y -= (1 - snap(this.locked, 0.78, 1)) * 3 * out.size;
    const { cell } = this.frames[BACK];
    const swing = x + (turnsAt(c) - c) * cell - (x + out.x) / 2;
    out.x = lerp(x, out.x, k) + Math.sin(Math.PI * k) * swing;
    out.y = lerp(y, out.y, k);
    out.tone = BLUE;
  }
}

const isBare = (c: number, r: number) =>
  c >= BARE.left && c <= BARE.right && r >= BARE.top && r <= BARE.bottom;
