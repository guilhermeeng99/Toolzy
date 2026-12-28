// The sentence the speech turns into. It stays one readable string for screen readers; what
// shows is a copy split into words, each written down as its tiles land under it.
import type { WordBox } from "./pictures/words.ts";
import { ramp } from "./timeline.ts";

interface Word {
  el: HTMLElement;
  /** Share of the sentence written once this word is. */
  to: number;
}

export class Transcript {
  private readonly copy: HTMLElement;
  private readonly words: Word[];

  constructor(root: HTMLElement) {
    const text = root.textContent?.trim() ?? "";
    this.copy = document.createElement("span");
    this.copy.className = "words";
    this.copy.ariaHidden = "true";
    const spoken = document.createElement("span");
    spoken.className = "sr-only";
    spoken.textContent = text;
    let at = 0;
    const length = text.replace(/\s/g, "").length;
    this.words = text.split(/\s+/).map((word) => {
      const el = document.createElement("span");
      el.className = "word";
      el.textContent = word;
      this.copy.append(el, " ");
      at += word.length;
      return { el, to: at / length };
    });
    root.replaceChildren(spoken, this.copy);
  }

  /** Reads where each word landed, relative to `origin` (the box the canvas covers). */
  measure(origin: HTMLElement): WordBox[] {
    const base = origin.getBoundingClientRect();
    return this.words.map(({ el }) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      return { x: left - base.left, y: top - base.top, w: width, h: height };
    });
  }

  /** Both 0..1: how far the sentence is written, and how far it is taken away, last word first. */
  render(written: number, taken: number): void {
    // Contrast themes paint a box behind any text, even see-through text: take it off the page.
    this.copy.style.visibility = written > 0 && taken < 1.1 ? "visible" : "hidden";
    for (const { el, to } of this.words) {
      const gone = ramp(taken, 0.94 - to, 1.04 - to);
      const shown = ramp(written, to - 0.06, to + 0.02) * (1 - gone);
      el.style.opacity = shown.toFixed(3);
    }
  }
}
