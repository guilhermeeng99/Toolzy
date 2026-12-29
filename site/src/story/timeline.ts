// The story's clock. Everything here is a pure function of `s`, the scroll position in
// screens, which is why scrolling back plays the whole page in reverse for free.

/** Scroll length of the film, in screens. The stage unpins after it. */
export const FILM_END = 13.1;

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** 0 before `from`, 1 after `to`, eased in between. */
export function ramp(x: number, from: number, to: number): number {
  const k = clamp01((x - from) / (to - from));
  return k * k * (3 - 2 * k);
}

/** Like `ramp`, but it arrives a little too far and settles: a part that clicks into place. */
export function snap(x: number, from: number, to: number): number {
  const k = clamp01((x - from) / (to - from)) - 1;
  return 1 + 2.4 * k ** 3 + 1.4 * k ** 2;
}

export type SceneId = "hero" | "image" | "pdf" | "media" | "text" | "private" | "download";

interface Scene {
  /** Caption window: starts to show, fully shown, starts to leave, gone. */
  window: readonly [number, number, number, number];
  /** Where the scene reads best: used for links, keyboard focus and the still layout. */
  rest: number;
  /** The same with the text above or below the drawing, if that differs. */
  restStacked?: number;
}

export const SCENES: Record<SceneId, Scene> = {
  hero: { window: [-2, -1, 0.1, 0.32], rest: 0 },
  image: { window: [1.1, 1.32, 2.4, 2.6], rest: 2.2 },
  pdf: { window: [3.22, 3.44, 5.42, 5.62], rest: 5.3 },
  // A phone shows little more than one frame of the film, so it rests while a cake is still whole.
  media: { window: [6.4, 6.6, 8, 8.2], rest: 7.5, restStacked: 7.33 },
  text: { window: [8.5, 8.72, 9.6, 9.76], rest: 9.5 },
  private: { window: [10.3, 10.5, 11.8, 11.98], rest: 11.35 },
  download: { window: [12.65, 12.87, 98, 99], rest: FILM_END },
};

/** Where a scene rests, in a window with its text beside the drawing or `stacked` with it. */
export function restOf(id: SceneId, stacked: boolean): number {
  const { rest, restStacked = rest } = SCENES[id];
  return stacked ? restStacked : rest;
}

/** Opacity of a scene's caption at `s`. */
export function captionOpacity(id: SceneId, s: number): number {
  const [a, b, c, d] = SCENES[id].window;
  return ramp(s, a, b) * (1 - ramp(s, c, d));
}

/** The pictures the tiles make, in order. A pose of 2.5 is halfway from picture 2 to picture 3. */
export const PICTURES = [
  "knife",
  "photo",
  "pages",
  "strip",
  "bars",
  "words",
  "computer",
  "pocketed",
] as const;

/** When the tiles leave each picture and when the last one has reached the next. */
const MOVES: readonly (readonly [number, number])[] = [
  [0.06, 1.3],
  [2.45, 3.5],
  [5.5, 6.7],
  [7.12, 7.92],
  [8.05, 9.2],
  [9.65, 10.55],
  [11.85, 12.8],
];
/** A moment as a share of the move from picture `p` to the next one. */
const during = (p: number, s: number) => (s - MOVES[p][0]) / (MOVES[p][1] - MOVES[p][0]);

export function poseAt(s: number): number {
  for (let i = 0; i < MOVES.length; i++) {
    if (s <= MOVES[i][0]) return i;
    if (s < MOVES[i][1]) return i + during(i, s);
  }
  return MOVES.length;
}

/** The knife's tools swing back as they let go of their tiles, 0 to 1. */
export const swungAt = (s: number) => clamp01((s - 0.02) / 0.95);
/** The photo turning into a smaller one, 0 to 1. */
export const resizedAt = (s: number) => clamp01((s - 1.5) / 0.45);
/** The pages: laid out, put on one pile, squeezed, locked. Each 0 to 1. */
export const dealtAt = (s: number) => clamp01((s - 2.45) / 1.05);
export const mergedAt = (s: number) => clamp01((s - 3.9) / 0.45);
export const squeezedAt = (s: number) => ramp(s, 4.45, 4.75);
export const lockedAt = (s: number) => clamp01((s - 4.8) / 0.45);
/** The pile on its way to where the film will be, 0 to 1. */
export const liftedAt = (s: number) => ramp(s, 5.5, LIFTED);
const LIFTED = 5.78;
const PULL = { from: 5.86, to: 6.68 };
/** How much of the film has been pulled out of the pile, 0 to 1: quick at first, then slower. */
export const pulledAt = (s: number) =>
  1 - (1 - clamp01((s - PULL.from) / (PULL.to - PULL.from))) ** 2;
/** When that much of it is out, as a share of the move from the pages to the film. */
export const whenPulled = (pulled: number) =>
  during(2, lerp(PULL.from, PULL.to, 1 - Math.sqrt(1 - clamp01(pulled))));
/** When the pile is where it should be, as a share of that same move. */
export const WHEN_LIFTED = during(2, LIFTED);
/** How much of the video has become sound, 0 to 1 from left to right. */
export const soundAt = (s: number) => clamp01((s - 7.22) / 0.64);
/** How much of the speech has been written down, 0 to 1. */
export const writtenAt = (s: number) => (s - 8.45) / 0.8;
/** How much of it is gone again: a little ahead of its tiles, so none flies over a word. */
export const filedAt = (s: number) => (s - 9.63) / 0.36;
/** The new file dropping into the folder, 0 to 1. */
export const droppedAt = (s: number) => clamp01((s - 10.58) / 0.32);
/** The tools clicking back into place beside the download button, 0 to 1. */
export const setAt = (s: number) => clamp01((s - 12.52) / 0.55);
