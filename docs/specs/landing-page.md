# Landing Page Spec

> **Status**: Shipped
> **Last updated**: 2026-12-29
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
| `image` | Stream off the tools and paint a photo, row by row. The photo shrinks while a wave turns its tiles over: a HEIC becomes a smaller JPG, inside the outline of its old size, with the name and size of both | Photos that open anywhere. |
| `pdf` | The photo is cut into four strips, each dealt as a page. The four pages lie still, then go on one pile, are squeezed inside the outline of the old size, and locked: the lock slides out from behind the pile and round to the front | Loose pages, one PDF. |
| `media` | The locked page moves up and a film is pulled out from behind it to both sides, taking the page along column by column, the lock last. The film shows a birthday cake whose candles are blown out. It then feeds itself into its own sound | Keep just the sound. |
| `text` | The sound bars fall over like dominoes and lie down as a block under each word. Here the words are the picture: they are large, and the heading is small | Speech, written down. |
| `private` | The words are picked up from the last one back and build a computer: stand, frame, taskbar, then a folder on its screen with the sound file in it. The text file drops in beside it | Nothing leaves your PC. |
| `download` | The folder becomes the handle, the files the small tools and the screen's frame the big blade. The tools click into place beside the button | Download Toolzy. |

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
   curve; it is never random. What lies in front stays in front: a tile that covers others takes
   its own bit of paper along when it leaves, so a picture opens up piece by piece and nothing
   behind it appears in a single frame.
7. **Text and drawing never share a spot** where a scene rests: each picture gets the part of the
   window its caption leaves free. A caption comes in once the tiles have passed its place.
   Every finished picture rests: the computer for at least 0.8 screens, the smaller photo, the
   four loose pages and the whole film for about 0.4. Stacked, where little more than one frame of
   the film fits, its scene rests a little earlier, while one cake is still whole beside the first
   sound bars.
8. **Flat.** No glow, blur, gradient, glass or drop shadow.
9. **Facts only.** Every claim must be true in the feature specs and in the latest release. Only
   Windows builds are published, so the page offers only Windows. File names, sizes and the
   transcript are examples, not results or testimonials.
10. **Taken names are explained.** The app writes a converted image beside its source under the same
    name and never over a file that is already there ([image-conversion.md](image-conversion.md)), so
    `photo.jpg` saved as a smaller JPG becomes `photo-2.jpg`. The page says so among its facts. The other
    tools that name their own output do the same, but a download or a save dialog does not number, so
    the page keeps to photos.
11. **Fonts are self-hosted**, so opening the page contacts no third party.

## 3. Edge cases

- `#download` and `#top` point at scenes inside the pinned stage: a click, a first load or a
  history move with that hash scrolls to the scene's place in the story.
- Keyboard focus on a link of a scene that is not showing scrolls to that scene.
- Rotating a phone, zooming or resizing keeps the reader in the same scene, and swaps between the
  pinned and the still layout when the captions stop or start to fit.
- Coming back to the story from the section below, or from another tab, shows the scene the scroll
  position asks for at once: nothing is drawn while the stage is away, so it must not replay.
- Large browser text (200%): file names and captions keep inside the window, and when a caption
  no longer fits beside its drawing the still layout takes over, with room kept for each drawing.
- Printing gives the plain stacked text with the still knife, whatever the layout on screen. The
  shorter page moves the reader up, so their place is noted before and restored right after.
- A phone that hides its address bar shows a strip of page below the stage. It is the same white, and
  no tile ever crosses the lower edge of the stage, so nothing looks cut off.
- Names that change in the drawing ("becomes IMG_2041.jpg") say so to a screen reader too.
- Windows contrast themes: the tiles take the theme's own colours, the transcript is only painted
  during its scene, and each word covers its own tiles.
- Resizing or a late font load measures the transcript again, since its tiles lie under the real
  line breaks. A longer sentence gets fewer rows of tiles per word, never more than 1,200 tiles.

## 4. Drawing data

The pictures are drawn in code, in [`site/src/story/pictures/`](../../site/src/story/pictures/).
`pnpm draw` (in `site/`) writes `public/knife.svg` and the `public/tool-*.svg` mosaics from the
same tiles. Run it when the knife, a tile colour or a mosaic changes, and refresh
`public/og.png` (the hero at 1200x630) by hand.

`public/app-*.webp` are screenshots of the real interface (v0.1.19, and v0.1.20 for the Image tab)
with example files and the app's own labels, such as the names and sizes of the speech models.
Replace them when those screens change.

## 5. Testing checklist

- [x] `pnpm test`: captions show in full at rest and never overlap; every picture uses all the
      tiles and stays on the screen; no tile is lost between two pictures; the finished pictures
      rest; the lock comes out bit by bit; the film leaves its page in order; a phone rests on a
      whole cake; no tile crosses the lower edge of a phone's stage; the corkscrew stands clear of
      the blade; printing keeps the reader's place; the page says what happens when a name is taken
- [x] The page looks right at 1920x1080, 1440x900, 1024x768, 768x1024, 844x390, 390x844 and 360x740
- [x] Reduced motion, no JavaScript, contrast themes, 200% browser text and paper show all the text

## 6. Out of scope

- A dark theme (the product is light only).
- Other languages, analytics, a blog or a changelog.
