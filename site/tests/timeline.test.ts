import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  FILM_END,
  PICTURES,
  SCENES,
  type SceneId,
  captionOpacity,
  filedAt,
  poseAt,
  restOf,
  snap,
  writtenAt,
} from "../src/story/timeline.ts";

const ids = Object.keys(SCENES) as SceneId[];
const steps = Array.from({ length: Math.round(FILM_END * 100) + 1 }, (_, i) => i / 100);

test("every scene shows its caption in full where it rests", () => {
  for (const id of ids) {
    for (const stacked of [false, true]) assert.equal(captionOpacity(id, restOf(id, stacked)), 1);
  }
});

test("two captions never share the screen", () => {
  for (const s of steps) {
    const shown = ids.filter((id) => captionOpacity(id, s) > 0);
    assert.ok(shown.length <= 1, `${shown.join(" and ")} at ${s}`);
  }
});

test("the page and the clock agree on the scenes and their resting places", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const found = [...html.matchAll(/data-scene="(\w+)" data-rest="([\d.]+)"/g)];
  assert.deepEqual(
    found.map(([, id, rest]) => [id, Number(rest)]),
    ids.map((id) => [id, SCENES[id].rest]),
  );
});

test("the tiles only ever move forward through the pictures, from the first to the last", () => {
  assert.equal(poseAt(0), 0);
  assert.equal(poseAt(FILM_END), PICTURES.length - 1);
  for (let i = 1; i < steps.length; i++) assert.ok(poseAt(steps[i]) >= poseAt(steps[i - 1]));
});

test("the sentence is complete where its scene rests, and gone before the next caption", () => {
  assert.ok(writtenAt(SCENES.text.rest) > 1.1);
  assert.ok(filedAt(SCENES.text.rest) < 0);
  assert.ok(filedAt(SCENES.private.window[0]) > 1.04);
});

test("a part that clicks into place starts at 0 and ends at 1", () => {
  assert.equal(snap(0, 0, 1), 0);
  assert.equal(snap(1, 0, 1), 1);
  assert.ok(snap(0.7, 0, 1) > 1);
});
