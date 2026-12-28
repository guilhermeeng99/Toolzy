import { FILES, FOLDER } from "./pictures/folder.ts";
import { PAGE } from "./pictures/pages.ts";
// The file names around the drawing. They are real text, moved with the picture they belong to.
import type { Scenery } from "./scenery.ts";
import { dealtAt, mergedAt, ramp, resizedAt, soundAt, squeezedAt } from "./timeline.ts";

const UNDER = 14;

interface Spot {
  x: number;
  y: number;
  /** Opacity, 0..1. */
  shown: number;
  /** 0 for the first name or size, 1 once it has changed into the second. */
  changed: number;
}

/** Where a name sits: its left end, or its middle for the ones centred by `story.css`. */
type Place = (scenery: Scenery, s: number, out: Spot) => void;

const during = (s: number, a: number, b: number, c: number, d: number) =>
  ramp(s, a, b) * (1 - ramp(s, c, d));

/** Room for the photo's name and size, the longest line of all. */
const LONGEST = 250;

const photo: Place = ({ photo: { before }, width, gutter }, s, out) => {
  out.x = Math.max(gutter, Math.min(before.x, width - gutter - LONGEST));
  out.y = before.y + before.h + UNDER;
  out.shown = during(s, 1.15, 1.35, 2.25, 2.4);
  out.changed = resizedAt(s);
};

const page =
  (index: number): Place =>
  ({ pages }, s, out) => {
    const { x, y } = pages.dealt[index];
    out.x = x;
    out.y = y + (PAGE.rows / 2) * pages.cell + 5;
    // Once no later page flies past it any more.
    const landed = 0.74 + (index % 2) * 0.14;
    out.shown = ramp(dealtAt(s), landed, landed + 0.1) * (1 - ramp(mergedAt(s), 0, 0.2));
  };

const pile: Place = ({ pages }, s, out) => {
  out.x = pages.pile.x;
  out.y = pages.outline.y + pages.outline.h + UNDER;
  out.shown = during(s, 3.85, 4, 5.05, 5.15);
  out.changed = squeezedAt(s);
};

/** The two names of the video meet where the film turns into sound. */
const sweep = ({ width }: Scenery, s: number) => soundAt(s) * width;
const video: Place = (scenery, s, out) => {
  const { strip, width } = scenery;
  out.x = Math.max(scenery.gutter, sweep(scenery, s) + 12);
  out.y = strip.bottom + UNDER;
  out.shown = during(s, 6.05, 6.2, 7.4, 7.5) * (out.x + 130 < width ? 1 : 0);
};
const audio: Place = (scenery, s, out) => {
  const { strip } = scenery;
  out.x = scenery.gutter;
  out.y = strip.bottom + UNDER;
  out.shown =
    during(s, 6.35, 6.36, 7.2, 7.35) *
    ramp(sweep(scenery, s), scenery.gutter + 110, scenery.gutter + 145);
};

const text: Place = ({ firstWord: { y }, gutter }, s, out) => {
  out.x = gutter;
  out.y = y - 40;
  out.shown = during(s, 7.62, 7.78, 8.7, 8.8);
};

const file =
  (index: number): Place =>
  ({ folder: { left, top, cell } }, s, out) => {
    out.x = left + ((FILES[index].left + FILES[index].right + 1) / 2) * cell;
    out.y = top + FOLDER.rows * cell + UNDER;
    out.shown = during(s, 9.4 + index * 0.08, 9.55 + index * 0.08, 9.88, 10);
  };

const PLACES: Record<string, Place> = {
  photo,
  "page-1": page(0),
  "page-2": page(1),
  "page-3": page(2),
  "page-4": page(3),
  pile,
  video,
  audio,
  text,
  "file-1": file(0),
  "file-2": file(1),
};

export class Names {
  private readonly spot: Spot = { x: 0, y: 0, shown: 0, changed: 0 };
  private readonly els = [...document.querySelectorAll<HTMLElement>("[data-name]")];

  /** `only` limits it to the names of one scene, for the still layout. */
  render(scenery: Scenery, s: number, only?: HTMLElement): void {
    for (const el of this.els) {
      if (only && !only.contains(el)) continue;
      const { spot } = this;
      spot.changed = 0;
      PLACES[el.dataset.name ?? ""]?.(scenery, s, spot);
      el.style.visibility = spot.shown > 0.01 ? "visible" : "hidden";
      el.style.opacity = spot.shown.toFixed(3);
      el.style.translate = `${spot.x.toFixed(1)}px ${spot.y.toFixed(1)}px`;
      el.style.setProperty("--changed", ramp(spot.changed, 0.35, 0.65).toFixed(3));
    }
  }
}
