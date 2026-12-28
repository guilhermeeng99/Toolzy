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
  withSpares,
} from "../tiles.ts";
// A strip of film: six frames of a birthday cake whose candle is blown out.
import { lerp, pulledAt, soundAt } from "../timeline.ts";

const FRAME = { cols: 14, rows: 10, count: 6 };
const PERIOD = FRAME.cols + 1;
export const STRIP = { cols: PERIOD * FRAME.count, rows: FRAME.rows + 4 };

/** One frame, `.` for the room. The candles stand on the cake; their flames change per frame. */
const CAKE = [
  "..............",
  "..............",
  "..............",
  "....h..h..h...",
  "....h..h..h...",
  "..pppppppppp..",
  "..phpphpphpp..",
  "..ssssssssss..",
  "..ssssssssss..",
  "hhhhhhhhhhhhhh",
];
const TONE_OF: Record<string, number> = { ".": BLUE, p: PAPER, h: HAZE, s: SKY };
const CANDLES = [4, 7, 10];
/** How tall each candle burns in each frame, in tiles. By the end they are blown out. */
const FLAMES = ["121", "212", "121", "211", "010", "000"];

function frameTone(frame: number, c: number, r: number): number {
  const flame = Number(FLAMES[frame][CANDLES.indexOf(c)] ?? 0);
  if (r <= 2 && r > 2 - flame) return PAPER;
  return TONE_OF[CAKE[r][c]];
}

function stripTone(c: number, r: number): number {
  const [frame, inFrame, row] = [Math.floor(c / PERIOD), c % PERIOD, r - 2];
  // Holes along both edges: two tiles, then a gap.
  if (r === 0 || r === STRIP.rows - 1) return c % 3 === 1 ? -1 : INK;
  if (row < 0 || row >= FRAME.rows || inFrame === FRAME.cols) return INK;
  return frameTone(frame, inFrame, row);
}

export const STRIP_CELLS: readonly Cell[] = withSpares(
  Array.from({ length: STRIP.cols * STRIP.rows }, (_, i) => {
    const [c, r] = [i % STRIP.cols, Math.floor(i / STRIP.cols)];
    return { c, r, tone: stripTone(c, r) };
  }).filter(({ tone }) => tone >= 0),
);

export class Strip implements Picture {
  readonly cell: number;
  readonly middle: number;
  /** Lower edge of the room it has, shared with the sound that comes after it. */
  readonly bottom: number;
  private readonly length: number;
  private readonly screen: number;
  /** The column that comes out of the pages last: the one in front of them. */
  private readonly source: number;
  private left = 0;
  private pulled = 0;

  constructor(area: Area, screen: number, from: number) {
    // Always longer than the screen, so it runs off the right side.
    const wanted = Math.min(area.h / (STRIP.rows + 3), 30, screen / 26);
    this.cell = Math.max((screen * 1.02) / STRIP.cols, wanted);
    this.length = this.cell * STRIP.cols;
    this.screen = screen;
    this.source = from / this.cell;
    this.middle = area.y + area.h / 2;
    this.bottom = area.y + area.h;
  }

  prepare(m: Moment): void {
    this.pulled = pulledAt(m.s);
    // While it plays, the film feeds itself into the line where it turns into sound.
    this.left = lerp(0, this.screen - this.length, soundAt(m.s));
  }

  /** The strip is pulled out to both sides: what has not come out yet waits at the source. */
  private reach(c: number): number {
    const from = c + 0.5 - this.source;
    const furthest = Math.max(this.source, STRIP.cols - this.source);
    const out = Math.max(0, Math.abs(from) - (1 - this.pulled) * furthest);
    return this.left + (this.source + Math.sign(from) * out) * this.cell;
  }

  place(slot: number, out: Tile): void {
    const { c, r, tone } = STRIP_CELLS[slot];
    out.x = this.reach(c);
    out.y = this.middle + (r + 0.5 - STRIP.rows / 2) * this.cell;
    out.size = this.cell * COVER;
    out.angle = 0;
    out.tone = tone;
    out.flip = 1;
  }

  /** When each slot comes out of the pages, seen from there: the ends of the strip first. */
  keys(): Float32Array {
    return Float32Array.from(STRIP_CELLS, ({ c, r }) => -Math.abs(c + 0.5 - this.source) + r / 100);
  }
}
