# Landing Page Spec

> **Status**: Shipped
> **Last updated**: 2026-12-28
> **Coverage**: the public page in [`site/`](../../site/): story, layouts, facts, drawing data

The page at <https://guilhermeeng99.github.io/Toolzy/> tells what Toolzy does as one
scroll-driven drawing, then gives the practical facts. It has no backend, no tracking and no
request to a third party.

The scroll mechanics (one pinned stage, everything driven by one eased scroll value) start from
the "Ambrel" design of the MIT-licensed
[MotionSites Claude skill](https://github.com/Motionsites-AI/claude-skill). The drawing, the
choreography, the palette, the words and the code are Toolzy's own.

Related specs: [design-system.md](design-system.md) (tokens) and the feature specs beside this
one, which are the source of every fact the page states.

---

## 1. The story

**Material:** 1,200 flat square tiles in six blues, the bits of one file. The same tiles make
every picture, because converting a file is rearranging the same bits. None is ever added, lost
or cross-faded: each travels from its place in one picture to its place in the next, in a
readable order.

| Scene | What the tiles do | What the page says |
|---|---|---|
| `hero` | The pocket knife from the logo; its tools swing open when the page loads | A pocket knife for your files. |
| `image` | Stream off the tools and paint a photo, row by row. The photo shrinks while a wave turns its tiles over: a HEIC becomes a smaller JPG | Photos that open anywhere. |
| `pdf` | The photo is cut into four strips, each dealt as a page. The pages go on one pile, are squeezed, then locked | Loose pages, one PDF. |
| `media` | The pile is pulled out to both sides as a film strip, which feeds itself into its own sound | Keep just the sound. |
| `text` | The sound bars fall over like dominoes and lie down as a block under each word | Speech, written down. |
| `private` | The words are picked up from the last one back and stacked as a folder with both files in it | Nothing leaves your PC. |
| `download` | The folder's front becomes the handle and the rest runs out into the tools, which click into place beside the button | Download Toolzy. |

## 2. Business rules

1. **Native scroll.** Nothing intercepts the wheel, trackpad or touch. The drawing is a pure
   function of the scroll position, so scrolling back plays it in reverse.
2. **All text is real HTML**, file names included, present without JavaScript and readable by a
   screen reader. The canvas is decorative (`aria-hidden`).
3. **Three layouts, one markup.** `html.motion`: pinned stage. `html.js` without `motion`
   (reduced motion, or a window too short for a caption and its drawing): each scene is its own
   still screen, drawn once. No JavaScript: plain stacked text with a still SVG of the knife.
4. **Failsafe.** If the story does not start within 4 s, or throws, the page falls back to the
   no-JavaScript layout.
5. **The drawing settles.** Ambient movement fades out about 4 s after the last scroll or pointer
   move, and drawing stops while the stage is off-screen or the tab is hidden.
6. **Order, never a blizzard.** Tiles leave and arrive by rows, columns or a sweep. A path may
   curve; it is never random.
7. **Text and drawing never share a spot** where a scene rests: each picture gets the part of the
   window its caption leaves free.
8. **Flat.** No glow, blur, gradient, glass or drop shadow.
9. **Facts only.** Every claim must be true in the feature specs and in the latest release. Only
   Windows builds are published, so the page offers only Windows. File names, sizes and the
   transcript are examples, not results or testimonials.
10. **Fonts are self-hosted**, so opening the page contacts no third party.

## 3. Edge cases

- `#download` and `#top` point at scenes inside the pinned stage: a click, a first load or a
  history move with that hash scrolls to the scene's place in the story.
- Keyboard focus on a link of a scene that is not showing scrolls to that scene.
- Rotating a phone, zooming or resizing keeps the reader in the same scene, and swaps between the
  pinned and the still layout when the captions stop or start to fit.
- Windows contrast themes: the tiles take the theme's own colours, and the transcript is only
  painted during its scene.
- Resizing or a late font load measures the transcript again, since its tiles lie under the real
  line breaks. A longer sentence gets fewer rows of tiles per word, never more than 1,200 tiles.

## 4. Drawing data

The pictures are drawn in code, in [`site/src/story/pictures/`](../../site/src/story/pictures/).
`pnpm draw` (in `site/`) writes `public/knife.svg` and the `public/tool-*.svg` mosaics from the
same tiles. Run it when the knife, a tile colour or a mosaic changes, and refresh
`public/og.png` (the hero at 1200x630) by hand.

`public/app-*.webp` are screenshots of the real interface (v0.1.19) with example files. Replace
them when those screens change.

## 5. Testing checklist

- [x] `pnpm test`: captions show in full at rest and never overlap; every picture uses all the
      tiles and stays on the screen; no tile is lost between two pictures
- [x] The page looks right at 1920x1080, 1440x900, 1024x768, 844x390, 390x844 and 360x740
- [x] Reduced motion, no JavaScript and contrast themes show all the text

## 6. Out of scope

- A dark theme (the product is light only).
- Other languages, analytics, a blog or a changelog.
