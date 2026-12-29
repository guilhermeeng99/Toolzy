// The passages that went wrong once, so they stay right: see docs/specs/landing-page.md.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { type Pen, drawTiles } from "../src/story/draw.ts";
import { COMPUTER_CELLS, SCREEN } from "../src/story/pictures/computer.ts";
import { KNIFE_CELLS } from "../src/story/pictures/knife.ts";
import { isFront } from "../src/story/pictures/pages.ts";
import { STRIP, STRIP_CELLS } from "../src/story/pictures/strip.ts";
import { type Scenery, buildScenery } from "../src/story/scenery.ts";
import { TILES, newTile, range, smooth, turn } from "../src/story/tiles.ts";
import {
  FILM_END,
  PICTURES,
  SCENES,
  captionOpacity,
  dealtAt,
  droppedAt,
  liftedAt,
  mergedAt,
  poseAt,
  pulledAt,
  resizedAt,
  restOf,
} from "../src/story/timeline.ts";
import { SIZES, at, boxFor } from "./window.ts";

const poseOf = (name: (typeof PICTURES)[number]) => PICTURES.indexOf(name);
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

/** How many screens of scroll `still` holds for, counted in hundredths. */
const screens = (still: (s: number) => boolean) =>
  Array.from({ length: FILM_END * 100 }, (_, i) => i / 100).filter(still).length / 100;

/** The moment at which a share `k` of the move from picture `p` to the next has passed. */
function momentOf(p: number, k: number): number {
  let [low, high] = [0, FILM_END];
  while (high - low > 1e-4) {
    const middle = (low + high) / 2;
    if (poseAt(middle) < p + k) low = middle;
    else high = middle;
  }
  return low;
}

interface Square {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Paints a moment and hands over the box of every square with its colour, from back to front. */
function paint(scenery: Scenery, s: number, square: (box: Square, colour: string) => void): void {
  let path: Square[] = [];
  const ctx = {
    fillStyle: "",
    beginPath: () => {
      path = [];
    },
    rect: (x: number, y: number, w: number, h: number) =>
      path.push({ left: x, top: y, right: x + w, bottom: y + h }),
    moveTo: (x: number, y: number) => path.push({ left: x, top: y, right: x, bottom: y }),
    lineTo: (x: number, y: number) => {
      const box = path[path.length - 1];
      box.left = Math.min(box.left, x);
      box.top = Math.min(box.top, y);
      box.right = Math.max(box.right, x);
      box.bottom = Math.max(box.bottom, y);
    },
    fill: () => {
      for (const box of path) square(box, ctx.fillStyle);
    },
    ...Object.fromEntries(["closePath", "stroke", "clearRect"].map((name) => [name, () => {}])),
  };
  const pen = { ctx, paper: "0", tones: ["1", "2", "3", "4", "5", "6"] } as unknown as Pen;
  drawTiles(pen, scenery, at(s));
}

/** The vertical reach of everything the story paints at a moment, tiles and their paper alike. */
function painted(scenery: Scenery, s: number): { top: number; bottom: number } {
  const reach = { top: 1e9, bottom: -1e9 };
  paint(scenery, s, ({ top, bottom }) => {
    reach.top = Math.min(reach.top, top);
    reach.bottom = Math.max(reach.bottom, bottom);
  });
  return reach;
}

/** The colour that shows at every `step` px of the window. */
function seen(scenery: Scenery, s: number, step: number): Uint8Array {
  const cols = Math.ceil(scenery.width / step);
  const rows = Math.ceil(scenery.height / step);
  const colours = new Uint8Array(cols * rows);
  paint(scenery, s, ({ left, top, right, bottom }, colour) => {
    const [from, to] = [Math.max(0, Math.ceil(left / step)), Math.min(cols, right / step)];
    for (let r = Math.max(0, Math.ceil(top / step)); r < Math.min(rows, bottom / step); r++) {
      for (let c = from; c < to; c++) colours[r * cols + c] = Number(colour);
    }
  });
  return colours;
}

test("the computer stands finished for at least 0.8 screens, with its caption", () => {
  const finished = (s: number) =>
    poseAt(s) === poseOf("computer") && droppedAt(s) === 1 && captionOpacity("private", s) === 1;
  assert.ok(screens(finished) >= 0.8, `${screens(finished)}`);
  assert.ok(finished(SCENES.private.rest));
});

test("the folder and its files stay on the screen of the computer", () => {
  for (const { part, c, r } of COMPUTER_CELLS) {
    if (part === "stand" || part === "frame") continue;
    assert.ok(c >= SCREEN.left && c < SCREEN.right && r >= SCREEN.top && r < SCREEN.bottom, part);
  }
});

test("the smaller photo and the four pages each hold still long enough to be read", () => {
  const smaller = (s: number) => poseAt(s) === poseOf("photo") && resizedAt(s) === 1;
  assert.ok(screens(smaller) >= 0.4, `photo ${screens(smaller)}`);
  const laidOut = (s: number) =>
    poseAt(s) === poseOf("pages") && dealtAt(s) === 1 && mergedAt(s) === 0;
  assert.ok(screens(laidOut) >= 0.35, `pages ${screens(laidOut)}`);
});

test("the film holds still before it turns into sound", () => {
  const whole = (s: number) => poseAt(s) === poseOf("strip") && pulledAt(s) === 1;
  assert.ok(screens(whole) >= 0.4, `${screens(whole)}`);
});

/** Whether a slot of the film shows the cake of its second frame. */
function isSecondCake(slot: number): boolean {
  const period = STRIP.cols / 4;
  const inFrame = STRIP_CELLS[slot].c - period;
  return inFrame >= 2 && inFrame <= 15;
}

test("on a phone the film rests with a whole cake beside the first of the sound", () => {
  const tile = newTile();
  for (const [w, h] of SIZES) {
    const scenery = buildScenery(boxFor(w, h));
    if (!scenery.stacked) continue;
    const { strip, dance } = scenery;
    const p = poseOf("strip");
    const rest = restOf("media", true);
    const { order, span } = dance.moves[p];
    strip.prepare(at(rest));
    const gone = (slot: number) =>
      smooth(turn(poseAt(rest) - p, order[dance.tileIn[p][slot]], span));
    for (const slot of range(TILES).filter(isSecondCake)) {
      strip.place(slot, tile);
      const where = `${w}x${h}: column ${STRIP_CELLS[slot].c}`;
      assert.ok(tile.x > 0 && tile.x < w, `${where} is off the screen`);
      assert.ok(gone(slot) < 0.25, `${where} has left`);
    }
    const sound = range(TILES).filter((slot) => gone(slot) === 1).length;
    assert.ok(sound > TILES * 0.05, `${w}x${h}: ${sound} tiles of sound`);
  }
});

test("the PDF leaves as film from behind its page, without a loose tile", () => {
  for (const [w, h] of SIZES) {
    const scenery = buildScenery(boxFor(w, h));
    const { strip, dance } = scenery;
    assert.ok(dance.moves[poseOf("pages")].under, "the film comes out from under the page");
    const [half, slack] = [(STRIP.rows * strip.cell) / 2, strip.cell];
    for (let s = 5.3; s < 6.9; s += 0.02) {
      if (liftedAt(s) < 1) continue;
      const { top, bottom } = painted(scenery, s);
      const where = `${w}x${h} at ${s.toFixed(2)}`;
      assert.ok(top >= strip.middle - half - slack, where);
      assert.ok(bottom <= strip.middle + half + slack, where);
    }
  }
});

test("a tile of the page only lets go when the film passes right behind it", () => {
  const p = poseOf("pages");
  const [from, to] = [newTile(), newTile()];
  for (const [w, h] of SIZES) {
    const { pictures, strip, dance } = buildScenery(boxFor(w, h));
    const { order, span } = dance.moves[p];
    for (let n = 0; n < TILES; n++) {
      if (!isFront(dance.slotOf[p][n])) continue;
      const halfway = at(momentOf(p, order[n] * (1 - span) + span / 2));
      pictures[p].prepare(halfway);
      pictures[p + 1].prepare(halfway);
      pictures[p].place(dance.slotOf[p][n], from);
      pictures[p + 1].place(dance.slotOf[p + 1][n], to);
      const hop = Math.abs(to.x - from.x) / strip.cell;
      assert.ok(hop < 4, `${w}x${h}: ${hop.toFixed(1)} tiles sideways`);
    }
  }
});

test("the lock comes out from behind the PDF bit by bit, never in a single frame", () => {
  for (const [w, h] of SIZES) {
    const scenery = buildScenery(boxFor(w, h));
    // Three by three points in each cell of the squeezed pile.
    const step = scenery.pages.pileCell * 0.22;
    let before = seen(scenery, 4.79, step);
    for (let s = 4.792; s < 5.3; s += 0.002) {
      const now = seen(scenery, s, step);
      const changed = now.filter((colour, i) => colour !== before[i]).length / 9;
      assert.ok(changed < 40, `${w}x${h} at ${s.toFixed(3)}: ${changed} tiles at once`);
      if (s < 4.805) assert.equal(changed, 0, `${w}x${h} at ${s.toFixed(3)}`);
      before = now;
    }
  }
});

test("no tile crosses the lower edge of a phone's stage, so none is cut off there", () => {
  for (const [w, h] of [
    [390, 754],
    [360, 650],
  ]) {
    const scenery = buildScenery(boxFor(w, h));
    for (let s = 0; s <= FILM_END; s += 0.05) {
      assert.ok(painted(scenery, s).bottom <= h, `${w}x${h} at ${s.toFixed(2)}`);
    }
  }
});

test("the corkscrew stands clear of the blade", () => {
  for (const [w, h] of SIZES) {
    const [knife] = buildScenery(boxFor(w, h)).pictures;
    knife.prepare(at(0));
    const tile = newTile();
    const reach = { corkscrew: -1e9, blade: 1e9 };
    for (let slot = 0; slot < TILES; slot++) {
      knife.place(slot, tile);
      const { tool, u } = KNIFE_CELLS[slot];
      const half = (tile.size / 2) * 1.4;
      // From where the blade starts to show above the handle.
      if (tool === 1 && u > 9) reach.corkscrew = Math.max(reach.corkscrew, tile.x + half);
      if (tool === 2) reach.blade = Math.min(reach.blade, tile.x - tile.size / 2);
    }
    assert.ok(reach.blade - reach.corkscrew > tile.size, `${w}x${h}`);
  }
});

test("the page says plainly when a photo is replaced, and promises no second file", () => {
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  assert.match(text, /such as a JPG made into a smaller JPG, the new one takes the place of/);
  assert.doesNotMatch(text, /original (stays|is kept|is never)|never (touched|changed|replaced)/i);
});

test("names that change say so to a screen reader, and no text has a long dash", () => {
  for (const name of ["photo-after", "pile-after"]) {
    const [, inside] = html.match(new RegExp(`data-name="${name}"[^>]*>([\\s\\S]*?)</p>`)) ?? [];
    assert.match(inside ?? "", /becomes/, name);
  }
  assert.ok(!html.includes("\u2014"));
});
