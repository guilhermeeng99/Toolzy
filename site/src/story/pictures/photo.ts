// The photo: a landscape of 40 by 30 tiles, then the same photo again, smaller.

import {
  type Area,
  BLUE,
  COVER,
  type Cell,
  DEEP,
  FLAT,
  HAZE,
  INK,
  type Moment,
  PAPER,
  type Picture,
  SKY,
  type Tile,
  cellFor,
  traceOutline,
  turn,
} from "../tiles.ts";
import { lerp, ramp, resizedAt } from "../timeline.ts";

export const PHOTO = { cols: 40, rows: 30 };
/** Size of the smaller copy, as a share of the first one: 4032 pixels across become 3000. */
const SMALLER = 3000 / 4032;
const SHORE = 22;
const SUN = { c: 28.5, r: 7.5, radius: 4.1 };

/** Height of a mountain range: the row where it starts at column `c`. */
const peaks = (c: number, tops: readonly (readonly [number, number, number])[], base: number) =>
  tops.reduce((top, [at, row, slope]) => Math.min(top, row + Math.abs(c - at) * slope), base);

function landTone(c: number, r: number): number {
  const near = peaks(
    c,
    [
      [0, 15, 0.62],
      [40, 13.5, 0.5],
    ],
    99,
  );
  if (r >= near) return INK;
  const front = peaks(
    c,
    [
      [12, 7, 0.95],
      [21, 13, 0.8],
    ],
    99,
  );
  if (r >= front)
    return r < front + 2.2 - Math.abs(c - 12) * 0.35 ? PAPER : c > 12.5 && c < 21 ? DEEP : BLUE;
  const far = peaks(
    c,
    [
      [6, 14, 0.6],
      [25, 12.5, 0.55],
      [33, 15, 0.5],
    ],
    18.5,
  );
  return r >= far ? SKY : -1;
}

function lakeTone(c: number, r: number): number {
  const depth = r - SHORE;
  // The sun's path on the water, broken into dashes that widen towards the viewer.
  const glint = Math.abs(c + 0.5 - SUN.c) < 1.2 + (depth % 3) + depth * 0.25;
  if (glint && depth % 2 === 0) return PAPER;
  if (r >= 27 && c < 15 - (r - 27) * -3) return INK;
  return depth < 2 ? DEEP : BLUE;
}

export function photoTone(c: number, r: number): number {
  if (r >= SHORE) return lakeTone(c, r);
  const land = landTone(c + 0.5, r + 0.5);
  if (land >= 0) return land;
  const sun = Math.hypot(c + 0.5 - SUN.c, r + 0.5 - SUN.r) <= SUN.radius;
  return sun ? PAPER : HAZE;
}

export const PHOTO_CELLS: readonly Cell[] = Array.from(
  { length: PHOTO.cols * PHOTO.rows },
  (_, i) => {
    const [c, r] = [i % PHOTO.cols, Math.floor(i / PHOTO.cols)];
    return { c, r, tone: photoTone(c, r) };
  },
);

export class Photo implements Picture {
  readonly layers = FLAT;
  /** The photo before and after, so the page can put a name on each and outline the old one. */
  readonly before: Area;
  readonly after: Area;
  private resized = 0;
  private cell = 0;
  private left = 0;
  private top = 0;

  /** `above` is the height its first name needs over it. */
  constructor(area: Area, above: number) {
    const room = { ...area, h: area.h - above };
    const cell = cellFor(room, PHOTO.cols, PHOTO.rows);
    const [w, h] = [PHOTO.cols * cell, PHOTO.rows * cell];
    this.before = { x: area.x + (area.w - w) / 2, y: area.y + above + (room.h - h) / 2, w, h };
    const [x, y] = [this.before.x, this.before.y + h * (1 - SMALLER)];
    this.after = { x, y, w: w * SMALLER, h: h * SMALLER };
  }

  prepare(m: Moment): void {
    this.resized = resizedAt(m.s);
    // The new size: the picture shrinks as a whole, towards the corner that stays put.
    const k = ramp(this.resized, 0.1, 0.9);
    this.cell = lerp(this.before.w, this.after.w, k) / PHOTO.cols;
    this.left = lerp(this.before.x, this.after.x, k);
    this.top = lerp(this.before.y, this.after.y, k);
  }

  mark(ctx: CanvasRenderingContext2D, shown: number): void {
    const drawn = ramp(this.resized, 0.05, 0.6) * shown;
    if (drawn > 0) traceOutline(ctx, this.before, drawn);
  }

  place(slot: number, out: Tile): void {
    const { c, r, tone } = PHOTO_CELLS[slot];
    const cell = this.cell;
    out.x = this.left + (c + 0.5) * cell;
    out.y = this.top + (r + 0.5) * cell;
    out.size = cell * COVER;
    out.angle = 0;
    out.tone = tone;
    // The new format: a wave from corner to corner, each tile turning over once.
    const turned = turn(this.resized, (c / PHOTO.cols + r / PHOTO.rows) / 2, 0.34);
    out.flip = Math.abs(Math.cos(Math.PI * turned));
  }
}
