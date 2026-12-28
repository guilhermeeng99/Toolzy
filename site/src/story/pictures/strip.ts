// A strip of film: four frames of a birthday cake whose candles are blown out.

import {
  type Area,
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
  TILES,
  type Tile,
  range,
  withSpares,
} from "../tiles.ts";
import { lerp, pulledAt, soundAt, whenPulled } from "../timeline.ts";
import { FRONT_TILES, PAGE } from "./pages.ts";

const FRAME = { cols: 18, rows: 12, count: 4 };
const PERIOD = FRAME.cols + 1;
export const STRIP = { cols: PERIOD * FRAME.count, rows: FRAME.rows + 4 };

/** The top of each frame: the flames flicker, bend when somebody blows, and leave some smoke. */
const FLAMES = [
  ["..................", ".....p..p.....p...", "....pp..pp..pp....", "....pp..pp..pp...."],
  ["..................", "....p....p..p.....", "....pp..pp..pp....", "....pp..pp..pp...."],
  ["..................", "..................", ".....pp..pp..pp...", "....pp..pp..pp...."],
  [".....s...s...s....", "....s...s...s.....", ".....s...s...s....", ".................."],
];
/** The rest of a frame: candles, icing that runs down the cake, and the table. */
const CAKE = [
  "....ss..ss..ss....",
  "....ss..ss..ss....",
  "...pppppppppppp...",
  "..pppppppppppppp..",
  "..ppspppspppspps..",
  "..spsspssspsspss..",
  "..ssssssssssssss..",
  "hhhhhhhhhhhhhhhhhh",
];
const TONE_OF: Record<string, number> = { ".": DEEP, p: PAPER, h: HAZE, s: SKY };

function stripTone(c: number, r: number): number {
  const [frame, inFrame, row] = [Math.floor(c / PERIOD), c % PERIOD, r - 2];
  // Holes along both edges: two tiles, then a gap.
  if (r === 0 || r === STRIP.rows - 1) return c % 3 === 1 ? -1 : INK;
  if (row < 0 || row >= FRAME.rows || inFrame === FRAME.cols) return INK;
  return TONE_OF[(FLAMES[frame][row] ?? CAKE[row - FLAMES[frame].length])[inFrame]];
}

export const STRIP_CELLS: readonly Cell[] = withSpares(
  range(STRIP.cols * STRIP.rows)
    .map((i) => ({ c: i % STRIP.cols, r: Math.floor(i / STRIP.cols) }))
    .map(({ c, r }) => ({ c, r, tone: stripTone(c, r) }))
    .filter(({ tone }) => tone >= 0),
);

/** Half the width of the page the film comes out of, in columns: it is as tall as the film. */
const HALF_PAGE = ((PAGE.cols / PAGE.rows) * STRIP.rows) / 2;

export class Strip implements Picture {
  readonly layers = FLAT;
  readonly cell: number;
  readonly middle: number;
  /** Lower edge of the room it has, shared with the sound that comes after it. */
  readonly bottom: number;
  /** Where the strip starts, and how far it moves while it turns into sound. */
  private readonly start: number;
  private readonly feed: number;
  /** The column that comes out of the page last: the one behind its middle. */
  private readonly source: number;
  private readonly furthest: number;
  /** The slots that the front page itself turns into, and how far they reach from the source. */
  private readonly inner: ReadonlySet<number>;
  private readonly innerReach: number;
  private left = 0;
  private pulled = 0;

  constructor(area: Area, screen: number, from: number) {
    // Longer than the screen, so it runs off the right side, unless the window is very low.
    const wanted = Math.min(area.h / (STRIP.rows + 3), 34, screen / 26);
    const long = Math.max((screen * 1.02) / STRIP.cols, wanted);
    this.cell = Math.max(0.5, Math.min(long, area.h / STRIP.rows));
    this.feed = Math.min(0, screen - this.cell * STRIP.cols);
    this.start = this.feed < 0 ? 0 : area.x;
    this.source = (from - this.start) / this.cell;
    this.furthest = Math.max(this.source, STRIP.cols - this.source);
    this.middle = area.y + area.h / 2;
    this.bottom = area.y + area.h;
    const away = (slot: number) => Math.abs(this.fromSource(STRIP_CELLS[slot].c));
    const inner = range(TILES)
      .sort((a, b) => away(a) - away(b) || a - b)
      .slice(0, FRONT_TILES);
    this.inner = new Set(inner);
    this.innerReach = away(inner[inner.length - 1]) + 0.5;
  }

  prepare(m: Moment): void {
    this.pulled = pulledAt(m.s);
    // While it plays, the film feeds itself into the line where it turns into sound.
    this.left = lerp(this.start, this.start + this.feed, soundAt(m.s));
  }

  /** How far a column is from the source in the finished strip, in columns. */
  private fromSource(c: number): number {
    return c + 0.5 - this.source;
  }

  /**
   * How far from the source a column waits until it is pulled: always behind the page. The ones the
   * front page turns into are spread over its width.
   */
  private waits(c: number): number {
    const far = Math.abs(this.fromSource(c)) / this.innerReach;
    return Math.min(1, far) * (HALF_PAGE - 0.5);
  }

  /** The strip is pulled out to both sides, and takes the waiting columns along as it goes. */
  private reach(c: number): number {
    const from = this.fromSource(c);
    const out = Math.abs(from) - (1 - this.pulled) * this.furthest;
    return Math.max(out, this.waits(c)) * Math.sign(from);
  }

  place(slot: number, out: Tile): void {
    const { c, r, tone } = STRIP_CELLS[slot];
    out.x = this.left + (this.source + this.reach(c)) * this.cell;
    out.y = this.middle + (r + 0.5 - STRIP.rows / 2) * this.cell;
    out.size = this.cell * COVER;
    out.angle = 0;
    out.tone = tone;
    out.flip = 1;
  }

  /** The order in which the pages fill the film: the ends first, then the middle from the left. */
  keys(): Float32Array {
    return Float32Array.from(STRIP_CELLS, ({ c, r }, slot) =>
      this.inner.has(slot) ? c * 100 + r : r / 100 - 1e4 - Math.abs(this.fromSource(c)),
    );
  }

  /** The moment at which each slot is pulled out of the front page, or 0 for the others. */
  takenAt(): number[] {
    return STRIP_CELLS.map(({ c }, slot) => {
      if (!this.inner.has(slot)) return 0;
      const way = Math.abs(this.fromSource(c)) - this.waits(c);
      return whenPulled(1 - Math.max(0, way) / this.furthest);
    });
  }
}
