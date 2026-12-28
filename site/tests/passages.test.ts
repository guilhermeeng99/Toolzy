// The passages that went wrong once, so they stay right: see docs/specs/landing-page.md.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { type Pen, drawTiles } from "../src/story/draw.ts";
import { COMPUTER_CELLS, SCREEN } from "../src/story/pictures/computer.ts";
import { KNIFE_CELLS } from "../src/story/pictures/knife.ts";
import { isFront } from "../src/story/pictures/pages.ts";
import { STRIP } from "../src/story/pictures/strip.ts";
import { type Scenery, buildScenery } from "../src/story/scenery.ts";
import { TILES, newTile } from "../src/story/tiles.ts";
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
  resizedAt,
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

/** The vertical reach of everything the story paints at a moment, tiles and their paper alike. */
function painted(scenery: Scenery, s: number): { top: number; bottom: number } {
  const reach = { top: 1e9, bottom: -1e9 };
  const see = (y: number) => {
    reach.top = Math.min(reach.top, y);
    reach.bottom = Math.max(reach.bottom, y);
  };
  const ctx = {
    rect: (_x: number, y: number, _w: number, h: number) => [y, y + h].forEach(see),
    moveTo: (_x: number, y: number) => see(y),
    lineTo: (_x: number, y: number) => see(y),
    ...Object.fromEntries(
      ["beginPath", "closePath", "fill", "stroke", "clearRect"].map((name) => [name, () => {}]),
    ),
  };
  const pen = { ctx, paper: "", tones: [] } as unknown as Pen;
  drawTiles(pen, scenery, at(s));
  return reach;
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
