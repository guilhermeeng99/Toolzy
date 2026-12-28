// The story's clock. Everything here is a pure function of `s`, the scroll position in
// screens, which is why scrolling back plays the whole page in reverse for free.

/** Scroll length of the film, in screens. The stage unpins after it. */
export const FILM_END = 11.2;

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
}

export const SCENES: Record<SceneId, Scene> = {
  hero: { window: [-2, -1, 0.1, 0.32], rest: 0 },
  image: { window: [1, 1.22, 2.25, 2.45], rest: 2.1 },
  pdf: { window: [3, 3.22, 5.05, 5.25], rest: 4.95 },
  media: { window: [5.95, 6.15, 7.2, 7.4], rest: 6.66 },
  text: { window: [7.7, 7.92, 8.7, 8.86], rest: 8.65 },
  private: { window: [9.3, 9.5, 9.9, 10.08], rest: 9.8 },
  download: { window: [10.7, 10.92, 98, 99], rest: FILM_END },
};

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
  "folder",
  "pocketed",
] as const;

/** When the tiles leave each picture and when the last one has reached the next. */
const MOVES: readonly (readonly [number, number])[] = [
  [0.06, 1.3],
  [2.3, 3.35],
  [5.1, 6.2],
  [6.25, 7.1],
  [7.25, 8.4],
  [8.75, 9.6],
  [9.9, 10.85],
];

export function poseAt(s: number): number {
  for (let i = 0; i < MOVES.length; i++) {
    const [from, to] = MOVES[i];
    if (s <= from) return i;
    if (s < to) return i + (s - from) / (to - from);
  }
  return MOVES.length;
}

/** The knife's tools swing back as they let go of their tiles, 0 to 1. */
export const swungAt = (s: number) => clamp01((s - 0.02) / 0.95);
/** The photo turning into a smaller one, 0 to 1. */
export const resizedAt = (s: number) => clamp01((s - 1.5) / 0.5);
/** The pages: laid out, put on one pile, squeezed, locked. Each 0 to 1. */
export const dealtAt = (s: number) => clamp01((s - 2.3) / 1.05);
export const mergedAt = (s: number) => clamp01((s - 3.5) / 0.45);
export const squeezedAt = (s: number) => ramp(s, 4.05, 4.35);
export const lockedAt = (s: number) => clamp01((s - 4.4) / 0.5);
/** How much of the film strip has been pulled out of the pages, 0 to 1. */
export const pulledAt = (s: number) => ramp(s, 5.12, 6.16);
/** How much of the video has become sound, 0 to 1 from left to right. */
export const soundAt = (s: number) => clamp01((s - 6.35) / 0.68);
/** How much of the speech has been written down, 0 to 1. */
export const writtenAt = (s: number) => (s - 7.6) / 0.8;
/** How much of it has been carried off again. */
export const filedAt = (s: number) => (s - 8.74) / 0.51;
/** The tools clicking back into place beside the download button, 0 to 1. */
export const setAt = (s: number) => clamp01((s - 10.6) / 0.55);
