// The sound of the video: bars that are as tall as the sound is loud, and always use every tile.
import {
  type Area,
  BLUE,
  COVER,
  FLAT,
  type Moment,
  type Picture,
  TILES,
  type Tile,
  chance,
} from "../tiles.ts";

/** Loudness (0..1) at `x` (0..1): bursts of speech with pauses, the same for the same input. */
export function loudness(x: number): number {
  const phrase = Math.sin(x * Math.PI * 5.2 + 0.5) ** 2;
  const syllable = 0.5 + 0.5 * Math.sin(x * 74) * Math.sin(x * 23 + 1);
  const grain = 0.72 + 0.28 * chance(Math.round(x * 997));
  return (0.1 + 0.9 * phrase * syllable) * grain;
}

/** Shares `total` tiles out over `count` bars by loudness, at least one each. */
export function barHeights(count: number, total: number): number[] {
  const loud = Array.from({ length: count }, (_, i) => loudness((i + 0.5) / count));
  const sum = loud.reduce((a, b) => a + b, 0);
  const heights: number[] = [];
  let [wanted, given] = [0, 0];
  for (const l of loud) {
    wanted += (l / sum) * (total - count);
    const height = 1 + Math.round(wanted) - (given - heights.length);
    heights.push(height);
    given += height;
  }
  return heights;
}

export class Bars implements Picture {
  readonly layers = FLAT;
  readonly middle: number;
  /** Per slot: its bar, and its place in it from bottom to top. */
  readonly bar = new Int16Array(TILES);
  readonly up = new Int16Array(TILES);
  readonly heights: number[];
  readonly pitch: number;
  private readonly cell: number;
  private readonly left: number;
  private time = 0;
  private life = 0;

  constructor(area: Area, screen: number) {
    // As many bars as it takes for the average one to be about a fifth of the free height.
    const count = Math.round(Math.sqrt((TILES * screen * 0.8) / Math.max(60, area.h * 0.3)));
    this.pitch = (screen * 1.04) / count;
    this.left = -screen * 0.02;
    this.heights = barHeights(count, TILES);
    const tallest = Math.max(...this.heights);
    this.cell = Math.min(this.pitch * 0.86, (area.h * 0.94) / tallest);
    this.middle = area.y + area.h / 2;
    let slot = 0;
    this.heights.forEach((height, bar) => {
      for (let up = 0; up < height; up++, slot++) {
        this.bar[slot] = bar;
        this.up[slot] = up;
      }
    });
  }

  prepare(m: Moment): void {
    this.time = m.time;
    this.life = m.life;
  }

  place(slot: number, out: Tile): void {
    const bar = this.bar[slot];
    const height = this.heights[bar];
    // The bars breathe a little, as if the sound were playing.
    const beat = 1 + 0.1 * this.life * Math.sin(this.time * 6 - bar * 0.55);
    out.x = this.left + (bar + 0.5) * this.pitch;
    out.y = this.middle - (this.up[slot] + 0.5 - height / 2) * this.cell * beat;
    out.size = this.cell * COVER;
    out.angle = 0;
    out.tone = BLUE;
    out.flip = 1;
  }
}
