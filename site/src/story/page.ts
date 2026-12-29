// What the story reads from the page: its elements, the space the captions leave, the colours.
import type { Pen } from "./draw.ts";
import type { Box, Rooms } from "./scenery.ts";
import type { Area } from "./tiles.ts";
import { type SceneId, restOf } from "./timeline.ts";
import type { Transcript } from "./transcript.ts";

/** Air kept between a caption and the edge of the screen when deciding whether it fits. */
const EDGE = 12;
/** Side by side or stacked: the same query story.css uses, so the two can never disagree. */
const SIDE_BY_SIDE = "(width >= 640px) and (min-aspect-ratio: 21/20)";

/** Where the reader is: in a scene, or, once the story scrolls away, where its end sits on screen. */
export interface Place {
  scene: SceneId;
  end: number | undefined;
}

export function find<T extends HTMLElement>(selector: string): T {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Landing page: ${selector} is missing`);
  return el;
}

export const sceneEl = (id: SceneId) => find(`[data-scene="${id}"]`);
const captionEl = (id: SceneId) => find(`[data-scene="${id}"] .caption`);
export const sceneEls = () => [...document.querySelectorAll<HTMLElement>("[data-scene]")];
export const sceneId = (el: HTMLElement) => el.dataset.scene as SceneId;
/** Printing lays the page out for paper for a moment: nothing about the story may follow it there. */
export const isPrinting = () => matchMedia("print").matches;
const headerHeight = () => find(".site-header").offsetHeight;

/** Where a scene rests in this window, noted in its `data-rest` too. */
export function noteRest(el: HTMLElement, stacked: boolean): number {
  const rest = restOf(sceneId(el), stacked);
  el.dataset.rest = String(rest);
  return rest;
}

/** Where the end of the story sits, in px from the top, if it has scrolled above `line`. */
export function readEnd(line: number): number | undefined {
  const { bottom } = find("#film").getBoundingClientRect();
  return bottom < line - 1 ? bottom : undefined;
}

/** Puts the end of the story back where it was after its height changed. */
export function restoreEnd(end: number): void {
  const { bottom } = find("#film").getBoundingClientRect();
  window.scrollBy({ top: bottom - end, behavior: "instant" });
}

type Reader = Pick<Window, "scrollY" | "scrollTo" | "requestAnimationFrame"> &
  Pick<EventTarget, "addEventListener">;

/**
 * Puts the reader back after printing. Paper needs a much shorter page than the story, so the
 * browser moves them up, and leaves them there. `onBack` runs once they are in their place again.
 */
export function keepPlaceInPrint(onBack: () => void, page: Reader = window): void {
  let top: number | undefined;
  page.addEventListener("beforeprint", () => {
    // Printing again before the last time was put right: that place is still the reader's.
    top ??= page.scrollY;
  });
  const goBack = () => {
    if (top === undefined) return;
    page.scrollTo({ top, behavior: "instant" });
    top = undefined;
    onBack();
  };
  // By the second frame the screen's own layout is back, and so is the room to scroll.
  page.addEventListener("afterprint", () => {
    page.requestAnimationFrame(() => page.requestAnimationFrame(goBack));
  });
}

/** The tile colours, in the order of the tone numbers in tiles.ts. */
const TONES = ["ink", "deep", "blue", "sky", "haze", "paper"];
/** Windows contrast themes choose the page's background, so the tiles take their colours too. */
const CONTRAST = ["CanvasText", "CanvasText", "LinkText", "LinkText", "GrayText", "GrayText"];

export function penFor(canvas: HTMLCanvasElement): Pen {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Landing page: no 2D canvas");
  if (matchMedia("(forced-colors: active)").matches)
    return { ctx, paper: "Canvas", tones: CONTRAST };
  const css = getComputedStyle(document.documentElement);
  return {
    ctx,
    paper: css.getPropertyValue("--color-snow-white"),
    tones: TONES.map((tone) => css.getPropertyValue(`--color-tile-${tone}`)),
  };
}

/** Sizes the canvas in device pixels. This clears it: draw again right after. */
export function fitCanvas(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  el: HTMLElement,
): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(el.clientWidth * dpr);
  canvas.height = Math.round(el.clientHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

/** Offsets, not client rects: a caption that is still sliding in has already got its place. */
function captionBox(id: SceneId): Area {
  const { offsetLeft: x, offsetTop: y, offsetWidth: w, offsetHeight: h } = captionEl(id);
  return { x, y, w, h };
}

/** Measures what the captions leave free, so text and drawing never share a spot. */
export function readBox(el: HTMLElement, transcript: Transcript, sentenceIn: HTMLElement): Box {
  const captions: Rooms = {
    hero: captionBox("hero"),
    image: captionBox("image"),
    pdf: captionBox("pdf"),
    media: captionBox("media"),
    private: captionBox("private"),
    download: captionBox("download"),
  };
  return {
    width: el.clientWidth,
    height: el.clientHeight,
    header: headerHeight(),
    gutter: Number.parseFloat(getComputedStyle(sceneEl("text")).paddingLeft),
    stacked: !matchMedia(SIDE_BY_SIDE).matches,
    captions,
    words: transcript.measure(sentenceIn),
  };
}

/** The least height a drawing needs above or below its caption. */
const DRAWING = 130;

/**
 * Whether every caption fits on one screen, with room for its drawing. If not, pinning would cut
 * text nobody could reach.
 */
export function captionsFit(screen: number): boolean {
  const free = screen - headerHeight() - EDGE * 2;
  const beside = matchMedia(SIDE_BY_SIDE).matches;
  return sceneEls().every((el) => {
    const id = sceneId(el);
    const caption = captionEl(id).offsetHeight;
    if (id === "text") return caption + find("#transcript").offsetHeight + EDGE * 2 <= free;
    return caption + (beside && id !== "media" ? 0 : DRAWING) <= free;
  });
}
