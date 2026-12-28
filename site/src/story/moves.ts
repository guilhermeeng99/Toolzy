// How the tiles get from one picture to the next: which tile takes which place, when it sets
// off, and the curve it follows. Always in a readable order (rows, a sweep, a fall), never at
// random, and always with every tile.
import { FOLDER_CELLS, folderKeys } from "./pictures/folder.ts";
import { KNIFE_CELLS, knifeKeys } from "./pictures/knife.ts";
import { PAGE, PAGE_CELLS, isLock } from "./pictures/pages.ts";
import { PHOTO, PHOTO_CELLS } from "./pictures/photo.ts";
import { STRIP_CELLS } from "./pictures/strip.ts";
import { TILES } from "./tiles.ts";
import { PICTURES } from "./timeline.ts";

export interface Move {
  /** Per tile: when it sets off, 0 first and 1 last. */
  order: Float32Array;
  /** How much of the move one tile's own trip takes. */
  span: number;
  /** How far the path curves, as a share of its length. Positive turns clockwise. */
  bend: number;
  /** How far it rises over the top, whichever way it goes: a throw, or a bar falling over. */
  arch: number;
  /** When the tiles stop overlapping the way they did and start to overlap as in the next picture. */
  over: number;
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
  span: number;
  bend?: number;
  arch?: number;
  over?: number;
}

const keysOf = <T>(cells: ArrayLike<T>, key: (cell: T, slot: number) => number) =>
  Float32Array.from(cells, key);
const slots = Float32Array.from({ length: TILES }, (_, i) => i);

/** Knife to photo: the tips of the tools go first and paint the sky, the handle ends as the lake. */
const painting = (): Step => ({
  leave: knifeKeys,
  fill: keysOf(PHOTO_CELLS, ({ c, r }) => r + (1 - c / PHOTO.cols) * 5),
  span: 0.42,
  bend: -0.17,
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

/** Pages to film: the pile is pulled out to both sides, the last page first and the lock last. */
const pulling = (ends: Keys): Step => ({
  leave: keysOf(
    PAGE_CELLS,
    ({ page, c, r }, slot) => (isLock(slot) ? 1 : -page) * 1e4 + r * 100 + c,
  ),
  fill: ends,
  when: ends,
  span: 0.22,
  over: 0.62,
});

/** Film to sound: one sweep from left to right in which every column drops into its bar. */
const sounding = (): Step => ({
  leave: keysOf(STRIP_CELLS, ({ c, r }) => c * 100 - r),
  fill: slots,
  span: 0.2,
});

/** Sound to words: the bars fall over like dominoes, a quarter turn each. */
const toppling = (reading: Keys): Step => ({ leave: slots, fill: reading, span: 0.3, arch: 0.18 });

/** Words to folder: picked up from the last word back, so no word is flown over while it shows. */
const filing = (reading: Keys): Step => ({
  leave: keysOf(slots, (slot) => -reading[slot]),
  fill: folderKeys,
  span: 0.4,
  bend: 0.16,
});

/** Folder to knife: the front becomes the handle, the rest runs out into the tools. */
const folding = (): Step => ({
  leave: keysOf(FOLDER_CELLS, ({ c, r }) => -r * 100 + c),
  fill: keysOf(KNIFE_CELLS, ({ tool, u, v }) =>
    tool < 0 ? -v * 100 + u : 1e4 * (tool + 1) + u * 10 + v,
  ),
  span: 0.4,
  bend: -0.2,
});

/** Positions of `keys` from the smallest to the largest. */
const ranked = (keys: Keys) =>
  Int16Array.from({ length: TILES }, (_, i) => i).sort((a, b) => keys[a] - keys[b] || a - b);

function timed({ fill, when }: Step): Float32Array {
  const order = new Float32Array(TILES);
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

/**
 * Follows every tile through all the pictures. `ends` is the order in which the film comes out,
 * `reading` the order of the words.
 */
export function choreograph(ends: Keys, reading: Keys): Choreography {
  const steps = [
    painting(),
    dealing(),
    pulling(ends),
    sounding(),
    toppling(reading),
    filing(reading),
    folding(),
  ];
  const slotOf = PICTURES.map(() => Int16Array.from({ length: TILES }, (_, i) => i));
  const tileIn = PICTURES.map(() => Int16Array.from({ length: TILES }, (_, i) => i));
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
    const { span, bend = 0, arch = 0, over = 0.5 } = step;
    return { order, span, bend, arch, over };
  });
  return { tileIn, slotOf, moves };
}
