# Toolzy — landing site

A static page presenting the app and linking to downloads (GitHub Releases). The same 1,200
tiles, drawn on a canvas, tell what Toolzy does as you scroll. The rules it follows are in
[docs/specs/landing-page.md](../docs/specs/landing-page.md).

Stack: **Vite + Tailwind v4 + TypeScript**, no framework, no animation library, no backend.

Standalone (not in the repo's pnpm workspace):

```bash
pnpm install   # run inside site/
pnpm dev       # local preview
pnpm check     # types
pnpm test      # unit tests (Node's own runner, needs Node 22.18 or later)
pnpm build     # types + static output in dist/
pnpm draw      # only when a drawing changes: rewrites the still SVGs in public/
```

| Where | What |
|---|---|
| [`index.html`](index.html) | All the words, and the script that picks the layout before the first paint |
| [`src/story/timeline.ts`](src/story/timeline.ts) | When each scene happens, as pure functions of the scroll position |
| [`src/story/pictures/`](src/story/pictures/) | One file per picture the tiles make: knife, photo, pages, film strip, sound bars, words, computer |
| [`src/story/moves.ts`](src/story/moves.ts) | How the tiles get from one picture to the next |
| [`src/story/scenery.ts`](src/story/scenery.ts) | Where each picture sits for a given window |
| [`src/story/draw.ts`](src/story/draw.ts) | Draws all the tiles for one moment |
| [`src/story/names.ts`](src/story/names.ts), [`transcript.ts`](src/story/transcript.ts) | The file names and the sentence, which are real text |
| [`src/story/film.ts`](src/story/film.ts) | The pinned, moving version: scroll, captions, links |
| [`src/story/stills.ts`](src/story/stills.ts) | The still version, one screen per scene |
| [`src/story/story.ts`](src/story/story.ts) | Picks between the two |
| [`tests/`](tests/) | The clock, the pictures, the passages between them that must stay in order, and printing |

`public/app-*.webp` are screenshots of the app's real interface with example files.

[`public/old/`](public/old/) is the page as it was before the story (built from `099da9b`), kept to look
back at: <https://guilhermeeng99.github.io/Toolzy/old/>. It is finished output with its own CSS and pictures,
so nothing here changes it. No link leads to it and search engines are asked to leave it out.

Deploys to **GitHub Pages** automatically via
[`.github/workflows/deploy-site.yml`](../.github/workflows/deploy-site.yml) (or push `dist/` to any
static host). The download link in `index.html` points at GitHub Releases.
