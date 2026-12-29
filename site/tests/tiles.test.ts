import assert from "node:assert/strict";
import { test } from "node:test";
import { barHeights } from "../src/story/pictures/bars.ts";
import { blocksFor } from "../src/story/pictures/words.ts";
import { type Scenery, buildScenery } from "../src/story/scenery.ts";
import { TILES, newTile } from "../src/story/tiles.ts";
import { PICTURES } from "../src/story/timeline.ts";
import { SIZES, at, boxFor } from "./window.ts";

/** A moment at which each picture is standing still. */
const STILL = [0, 2.2, 3.7, 6.9, 7.98, 9.5, 11.35, 13.1];
const sceneries = SIZES.map(([w, h]) => buildScenery(boxFor(w, h)));

/** Leftmost, topmost, rightmost and lowest tile edge of a picture. */
function extent({ pictures }: Scenery, p: number) {
  const tile = newTile();
  const box = { left: 1e9, top: 1e9, right: -1e9, bottom: -1e9 };
  pictures[p].prepare(at(STILL[p]));
  for (let slot = 0; slot < TILES; slot++) {
    pictures[p].place(slot, tile);
    assert.ok([tile.x, tile.y, tile.size, tile.angle, tile.flip].every(Number.isFinite));
    assert.ok(tile.size > 0 && tile.tone >= 0, `${PICTURES[p]} slot ${slot}`);
    const half = tile.size / 2;
    box.left = Math.min(box.left, tile.x - half);
    box.right = Math.max(box.right, tile.x + half);
    box.top = Math.min(box.top, tile.y - half);
    box.bottom = Math.max(box.bottom, tile.y + half);
  }
  return box;
}

test("every picture uses all the tiles and stays on the screen", () => {
  sceneries.forEach((scenery, i) => {
    PICTURES.forEach((name, p) => {
      const { left, top, right, bottom } = extent(scenery, p);
      const where = `${name} at ${SIZES[i].join("x")}`;
      assert.ok(top >= 60 && bottom <= scenery.height, where);
      // The film and its sound reach both sides on purpose, but for the gap around a tile. In a
      // very low window the film is short enough to be seen whole.
      const wide = name === "bars" || (name === "strip" && scenery.height > 480);
      if (wide) assert.ok(left <= 3 && right >= scenery.width - 3, where);
      else assert.ok(left >= 0 && right <= scenery.width, where);
    });
  });
});

test("pictures beside a caption stay clear of it", () => {
  const { captions, width, height } = boxFor(1440, 900);
  const scenery = buildScenery(boxFor(width, height));
  const edge = (name: (typeof PICTURES)[number]) => extent(scenery, PICTURES.indexOf(name));
  assert.ok(edge("knife").left > captions.hero.x + captions.hero.w);
  assert.ok(edge("photo").right < captions.image.x);
  assert.ok(edge("pages").left > captions.pdf.x + captions.pdf.w);
  assert.ok(edge("strip").bottom < captions.media.y);
  assert.ok(edge("bars").bottom < captions.media.y);
  assert.ok(edge("computer").left > captions.private.x + captions.private.w);
  assert.ok(edge("pocketed").right < captions.download.x);
});

test("no tile is lost or made up between two pictures", () => {
  for (const { dance } of sceneries) {
    assert.equal(dance.moves.length, PICTURES.length - 1);
    for (const slots of dance.slotOf) assert.equal(new Set(slots).size, TILES);
    for (const { order, span } of dance.moves) {
      assert.ok(order.every((at) => at >= 0 && at <= 1));
      assert.ok(span > 0 && span <= 1);
    }
  }
});

test("the sound uses every tile, and no bar is empty", () => {
  for (const count of [40, 63, 120]) {
    const heights = barHeights(count, TILES);
    assert.equal(heights.length, count);
    assert.equal(
      heights.reduce((a, b) => a + b, 0),
      TILES,
    );
    assert.ok(Math.min(...heights) >= 1);
  }
});

test("a long sentence gets thinner blocks instead of running out of tiles", () => {
  const word = { x: 0, y: 0, w: 200, h: 40 };
  const { blocks, rows } = blocksFor(Array.from({ length: 24 }, () => word));
  assert.ok(rows < 6);
  assert.ok(blocks.reduce((sum, { cols }) => sum + cols * rows, 0) <= TILES);
});
