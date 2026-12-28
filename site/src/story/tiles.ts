// The material of the whole story: one fixed set of flat squares. A picture says where each of
// them goes; the same squares make every picture, because converting a file only rearranges it.
import { clamp01, lerp } from "./timeline.ts";

export const TILES = 1200;
/** Share of its cell a tile covers. The rest is the thin gap that keeps it a separate piece. */
export const COVER = 0.88;

/** Colours by number, so a frame never handles a string: see `brushFor` in page.ts. */
export const INK = 0;
export const DEEP = 1;
export const BLUE = 2;
export const SKY = 3;
export const HAZE = 4;
export const PAPER = 5;

/** One tile at one moment. A single object is reused for every tile of every frame. */
export interface Tile {
  /** Centre, in px. */
  x: number;
  y: number;
  /** Edge length in px, and clockwise turn in radians. */
  size: number;
  angle: number;
  tone: number;
  /** 1 seen from the front, 0 edge-on: a tile flips over to change its colour. */
  flip: number;
}

export const newTile = (): Tile => ({ x: 0, y: 0, size: 0, angle: 0, tone: BLUE, flip: 1 });

/** What changes from frame to frame. */
export interface Moment {
  s: number;
  /** Seconds, for the ambient movement; `life` (0..1) is how much of it is left. */
  time: number;
  life: number;
  /** 0..1, the knife opening when the page loads. */
  intro: number;
  pointer: { x: number; y: number; energy: number };
}

/** A picture made of all the tiles, one per numbered slot. */
export interface Picture {
  /** Works out what moves inside the picture at this moment, before any tile asks. */
  prepare(m: Moment): void;
  place(slot: number, out: Tile): void;
  /** Draws the corners of the size this picture used to have, `shown` (0..1) of the way in. */
  mark?(ctx: CanvasRenderingContext2D, shown: number): void;
  /** Slots from back to front, when tiles overlap. */
  readonly order?: Int16Array;
  /** Where in `order` something solid sits, so tiles behind never show through the gaps. */
  readonly covers?: readonly Cover[];
}

export interface Cover {
  at: number;
  /** How far into the next move it stays: until its own tiles start to leave. */
  until: number;
  trace(ctx: CanvasRenderingContext2D): void;
}

export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A square of a flat picture, in cells from its top left corner. */
export interface Cell {
  c: number;
  r: number;
  tone: number;
}

/**
 * Fills the slots left over with copies of tiles already in place. They lie exactly under
 * their twins, so nobody sees them until the picture comes apart.
 */
export function withSpares<T>(cells: readonly T[]): T[] {
  if (cells.length === 0 || cells.length > TILES) {
    throw new Error(`A picture needs 1 to ${TILES} tiles, not ${cells.length}`);
  }
  return Array.from({ length: TILES }, (_, i) =>
    i < cells.length ? cells[i] : cells[Math.floor((i * 7919) % cells.length)],
  );
}

/** Adds the four corners of a rectangle to the path, like the crop marks on a print. */
export function traceCorners(
  ctx: CanvasRenderingContext2D,
  { x, y, w, h }: Area,
  arm: number,
): void {
  for (const [cx, cy, sx, sy] of [
    [x, y, 1, 1],
    [x + w, y, -1, 1],
    [x + w, y + h, -1, -1],
    [x, y + h, 1, -1],
  ]) {
    ctx.moveTo(cx + arm * sx, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + arm * sy);
  }
}

/** Largest cell with which `cols` by `rows` cells fit in the area. */
export const cellFor = (area: Area, cols: number, rows: number) =>
  Math.max(0.5, Math.min(area.w / cols, area.h / rows));

/** 0..1 for a tile that sets off at `order` (0..1) and is on its way for `span` of the move. */
export const turn = (k: number, order: number, span: number) =>
  clamp01((k - order * (1 - span)) / span);

export const smooth = (k: number) => k * k * (3 - 2 * k);

/** Steady pseudo-random number in 0..1, the same for the same input. */
export function chance(seed: number): number {
  const x = Math.sin(seed * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Moves `out` part of the way to `to`, flipping it over halfway if the colour changes. */
export function blend(out: Tile, to: Tile, k: number): void {
  out.x = lerp(out.x, to.x, k);
  out.y = lerp(out.y, to.y, k);
  out.size = lerp(out.size, to.size, k);
  out.angle = lerp(out.angle, to.angle, k);
  if (out.tone === to.tone) {
    out.flip = lerp(out.flip, to.flip, k);
    return;
  }
  out.flip = Math.abs(Math.cos(Math.PI * k));
  if (k >= 0.5) out.tone = to.tone;
}
