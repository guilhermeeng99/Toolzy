// The still version: every scene is a screen of its own, drawn once at its best moment.
// For reduced motion, and for windows too short to pin the story without cutting its text.
import { type Pen, drawTiles } from "./draw.ts";
import type { Names } from "./names.ts";
import {
  type Place,
  fitCanvas,
  isPrinting,
  noteRest,
  penFor,
  readBox,
  readEnd,
  sceneEl,
  sceneEls,
  sceneId,
} from "./page.ts";
import { buildScenery } from "./scenery.ts";
import type { Moment } from "./tiles.ts";
import type { SceneId } from "./timeline.ts";
import type { Transcript } from "./transcript.ts";

interface Still {
  el: HTMLElement;
  canvas: HTMLCanvasElement;
  pen: Pen;
}

const stillAt = (s: number): Moment => ({
  s,
  time: 0,
  life: 0,
  intro: 1,
  pointer: { x: 0, y: 0, energy: 0 },
});

export class Stills {
  private readonly stills: Still[];
  private readonly observer: ResizeObserver;
  private readonly off = new AbortController();
  /** Noted while scrolling: once the window has changed, the scroll position means another scene. */
  private kept: Place = { scene: "hero", end: undefined };

  constructor(
    private readonly transcript: Transcript,
    private readonly names: Names,
  ) {
    this.stills = sceneEls().map((el) => {
      const canvas = document.createElement("canvas");
      canvas.ariaHidden = "true";
      el.prepend(canvas);
      return { el, canvas, pen: penFor(canvas) };
    });
    this.refresh();
    this.observer = new ResizeObserver(() => this.refresh());
    this.observer.observe(sceneEl("text"));
    const { signal } = this.off;
    window.addEventListener("scroll", () => this.remember(), { passive: true, signal });
    this.remember();
  }

  place(): Place {
    return this.kept;
  }

  /** Notes the scene that fills most of the screen. */
  private remember(): void {
    if (isPrinting()) return;
    const middle = window.innerHeight / 2;
    const still = this.stills.find(({ el }) => el.getBoundingClientRect().bottom > middle);
    this.kept = { scene: still ? sceneId(still.el) : "download", end: readEnd(middle) };
  }

  goTo(id: SceneId): void {
    sceneEl(id).scrollIntoView({ behavior: "instant" });
  }

  refresh(): void {
    if (isPrinting()) return;
    this.transcript.render(2, -1);
    this.names.measure();
    for (const { el, canvas, pen } of this.stills) {
      const scenery = buildScenery(readBox(el, this.transcript, sceneEl("text")));
      const rest = noteRest(el, scenery.stacked);
      fitCanvas(canvas, pen.ctx, el);
      drawTiles(pen, scenery, stillAt(rest));
      this.names.render(scenery, rest, el);
    }
  }

  stop(): void {
    this.off.abort();
    this.observer.disconnect();
    for (const { canvas } of this.stills) canvas.remove();
  }
}
