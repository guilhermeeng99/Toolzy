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
  TILES,
  type Tile,
  smooth,
  traceCorners,
} from "../tiles.ts";
// Four pages that are dealt out, put on one pile, squeezed smaller and locked.
import { clamp01, dealtAt, lerp, lockedAt, mergedAt, ramp, snap, squeezedAt } from "../timeline.ts";

export const PAGE = { cols: 15, rows: 20, count: 4 };
const PER_PAGE = PAGE.cols * PAGE.rows;
const range = (length: number) => Array.from({ length }, (_, i) => i);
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
/** Each page hides what is behind it until its own tiles are pulled out: the front one last. */
const UNTIL = [0.6, 0.38, 0.18];
/** The lock is made of tiles of the last page that the pile hides... */
const HIDDEN = range(TILES).filter((slot) => {
  const { page, c, r } = PAGE_CELLS[slot];
  return page === BACK && r >= BACK && c < PAGE.cols - BACK;
});
/** ...and they come out, row by row, from behind its right edge, which still shows. */
const EDGE = range(PER_PAGE).filter((slot) => PAGE_CELLS[slot].c >= PAGE.cols - BACK);
/** Per slot: its place in the lock, or -1. */
const partOf = new Int16Array(TILES).fill(-1);
lockCells.forEach((_, part) => {
  partOf[HIDDEN[part]] = part;
});
const BARE = { left: 2, right: 12, top: 3, bottom: 16 };

export const isLock = (slot: number) => partOf[slot] >= 0;

/** Slots from the back page to the front one, with the lock behind them or on top. */
const orderWith = (lock: number) => {
  const depth = (slot: number) => (partOf[slot] >= 0 ? lock : PAGE_CELLS[slot].page);
  return Int16Array.from(range(TILES)).sort((a, b) => depth(b) - depth(a) || a - b);
};
const UNLOCKED = orderWith(BACK);
const LOCKED = orderWith(-1);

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
  private readonly backs: Record<"locked" | "unlocked", NonNullable<Picture["covers"]>>;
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

  constructor(area: Area, from: { x: number; y: number }) {
    // Two by two, or all in one row when that makes them larger.
    const cols = dealtCell(area, 4) > dealtCell(area, 2) ? 4 : 2;
    const rows = PAGE.count / cols;
    this.cell = dealtCell(area, cols);
    this.pile = { x: area.x + area.w / 2, y: area.y + area.h / 2 };
    this.pileCell = Math.max(0.5, Math.min(area.w / 19, area.h / 23, this.cell * 1.6));
    const [w, h] = [(PAGE.cols + BACK) * this.pileCell, (PAGE.rows + BACK) * this.pileCell];
    this.outline = { x: this.pile.x - w / 2, y: this.pile.y - h / 2, w, h };
    this.start = from;
    this.dealt = Array.from({ length: PAGE.count }, (_, page) => ({
      x: this.pile.x + ((page % cols) - (cols - 1) / 2) * (PAGE.cols + GAP) * this.cell,
      y: this.pile.y + (Math.floor(page / cols) - (rows - 1) / 2) * (PAGE.rows + GAP) * this.cell,
    }));
    const backs = (moved: number) =>
      [2, 1, 0].map((page) => ({
        at: (BACK - page) * PER_PAGE - moved,
        until: UNTIL[page],
        trace: (ctx: CanvasRenderingContext2D) => this.tracePage(ctx, page),
      }));
    this.backs = { locked: backs(lockCells.length), unlocked: backs(0) };
  }

  get order(): Int16Array {
    return this.locked > 0 ? LOCKED : UNLOCKED;
  }

  get covers(): Picture["covers"] {
    return this.locked > 0 ? this.backs.locked : this.backs.unlocked;
  }

  prepare(m: Moment): void {
    this.locked = lockedAt(m.s);
    this.piled = mergedAt(m.s);
    this.squeezed = squeezedAt(m.s);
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
    }
  }

  mark(ctx: CanvasRenderingContext2D, shown: number): void {
    const arm = this.pileCell * 1.6 * ramp(this.squeezed, 0, 0.5) * shown;
    if (arm > 0) traceCorners(ctx, this.outline, arm);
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

  private toLock(part: number, out: Tile): void {
    const { c, r, shackle } = lockCells[part];
    const order = (LOCK.length - (r - LOCK_AT.r)) / LOCK.length;
    const k = ramp(this.locked, order * 0.25, order * 0.25 + 0.5);
    const edge = PAGE_CELLS[EDGE[Math.floor((part / lockCells.length) * EDGE.length)]];
    this.onPage(this.frames[BACK], edge.c, edge.r, out);
    const [x, y] = [out.x, out.y];
    this.onPage(this.frames[0], c, r, out);
    // The shackle waits open above the body and drops in last.
    if (shackle) out.y -= (1 - snap(this.locked, 0.78, 1)) * 3 * out.size;
    // Out from behind the pile on the right, then round to the front.
    out.x = lerp(x, out.x, k) + Math.sin(Math.PI * k) * PAGE.cols * out.size * 0.8;
    out.y = lerp(y, out.y, k);
    out.tone = BLUE;
  }

  private tracePage(ctx: CanvasRenderingContext2D, page: number): void {
    if (this.piled === 0) return;
    const { x, y, cell } = this.frames[page];
    ctx.rect(
      x - (PAGE.cols / 2) * cell,
      y - (PAGE.rows / 2) * cell,
      PAGE.cols * cell,
      PAGE.rows * cell,
    );
  }
}

const isBare = (c: number, r: number) =>
  c >= BARE.left && c <= BARE.right && r >= BARE.top && r <= BARE.bottom;
