// Draws every tile for one moment of the story. Flat squares only: no glow, no blur, no shadow.
import type { Scenery } from "./scenery.ts";
import {
  COVER,
  HAZE,
  type Layer,
  type Moment,
  type Picture,
  TILES,
  type Tile,
  blend,
  newTile,
  range,
  smooth,
  turn,
} from "./tiles.ts";
import { poseAt } from "./timeline.ts";

const NUDGE_RADIUS = 130;
/** Tiles thinner than this, seen edge-on, would only leave a smudge. */
const THINNEST = 0.04;
/** A hair more than its cell, so two paper backs never leave a seam. */
const BACK = 1.03 / COVER;

/** A tile somewhere between two pictures. */
interface Traveller extends Tile {
  /** 0 in place in the picture it leaves, 1 in place in the next one. */
  gone: number;
}

// Reused for every frame, so drawing never allocates.
const tiles: readonly Traveller[] = range(TILES).map(() => ({ ...newTile(), gone: 0 }));
const there = newTile();

/** Tiles lean away from the pointer and come back. */
function nudge(tile: Tile, { x, y, energy }: Moment["pointer"]): void {
  const [dx, dy] = [tile.x - x, tile.y - y];
  const d = Math.hypot(dx, dy);
  if (d > NUDGE_RADIUS || d < 0.01) return;
  const push = energy * (1 - d / NUDGE_RADIUS) ** 2;
  tile.x += (dx / d) * push * 34;
  tile.y += (dy / d) * push * 34;
  tile.angle += push * 0.9;
}

function addSquare(ctx: CanvasRenderingContext2D, tile: Tile, size: number, flip: number): void {
  const { x, y, angle } = tile;
  const [w, h] = [(size / 2) * flip, size / 2];
  if (angle === 0) {
    ctx.rect(x - w, y - h, w * 2, h * 2);
    return;
  }
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  ctx.moveTo(x - w * cos + h * sin, y - w * sin - h * cos);
  ctx.lineTo(x + w * cos + h * sin, y + w * sin - h * cos);
  ctx.lineTo(x + w * cos - h * sin, y + w * sin + h * cos);
  ctx.lineTo(x - w * cos - h * sin, y - w * sin + h * cos);
  ctx.closePath();
}

/** Puts tile number `n` where it is on its way from picture `p` to the next one. */
function travel(scenery: Scenery, p: number, k: number, n: number): void {
  const { slotOf, moves } = scenery.dance;
  const tile = tiles[n];
  scenery.pictures[p].place(slotOf[p][n], tile);
  tile.gone = 0;
  if (k === 0) return;
  const { order, span, bend, arch } = moves[p];
  tile.gone = smooth(turn(k, order[n], span));
  if (tile.gone === 0) return;
  scenery.pictures[p + 1].place(slotOf[p + 1][n], there);
  const [dx, dy] = [there.x - tile.x, there.y - tile.y];
  const high = 4 * tile.gone * (1 - tile.gone);
  blend(tile, there, tile.gone);
  tile.x += (dy * bend + dx * arch) * high;
  tile.y -= (dx * bend + Math.abs(dx) * arch) * high;
}

export interface Pen {
  ctx: CanvasRenderingContext2D;
  paper: string;
  tones: readonly string[];
}

function drawMark({ ctx, tones }: Pen, picture: Picture, shown: number): void {
  if (!picture.mark) return;
  ctx.strokeStyle = tones[HAZE];
  ctx.lineWidth = 2;
  ctx.beginPath();
  picture.mark(ctx, shown);
  ctx.stroke();
}

/** The paper behind the tiles of a solid layer that are in place. */
function drawBacks({ ctx, paper }: Pen, { slots }: Layer, tileIn: Int16Array, inPlace: 0 | 1) {
  ctx.fillStyle = paper;
  ctx.beginPath();
  for (const slot of slots) {
    const tile = tiles[tileIn[slot]];
    if (tile.gone === inPlace) addSquare(ctx, tile, tile.size * BACK, 1);
  }
  ctx.fill();
}

/** Draws the tiles that belong to a picture right now: a tile changes sides halfway. */
function drawPicture(pen: Pen, picture: Picture, tileIn: Int16Array, inPlace: 0 | 1): void {
  const { ctx, tones } = pen;
  for (const layer of picture.layers) {
    if (layer.solid) drawBacks(pen, layer, tileIn, inPlace);
    let tone = -1;
    for (const slot of layer.slots) {
      const tile = tiles[tileIn[slot]];
      if (tile.gone < 0.5 !== (inPlace === 0) || tile.flip < THINNEST) continue;
      // Neighbours in a run of one colour share a single fill.
      if (tile.tone !== tone) {
        if (tone >= 0) ctx.fill();
        tone = tile.tone;
        ctx.fillStyle = tones[tone];
        ctx.beginPath();
      }
      addSquare(ctx, tile, tile.size, tile.flip);
    }
    if (tone >= 0) ctx.fill();
  }
}

export function drawTiles(pen: Pen, scenery: Scenery, m: Moment): void {
  const { pictures, dance } = scenery;
  const pose = poseAt(m.s);
  const p = Math.min(Math.floor(pose), pictures.length - 1);
  const k = pose - p;
  pictures[p].prepare(m);
  if (k > 0) pictures[p + 1].prepare(m);
  for (let n = 0; n < TILES; n++) {
    travel(scenery, p, k, n);
    if (m.pointer.energy > 0.01) nudge(tiles[n], m.pointer);
  }
  pen.ctx.clearRect(0, 0, scenery.width, scenery.height);
  if (k < 0.2) drawMark(pen, pictures[p], 1 - k * 5);
  const under = k > 0 && dance.moves[p].under;
  if (under) drawPicture(pen, pictures[p + 1], dance.tileIn[p + 1], 1);
  drawPicture(pen, pictures[p], dance.tileIn[p], 0);
  if (k > 0 && !under) drawPicture(pen, pictures[p + 1], dance.tileIn[p + 1], 1);
}
