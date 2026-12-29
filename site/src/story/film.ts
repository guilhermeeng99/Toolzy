// The moving version: one pinned stage, one eased scroll value that drives the tiles, the captions
// and the file names. See docs/specs/landing-page.md.
import { drawTiles } from "./draw.ts";
import type { Names } from "./names.ts";
import {
  type Place,
  find,
  fitCanvas,
  isPrinting,
  noteRest,
  penFor,
  readBox,
  readEnd,
  restoreEnd,
  sceneEls,
  sceneId,
} from "./page.ts";
import { type Scenery, buildScenery } from "./scenery.ts";
import type { Moment } from "./tiles.ts";
import {
  FILM_END,
  SCENES,
  type SceneId,
  captionOpacity,
  clamp01,
  filedAt,
  restOf,
  writtenAt,
} from "./timeline.ts";
import type { Transcript } from "./transcript.ts";

const FOLLOW_MS = 120;
const LIFE_MS = 400;
const AWAKE_MS = 2000;
const INTRO_MS = 1700;

export class Film {
  private readonly track = find("#film");
  private readonly stage = find("#stage");
  private readonly canvas = find<HTMLCanvasElement>("#tiles");
  private readonly pen = penFor(this.canvas);
  private readonly scenes = sceneEls();
  private readonly moment: Moment = {
    s: 0,
    time: 0,
    life: 1,
    intro: 0,
    pointer: { x: 0, y: 0, energy: 0 },
  };
  private scenery: Scenery;
  private last = 0;
  private activeAt = performance.now();
  private raf = 0;
  private visible = true;
  private ratio = window.devicePixelRatio;
  /** Screens scrolled into the film, and where its end sits once it scrolls away: a resize restores them. */
  private kept: { s: number; end: number | undefined } = { s: 0, end: undefined };
  private readonly off = new AbortController();
  private readonly observers: { disconnect(): void }[] = [];

  /** `fresh` is false when the film takes over from the stills: then the reader has a place already. */
  constructor(
    private readonly transcript: Transcript,
    private readonly names: Names,
    fresh: boolean,
  ) {
    this.track.style.setProperty("--film-end", String(FILM_END));
    this.scenery = this.measure();
    this.remember();
    this.moment.s = this.kept.s;
    if (this.moment.s > 0) this.moment.intro = 1;
    this.listen();
    this.followHash(fresh);
    // Now, not on the first frame: a tab opened in the background gets no frames at all.
    this.render();
    this.wake();
  }

  private measure(): Scenery {
    fitCanvas(this.canvas, this.pen.ctx, this.stage);
    this.names.measure();
    const scenery = buildScenery(readBox(this.stage, this.transcript, this.stage));
    for (const el of this.scenes) noteRest(el, scenery.stacked);
    return scenery;
  }

  private goal(): number {
    const scrolled = -this.track.getBoundingClientRect().top / Math.max(1, this.stage.clientHeight);
    return Math.min(FILM_END, Math.max(0, scrolled));
  }

  /** Notes where the reader is, unless the window has just changed and nothing is measured yet. */
  private remember(): void {
    if (isPrinting() || this.stage.clientHeight !== this.scenery.height) return;
    this.kept = { s: this.goal(), end: readEnd(this.stage.clientHeight) };
  }

  /** Measures again and keeps the reader where they were: a screen of scroll has a new length. */
  refresh(): void {
    if (isPrinting()) return;
    const { s, end } = this.kept;
    const moved = this.stage.clientHeight !== this.scenery.height;
    this.ratio = window.devicePixelRatio;
    this.scenery = this.measure();
    if (moved && s > 0) {
      if (end !== undefined) restoreEnd(end);
      else this.scrollToScreen(s, "instant");
      this.moment.s = this.goal();
    }
    this.remember();
    // In the same frame: resizing the canvas has just wiped it.
    this.render();
    this.wake();
  }

  /** While the stage is away nothing is drawn, so it comes back as it should be, not as it was. */
  private catchUp(): void {
    this.moment.s = this.goal();
    this.render();
  }

  private listen(): void {
    const { signal } = this.off;
    const passive = { passive: true, signal };
    const onResize = new ResizeObserver(() => this.refresh());
    onResize.observe(this.stage);
    const onView = new IntersectionObserver(([entry]) => {
      this.visible = entry?.isIntersecting ?? true;
      this.catchUp();
      this.wake();
    });
    onView.observe(this.stage);
    this.observers.push(onResize, onView);
    const onScroll = () => {
      this.remember();
      this.wake();
    };
    window.addEventListener("scroll", onScroll, passive);
    document.addEventListener("visibilitychange", () => this.wake(), { signal });
    if (matchMedia("(hover: hover) and (pointer: fine)").matches) {
      this.stage.addEventListener("pointermove", (e) => this.touch(e), passive);
    }
    document.addEventListener("click", (e) => this.followLink(e), { signal });
    this.stage.addEventListener("focusin", (e) => this.showFocused(e), { signal });
  }

  place(): Place {
    const begun = this.scenes.map(sceneId).filter((id) => SCENES[id].window[0] <= this.kept.s);
    return { scene: begun[begun.length - 1] ?? "hero", end: this.kept.end };
  }

  stop(): void {
    this.off.abort();
    for (const observer of this.observers) observer.disconnect();
    cancelAnimationFrame(this.raf);
  }

  private touch(e: PointerEvent): void {
    const { pointer } = this.moment;
    pointer.x = e.clientX;
    pointer.y = e.clientY - this.stage.getBoundingClientRect().top;
    pointer.energy = Math.min(1, pointer.energy + Math.hypot(e.movementX, e.movementY) / 160);
    this.wake();
  }

  /** `#download` and `#top` live inside the pinned stage, so their place is a scroll position. */
  private sceneFor(hash: string): SceneId | undefined {
    return hash === "#download" ? "download" : hash === "#top" ? "hero" : undefined;
  }

  goTo(id: SceneId, behavior: ScrollBehavior = "instant"): void {
    this.scrollToScreen(restOf(id, this.scenery.stacked), behavior);
    // A jump lands on the finished scene instead of racing through the ones in between.
    if (behavior === "instant") this.moment.s = this.goal();
  }

  private scrollToScreen(s: number, behavior: ScrollBehavior): void {
    const top = window.scrollY + this.track.getBoundingClientRect().top;
    window.scrollTo({ top: top + s * this.stage.clientHeight, behavior });
  }

  private followLink(e: MouseEvent): void {
    if (e.defaultPrevented || e.button !== 0) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = (e.target as Element).closest?.("a[href^='#']");
    const hash = link?.getAttribute("href") ?? "";
    const id = this.sceneFor(hash);
    if (!id) return;
    e.preventDefault();
    if (location.hash !== hash) history.pushState(null, "", hash);
    this.goTo(id, "smooth");
    find(`[data-scene="${id}"] :is(h1, h2)`).focus({ preventScroll: true });
  }

  private followHash(fresh: boolean): void {
    const jump = () => {
      const id = this.sceneFor(location.hash);
      if (id) this.goTo(id, "instant");
    };
    window.addEventListener("hashchange", jump, { signal: this.off.signal });
    const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    // On a reload or a step back the browser already restores the reader's own position.
    if (fresh && entry?.type === "navigate" && location.hash) requestAnimationFrame(jump);
  }

  private showFocused(e: FocusEvent): void {
    const target = e.target as HTMLElement;
    const scene = target.closest<HTMLElement>("[data-scene]");
    if (!scene || !target.matches("a:focus-visible")) return;
    if (captionOpacity(sceneId(scene), this.goal()) < 0.9) this.goTo(sceneId(scene), "instant");
  }

  private wake(): void {
    this.activeAt = performance.now();
    // Moved to a screen with another pixel density: same size, but the tiles would blur.
    if (this.ratio !== window.devicePixelRatio) this.refresh();
    if (this.raf || !this.visible || document.hidden) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame((now) => this.frame(now));
  }

  private frame(now: number): void {
    const { moment } = this;
    const dt = Math.min(50, Math.max(0, now - this.last));
    this.last = now;
    const goal = this.goal();
    moment.s += (goal - moment.s) * (1 - Math.exp(-dt / FOLLOW_MS));
    if (Math.abs(goal - moment.s) < 0.0005) moment.s = goal;
    const awake = now - this.activeAt < AWAKE_MS ? 1 : 0;
    moment.life += (awake - moment.life) * (1 - Math.exp(-dt / LIFE_MS));
    moment.intro = clamp01(moment.intro + dt / INTRO_MS);
    moment.pointer.energy *= Math.exp(-dt / 500);
    moment.time += dt / 1000;
    this.render();
    const settled = moment.s === goal && moment.life < 0.005 && moment.intro === 1;
    const rest = settled || !this.visible || document.hidden;
    this.raf = rest ? 0 : requestAnimationFrame((next) => this.frame(next));
  }

  private render(): void {
    const { s } = this.moment;
    drawTiles(this.pen, this.scenery, this.moment);
    this.names.render(this.scenery, s);
    this.transcript.render(writtenAt(s), filedAt(s));
    for (const el of this.scenes) {
      const id = sceneId(el);
      const shown = captionOpacity(id, s);
      const leaving = s > SCENES[id].window[2] ? -1 : 1;
      el.style.setProperty("--shown", shown.toFixed(3));
      el.style.setProperty("--shift", `${((1 - shown) * 28 * leaving).toFixed(1)}px`);
      el.classList.toggle("is-shown", shown > 0.5);
    }
  }
}
