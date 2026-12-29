// The file names around the drawing. They are real text, moved with the picture they belong to.
import { FILES, SCREEN } from "./pictures/computer.ts";
import { PAGE } from "./pictures/pages.ts";
import type { Scenery } from "./scenery.ts";
import { clamp } from "./tiles.ts";
import { dealtAt, mergedAt, ramp, soundAt } from "./timeline.ts";

const UNDER = 14;
const OVER = 8;
/** Air between two names that meet. */
const APART = 12;

/** A name as it was measured, in px, and where it goes. */
interface Name {
  el: HTMLElement;
  w: number;
  h: number;
  /** Its left end, or its middle for the ones centred by `story.css`. */
  x: number;
  y: number;
  /** Opacity, 0..1. */
  shown: number;
}

/** Puts a name in its place. `other` gives the measures of another name. */
type Place = (name: Name, scenery: Scenery, s: number, other: (id: string) => Name) => void;

const during = (s: number, a: number, b: number, c: number, d: number) =>
  ramp(s, a, b) * (1 - ramp(s, c, d));

/** Keeps a whole line on the screen. */
const inside = (x: number, w: number, { width, gutter }: Scenery) =>
  clamp(x, Math.min(gutter, width - w), Math.max(0, width - gutter - w));

/** The photo as it was, on the outline it leaves behind. */
const photoBefore: Place = (name, scenery, s) => {
  const { before } = scenery.photo;
  name.x = inside(before.x, name.w, scenery);
  name.y = before.y - OVER - name.h;
  name.shown = during(s, 1.15, 1.35, 2.38, 2.5);
};
const photoAfter: Place = (name, scenery, s) => {
  const { after } = scenery.photo;
  name.x = inside(after.x, name.w, scenery);
  name.y = after.y + after.h + UNDER;
  name.shown = during(s, 1.72, 1.9, 2.38, 2.5);
};

const page =
  (index: number): Place =>
  (name, { pages }, s) => {
    const { x, y } = pages.dealt[index];
    name.x = x;
    name.y = y + (PAGE.rows / 2) * pages.cell + 5;
    // All four together, once the last page has flown past the others.
    name.shown = ramp(dealtAt(s), 0.87, 0.97) * (1 - ramp(mergedAt(s), 0, 0.2));
  };

const pileBefore: Place = (name, scenery, s) => {
  const { outline } = scenery.pages;
  name.x = inside(outline.x, name.w, scenery);
  name.y = outline.y - OVER - name.h;
  name.shown = during(s, 4.25, 4.4, 5.4, 5.5);
};
const pileAfter: Place = (name, { pages }, s) => {
  name.x = pages.pile.x;
  name.y = pages.squeezedBottom + UNDER;
  name.shown = during(s, 4.68, 4.8, 5.4, 5.5);
};

/** The two names of the video meet where the film turns into sound. */
const sweep = ({ width }: Scenery, s: number) => soundAt(s) * width;
const video: Place = (name, scenery, s, other) => {
  // The first bars push it aside, so their own name fits even where the window is narrow.
  const room = (other("audio").w + APART) * ramp(soundAt(s), 0, 0.1);
  name.x = Math.max(scenery.gutter + room, sweep(scenery, s) + APART);
  name.y = scenery.strip.bottom + UNDER;
  name.shown = during(s, 6.5, 6.65, 8, 8.1) * Number(name.x + name.w < scenery.width);
};
const audio: Place = (name, scenery, s) => {
  name.x = scenery.gutter;
  name.y = scenery.strip.bottom + UNDER;
  name.shown = ramp(soundAt(s), 0.1, 0.17) * (1 - ramp(s, 8, 8.15));
};

const text: Place = (name, { firstWord: { y }, gutter }, s) => {
  name.x = gutter;
  name.y = y - UNDER - name.h;
  name.shown = during(s, 8.42, 8.58, 9.6, 9.7);
};

/** Each file's name stands over it, on the screen of the computer. */
const file =
  (index: 0 | 1): Place =>
  (name, { computer: { left, top, cell } }, s, other) => {
    const middle = (i: number) => left + (FILES.left[i] + FILES.cols / 2) * cell;
    // Long names next to each other move apart, as far as the screen allows.
    const half = (other("file-1").w + other("file-2").w) / 4 + APART / 2;
    const between = (middle(0) + middle(1)) / 2;
    const apart = Math.max(half, middle(1) - between) * (index === 0 ? -1 : 1);
    const [start, end] = [left + SCREEN.left * cell, left + SCREEN.right * cell];
    name.x = clamp(between + apart, start + name.w / 2 + 4, end - name.w / 2 - 4);
    name.y = top + FILES.top * cell - OVER / 2 - name.h;
    const from = index === 0 ? 10.4 : 10.84;
    name.shown = during(s, from, from + 0.14, 11.75, 11.85);
  };

const PLACES: Record<string, Place> = {
  "photo-before": photoBefore,
  "photo-after": photoAfter,
  "page-1": page(0),
  "page-2": page(1),
  "page-3": page(2),
  "page-4": page(3),
  "pile-before": pileBefore,
  "pile-after": pileAfter,
  video,
  audio,
  text,
  "file-1": file(0),
  "file-2": file(1),
};

export class Names {
  private readonly names = new Map(
    [...document.querySelectorAll<HTMLElement>("[data-name]")].map((el): [string, Name] => [
      el.dataset.name ?? "",
      { el, w: 0, h: 0, x: 0, y: 0, shown: 0 },
    ]),
  );
  private readonly other = (id: string) => {
    const name = this.names.get(id);
    if (!name) throw new Error(`Landing page: no file name called ${id}`);
    return name;
  };

  /** Reads how long each name is: that depends on the window and on the reader's own font size. */
  measure(): void {
    for (const name of this.names.values()) {
      name.w = name.el.offsetWidth;
      name.h = name.el.offsetHeight;
    }
  }

  /** `only` limits it to the names of one scene, for the still layout. */
  render(scenery: Scenery, s: number, only?: HTMLElement): void {
    for (const [id, name] of this.names) {
      if (only && !only.contains(name.el)) continue;
      PLACES[id]?.(name, scenery, s, this.other);
      const { style } = name.el;
      style.visibility = name.shown > 0.01 ? "visible" : "hidden";
      style.opacity = name.shown.toFixed(3);
      style.translate = `${name.x.toFixed(1)}px ${name.y.toFixed(1)}px`;
    }
  }
}
