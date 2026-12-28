// What the tests put in place of a browser window: its size, its captions and its moments.
import type { Box } from "../src/story/scenery.ts";
import type { Moment } from "../src/story/tiles.ts";

const SENTENCE = "Happy birthday, Grandma! Everyone made it this year, even the dog.".split(" ");

/** A made-up window with captions where story.css puts them, and a sentence broken into lines. */
export function boxFor(width: number, height: number): Box {
  const stacked = width < 640 || width / height < 21 / 20;
  const gutter = Math.max(20, width * 0.06);
  const w = stacked ? width - gutter * 2 : width * 0.44 - gutter;
  const h = Math.min(240, height * 0.4);
  const top = { x: gutter, y: 90, w, h };
  const low = { x: gutter, y: height - h - 40, w, h };
  const left = { x: gutter, y: (height - h) / 2, w, h };
  const right = { ...left, x: width - gutter - w };
  const font = Math.max(27, Math.min(width * 0.05, height * 0.09));
  let [x, y] = [gutter, 120];
  const words = SENTENCE.map((word) => {
    const wide = word.length * font * 0.6;
    if (x + wide > width - gutter) [x, y] = [gutter, y + font * 1.6];
    const box = { x, y, w: wide, h: font * 1.3 };
    x += wide + font * 0.3;
    return box;
  });
  return {
    width,
    height,
    header: 64,
    gutter,
    stacked,
    captions: {
      hero: stacked ? low : left,
      image: stacked ? top : right,
      pdf: stacked ? top : left,
      media: { ...low, y: height - 114, h: 86 },
      private: stacked ? low : left,
      download: stacked ? low : right,
    },
    words,
  };
}

export const at = (s: number): Moment => ({
  s,
  time: 0,
  life: 0,
  intro: 1,
  pointer: { x: 0, y: 0, energy: 0 },
});

export const SIZES = [
  [1440, 900],
  [1920, 1080],
  [1024, 768],
  [844, 390],
  [390, 844],
  [360, 740],
] as const;
