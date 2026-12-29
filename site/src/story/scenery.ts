// Everything about the drawing that only changes when the window does: where each picture sits
// in the room its caption leaves free, and which tile goes where.
import { type Choreography, choreograph } from "./moves.ts";
import { Bars } from "./pictures/bars.ts";
import { Computer } from "./pictures/computer.ts";
import { Knife } from "./pictures/knife.ts";
import { Pages } from "./pictures/pages.ts";
import { Photo } from "./pictures/photo.ts";
import { STRIP, Strip } from "./pictures/strip.ts";
import { type WordBox, Words } from "./pictures/words.ts";
import type { Area, Picture } from "./tiles.ts";
import type { SceneId } from "./timeline.ts";

export type Rooms = Record<Exclude<SceneId, "text">, Area>;

export interface Box {
  width: number;
  height: number;
  /** Height the fixed header covers. */
  header: number;
  /** Space kept free at the sides. */
  gutter: number;
  /** Text above or below the drawing, instead of beside it. */
  stacked: boolean;
  /** Where each caption sits. The drawing gets what is left. */
  captions: Rooms;
  /** Where the words of the transcript landed. */
  words: readonly WordBox[];
}

export interface Scenery {
  width: number;
  height: number;
  gutter: number;
  stacked: boolean;
  /** In the order of PICTURES in timeline.ts. */
  pictures: readonly Picture[];
  photo: Photo;
  pages: Pages;
  strip: Strip;
  bars: Bars;
  computer: Computer;
  /** Where the transcript starts. */
  firstWord: WordBox;
  dance: Choreography;
}

type Side = "left" | "right" | "above" | "below";
/** Where the drawing goes, seen from its caption. `story.css` puts the captions there. */
const SIDES: Record<keyof Rooms, { wide: Side; stacked: Side }> = {
  hero: { wide: "right", stacked: "above" },
  image: { wide: "left", stacked: "below" },
  pdf: { wide: "right", stacked: "below" },
  media: { wide: "above", stacked: "above" },
  private: { wide: "right", stacked: "above" },
  download: { wide: "left", stacked: "above" },
};
/** Height of a file name with the air around it, below a drawing and above it. */
const NAME_ROOM = 48;
const NAME_ABOVE = 34;
const AIR = 24;

/** The free part of the screen on one side of a caption. */
export function freeArea(box: Box, scene: keyof Rooms, below = 0): Area {
  const { width: w, height: h, header, gutter, stacked, captions } = box;
  const caption = captions[scene];
  const side = SIDES[scene][stacked ? "stacked" : "wide"];
  const gap = stacked ? AIR : Math.max(AIR, w * 0.035);
  const [top, bottom] = [header + AIR / 2, h - AIR - below];
  const area = { x: gutter, y: top, w: w - gutter * 2, h: bottom - top };
  if (side === "right") {
    area.x = caption.x + caption.w + gap;
    area.w = w - gutter * 0.6 - area.x;
  } else if (side === "left") {
    area.w = caption.x - gap - gutter;
  } else if (side === "above") {
    area.h = caption.y - AIR - below - top;
  } else {
    area.y = caption.y + caption.h + AIR;
    area.h = bottom - area.y;
  }
  area.w = Math.max(1, area.w);
  area.h = Math.max(1, area.h);
  return area;
}

export function buildScenery(box: Box): Scenery {
  const { width, height, gutter, stacked } = box;
  const photo = new Photo(freeArea(box, "image", NAME_ROOM), NAME_ABOVE);
  const { x, y, w, h } = photo.after;
  const from = { x: x + w / 2, y: y + h / 2 };
  const pages = new Pages(freeArea(box, "pdf", NAME_ROOM), NAME_ABOVE, from);
  const film = freeArea(box, "media", NAME_ROOM);
  const strip = new Strip(film, width, pages.pile.x);
  pages.leadTo({ middle: strip.middle, height: strip.cell * STRIP.rows });
  const bars = new Bars(film, width);
  const words = new Words(box.words);
  const computer = new Computer(freeArea(box, "private"));
  const first = new Knife(freeArea(box, "hero"), "opens");
  const last = new Knife(freeArea(box, "download"), "returns");
  const pictures = [first, photo, pages, strip, bars, words, computer, last];
  return {
    width,
    height,
    gutter,
    stacked,
    pictures,
    photo,
    pages,
    strip,
    bars,
    computer,
    firstWord: box.words[0],
    dance: choreograph(strip, words.keys),
  };
}
