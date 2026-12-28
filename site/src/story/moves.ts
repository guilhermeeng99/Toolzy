// How the tiles get from one picture to the next: which tile takes which place, when it sets
// off, and the curve it follows. Always in a readable order (rows, a sweep, a fall), never at
// random, and always with every tile.
import { COMPUTER_CELLS, computerKeys, packingKeys } from "./pictures/computer.ts";
import { KNIFE_CELLS, knifeKeys } from "./pictures/knife.ts";
import { PAGE, PAGE_CELLS, frontCol, frontRow, isFront } from "./pictures/pages.ts";
import { PHOTO, PHOTO_CELLS } from "./pictures/photo.ts";
import { STRIP_CELLS, type Strip } from "./pictures/strip.ts";
import { TILES, range } from "./tiles.ts";
import { PICTURES, WHEN_LIFTED, clamp01 } from "./timeline.ts";

export interface Move {
  /** Per tile: when it sets off, 0 first and 1 last. */
  order: Float32Array;
  /** How much of the move one tile's own trip takes. */
  span: number;
  /** How far the path curves, as a share of its length. Positive turns clockwise. */
  bend: number;
  /** How far it rises over the top, whichever way it goes: a throw, or a bar falling over. */
  arch: number;
  /** Whether the next picture arrives under this one instead of over it. */
  under: boolean;
}

export interface Choreography {
  /** Per picture: the tile in each slot, and the slot of each tile. */
  tileIn: Int16Array[];
  slotOf: Int16Array[];
  moves: Move[];
}

type Keys = ArrayLike<number>;
interface Step {
  /** Tiles pair up in the order of these two: first to leave, first place to fill. */
  leave: Keys;
  fill: Keys;
  /** When each place is filled, in any unit. By default at a steady pace. */
  when?: Keys;
  /** Or: when the tile for each place sets off, as a share of the move. */
  starts?: Keys;
  span: number;
  bend?: number;
  arch?: number;
  under?: boolean;
}

const keysOf = <T>(cells: ArrayLike<T>, key: (cell: T, slot: number) => number) =>
  Float32Array.from(cells, key);
const slots = Float32Array.from(range(TILES));

/** Knife to photo: the tips of the tools go first and paint the sky, the handle ends as the lake. */
const painting = (): Step => ({
  leave: knifeKeys,
  fill: keysOf(PHOTO_CELLS, ({ c, r }) => r + (1 - c / PHOTO.cols) * 5),
  span: 0.42,
  bend: -0.17,
  under: true,
});

/** Photo to pages: cut into four strips, and each strip is dealt as one page. */
const dealing = (): Step => {
  const strip = PHOTO.cols / PAGE.count;
  return {
    leave: keysOf(PHOTO_CELLS, ({ c, r }) => Math.floor(c / strip) * 1e4 + r * 100 + (c % strip)),
    fill: keysOf(PAGE_CELLS, ({ page, c, r }) => page * 1e4 + r * 100 + c),
    when: keysOf(PAGE_CELLS, ({ page, c, r }) => page * 1.5 + r / PAGE.rows + c / 40),
    span: 0.38,
  };
};

/**
 * Pages to film: the pile becomes one sheet, and the hidden pages turn into film behind it. The
 * film is pulled out to both sides, and takes the sheet along column by column, the lock last.
 */
const pulling = (film: Strip): Step => {
  const taken = film.takenAt();
  return {
    leave: keysOf(slots, (slot) =>
      isFront(slot) ? frontCol(slot) * 100 + frontRow(slot) : slot - 1e4,
    ),
    fill: film.keys(),
    starts: taken.map((at) => at || WHEN_LIFTED),
    span: 0.075,
    under: true,
  };
};

/** Film to sound: one sweep from left to right in which every column drops into its bar. */
const sounding = (): Step => ({
  leave: keysOf(STRIP_CELLS, ({ c, r }) => c * 100 - r),
  fill: slots,
  span: 0.2,
});

/** Sound to words: the bars fall over like dominoes, a quarter turn each. */
const toppling = (reading: Keys): Step => ({ leave: slots, fill: reading, span: 0.3, arch: 0.18 });

/** Words to computer: picked up from the last word back, so no word is flown over while it shows. */
const filing = (reading: Keys): Step => ({
  leave: keysOf(slots, (slot) => -reading[slot]),
  fill: computerKeys,
  span: 0.4,
  bend: 0.16,
});

/** Computer to knife: the folder becomes the handle, the files and the screen's frame the tools. */
const packing = (): Step => ({
  leave: packingKeys,
  fill: keysOf(KNIFE_CELLS, ({ tool, u, v }) =>
    tool < 0 ? -v * 100 + u : 1e4 * (tool + 1) + u * 10 + v,
  ),
  span: 0.4,
  bend: -0.2,
});

/** Positions of `keys` from the smallest to the largest. */
const ranked = (keys: Keys) =>
  Int16Array.from(range(TILES)).sort((a, b) => keys[a] - keys[b] || a - b);

/** Per place: when its tile sets off, 0 first and 1 last. */
function timed({ fill, when, starts, span }: Step): Float32Array {
  const order = new Float32Array(TILES);
  if (starts) return order.map((_, slot) => clamp01(starts[slot] / (1 - span)));
  if (!when) {
    ranked(fill).forEach((slot, rank) => {
      order[slot] = rank / (TILES - 1);
    });
    return order;
  }
  const all = Array.from(when);
  const [first, last] = [Math.min(...all), Math.max(...all)];
  return order.map((_, slot) => (when[slot] - first) / (last - first));
}

/** Follows every tile through all the pictures. `reading` is the order of the words. */
export function choreograph(film: Strip, reading: Keys): Choreography {
  const steps = [
    painting(),
    dealing(),
    pulling(film),
    sounding(),
    toppling(reading),
    filing(reading),
    packing(),
  ];
  const slotOf = PICTURES.map(() => Int16Array.from(range(TILES)));
  const tileIn = PICTURES.map(() => Int16Array.from(range(TILES)));
  const moves = steps.map((step, p) => {
    const [leaving, filling] = [ranked(step.leave), ranked(step.fill)];
    const time = timed(step);
    const order = new Float32Array(TILES);
    for (let n = 0; n < TILES; n++) {
      const tile = tileIn[p][leaving[n]];
      slotOf[p + 1][tile] = filling[n];
      tileIn[p + 1][filling[n]] = tile;
      order[tile] = time[filling[n]];
    }
    const { span, bend = 0, arch = 0, under = false } = step;
    return { order, span, bend, arch, under };
  });
  return { tileIn, slotOf, moves };
}
