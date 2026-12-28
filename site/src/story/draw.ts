// Draws every tile for one moment of the story. Flat squares only: no glow, no blur, no shadow.
import type { Scenery } from "./scenery.ts";
import {
  type Cover,
  HAZE,
  type Moment,
  type Picture,
  TILES,
  type Tile,
  blend,
  newTile,
  smooth,
  turn,
} from "./tiles.ts";
import { poseAt } from "./timeline.ts";

const NUDGE_RADIUS = 130;
/** Tiles thinner than this, seen edge-on, would only leave a smudge. */
const THINNEST = 0.04;

// Reused for every tile of every frame, so drawing never allocates.
const here = newTile();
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

function addSquare(ctx: CanvasRenderingContext2D, { x, y, size, angle, flip }: Tile): void {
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

/** Where `tile` is on its way from picture `p` to the next one. */
function travel(scenery: Scenery, p: number, k: number, tile: number): void {
  const { slotOf, moves } = scenery.dance;
  scenery.pictures[p].place(slotOf[p][tile], here);
  if (k === 0) return;
  const { order, span, bend, arch } = moves[p];
  const t = smooth(turn(k, order[tile], span));
  if (t === 0) return;
  scenery.pictures[p + 1].place(slotOf[p + 1][tile], there);
  const [dx, dy] = [there.x - here.x, there.y - here.y];
  const high = 4 * t * (1 - t);
  blend(here, there, t);
  here.x += (dy * bend + dx * arch) * high;
  here.y -= (dx * bend + Math.abs(dx) * arch) * high;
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

function drawCover({ ctx, paper }: Pen, cover: Cover): void {
  ctx.fillStyle = paper;
  ctx.beginPath();
  cover.trace(ctx);
  ctx.fill();
}

export function drawTiles(pen: Pen, scenery: Scenery, m: Moment): void {
  const { ctx, tones } = pen;
  const pose = poseAt(m.s);
  const p = Math.min(Math.floor(pose), scenery.pictures.length - 1);
  const k = pose - p;
  const above = k === 0 || k < scenery.dance.moves[p].over ? p : p + 1;
  scenery.pictures[p].prepare(m);
  if (k > 0) scenery.pictures[p + 1].prepare(m);
  const { order } = scenery.pictures[above];
  const covers = above === p ? scenery.pictures[p].covers : undefined;
  ctx.clearRect(0, 0, scenery.width, scenery.height);
  if (k < 0.2) drawMark(pen, scenery.pictures[p], 1 - k * 5);
  let tone = -1;
  let covered = 0;
  for (let n = 0; n < TILES; n++) {
    if (covers && covered < covers.length && covers[covered].at === n) {
      if (tone >= 0) ctx.fill();
      if (k < covers[covered].until) drawCover(pen, covers[covered]);
      covered++;
      tone = -1;
    }
    travel(scenery, p, k, scenery.dance.tileIn[above][order ? order[n] : n]);
    if (here.flip < THINNEST) continue;
    if (m.pointer.energy > 0.01) nudge(here, m.pointer);
    // Neighbours in a run of one colour share a single fill.
    if (here.tone !== tone) {
      if (tone >= 0) ctx.fill();
      tone = here.tone;
      ctx.fillStyle = tones[tone];
      ctx.beginPath();
    }
    addSquare(ctx, here);
  }
  if (tone >= 0) ctx.fill();
}
