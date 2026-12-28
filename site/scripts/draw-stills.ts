// Draws the still pictures of the page out of the same tiles as the story: the knife for
// visitors without JavaScript, and one small mosaic per tool. Run it only when the knife, the
// tile colours or a mosaic changes: `pnpm draw`.
import { readFileSync, writeFileSync } from "node:fs";
import { KNIFE, KNIFE_CELLS, Knife } from "../src/story/pictures/knife.ts";
import { COVER, newTile } from "../src/story/tiles.ts";

const PUBLIC = new URL("../public/", import.meta.url);
const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
/** The tile colours, dark to light, in the order of the tones in tiles.ts. */
const TONES = ["ink", "deep", "blue", "sky", "haze", "paper"].map(
  (name) => styles.match(new RegExp(`--color-tile-${name}: (#\\w+)`))?.[1] ?? "#000",
);

const px = (n: number) => String(Math.round(n * 10) / 10);
const svg = (width: number, height: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${body}</svg>\n`;
/** One path per colour, so the file stays small. */
const paint = (squares: readonly { tone: number; d: string }[]) =>
  TONES.map((colour, tone) => {
    const d = squares.filter((square) => square.tone === tone).map((square) => square.d);
    return d.length > 0 ? `<path fill="${colour}" d="${d.join("")}"/>` : "";
  }).join("");

function drawKnife(): string {
  const cell = 10;
  const [w, h] = [KNIFE.cols * cell, KNIFE.rows * cell];
  const knife = new Knife({ x: 0, y: 0, w, h }, "returns");
  knife.prepare({ s: 99, time: 0, life: 0, intro: 1, pointer: { x: 0, y: 0, energy: 0 } });
  const tile = newTile();
  const square = (slot: number, grown = 1) => {
    knife.place(slot, tile);
    const { x, y, angle, tone } = tile;
    const size = tile.size * grown;
    const [a, b] = [(Math.cos(angle) * size) / 2, (Math.sin(angle) * size) / 2];
    const sides = [2 * a, 2 * b, -2 * b, 2 * a, -2 * a, -2 * b].map(px).join(" ");
    return { tone, d: `M${px(x - a + b)} ${px(y - b - a)}l${sides}z` };
  };
  /** The slots of one tool, or of the handle for -1, without the spare tiles under others. */
  const slotsOf = (tool: number) =>
    KNIFE_CELLS.flatMap((cell, slot) =>
      cell.tool === tool && KNIFE_CELLS.indexOf(cell) === slot ? [slot] : [],
    );
  const part = (tool: number) => paint(slotsOf(tool).map((slot) => square(slot)));
  // The handle's paper back hides the ends of the tools, as it does in the story.
  const back = slotsOf(-1).map((slot) => square(slot, 1.03 / COVER).d);
  const cover = `<path fill="#fff" d="${back.join("")}"/>`;
  return svg(w, h, part(0) + part(1) + part(2) + cover + part(-1));
}

const LETTERS = "IDBSHP";
/** I ink, D deep, B blue, S sky, H haze, P paper, dot for no tile. */
const MOSAICS = {
  images: `
    HHHHHHHHHH
    HHHHHHPPHH
    HHHHHHPPHH
    HHBHHHHHHH
    HBBBHHHHHH
    BBBBBHHIHH
    BBBBBBIIIH
    BBBBBIIIII
    BBBBIIIIII
    BBBIIIIIII`,
  pdfs: `
    ...HHHHHHH
    ...HIIIIHH
    PPPPPPPHHH
    PBBBPPPHHH
    PPPPPPPIHH
    PIIIIIPHHH
    PPPPPPPIHH
    PIIIIPPHHH
    PPPPPPP...
    PPPPPPP...`,
  audio: `
    ....B.....
    ....B.....
    ....B.B...
    ..B.B.B...
    B.B.B.B.B.
    B.B.B.B.B.
    ..B.B.B...
    ....B.B...
    ....B.....
    ....B.....`,
  video: `
    I.II..II.I
    IIIIIIIIII
    IBBPBBBBBI
    IBBPPBBBBI
    IBBPPPPBBI
    IBBPPPPBBI
    IBBPPBBBBI
    IBBPBBBBBI
    IIIIIIIIII
    I.II..II.I`,
  speech: `
    .BBBBBBBB.
    BBBBBBBBBB
    BPPPPPPPPB
    BBBBBBBBBB
    BPPPPPBBBB
    BBBBBBBBBB
    .BBBBBBBB.
    ..BBB.....
    ..BB......
    ..B.......`,
  downloads: `
    ....BB....
    ....BB....
    ....BB....
    ....BB....
    .BBBBBBBB.
    ..BBBBBB..
    ...BBBB...
    I...BB...I
    I........I
    IIIIIIIIII`,
};

function drawMosaic(map: string): string {
  const cell = 10;
  const side = cell * COVER;
  const rows = map.trim().split(/\s+/);
  const squares = rows.flatMap((row, r) =>
    [...row].map((letter, c) => ({
      tone: LETTERS.indexOf(letter),
      d: `M${px((c + 0.5) * cell - side / 2)} ${px((r + 0.5) * cell - side / 2)}h${px(side)}v${px(side)}h${px(-side)}z`,
    })),
  );
  return svg(rows[0].length * cell, rows.length * cell, paint(squares));
}

writeFileSync(new URL("knife.svg", PUBLIC), drawKnife());
for (const [name, map] of Object.entries(MOSAICS)) {
  writeFileSync(new URL(`tool-${name}.svg`, PUBLIC), drawMosaic(map));
}
