// What the story does with the page itself, as far as it can be tried without a browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { keepPlaceInPrint } from "../src/story/page.ts";

/** A window that only scrolls, prints and draws frames when told to. */
class FakeWindow extends EventTarget {
  scrollY = 0;
  private frames: FrameRequestCallback[] = [];
  requestAnimationFrame(callback: FrameRequestCallback): number {
    return this.frames.push(callback);
  }
  scrollTo(to?: ScrollToOptions | number): void {
    if (typeof to === "object") this.scrollY = to.top ?? 0;
  }
  /** The browser moves the reader up, because paper needs a shorter page. */
  print(up: number): void {
    this.dispatchEvent(new Event("beforeprint"));
    this.scrollY = up;
    this.dispatchEvent(new Event("afterprint"));
  }
  frame(): void {
    for (const callback of this.frames.splice(0)) callback(0);
  }
}

function setUp() {
  const page = new FakeWindow();
  const came: number[] = [];
  keepPlaceInPrint(() => came.push(page.scrollY), page);
  return { page, came };
}

test("printing leaves the reader where they were", () => {
  const { page, came } = setUp();
  for (const place of [13735, 10035, 0]) {
    page.scrollY = place;
    page.print(3893);
    page.frame();
    assert.equal(page.scrollY, 3893, "not before the screen has its own layout again");
    page.frame();
    assert.equal(page.scrollY, place);
  }
  assert.deepEqual(came, [13735, 10035, 0]);
});

test("printing twice in a row still remembers the first place", () => {
  const { page, came } = setUp();
  page.scrollY = 13735;
  page.print(3893);
  page.print(3893);
  page.frame();
  page.frame();
  assert.equal(page.scrollY, 13735);
  assert.deepEqual(came, [13735]);
});

test("a reader who has scrolled on after printing is left alone", () => {
  const { page } = setUp();
  page.scrollY = 500;
  page.print(100);
  page.frame();
  page.frame();
  page.scrollY = 900;
  page.frame();
  assert.equal(page.scrollY, 900);
});
