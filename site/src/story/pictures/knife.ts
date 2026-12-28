import {
  type Area,
  BLUE,
  COVER,
  DEEP,
  INK,
  type Moment,
  type Picture,
  SKY,
  TILES,
  type Tile,
  cellFor,
  withSpares,
} from "../tiles.ts";
// The pocket knife from the logo, drawn in cells. Each tool is a rigid piece of the mosaic that
// turns on the pin at the end of the handle and folds away inside it.
import { clamp01, lerp, ramp, setAt, snap, swungAt } from "../timeline.ts";

/** Handle size, and how far the longest tool rises above it. */
const HANDLE = { cols: 48, rows: 14 };
const RISE = 34;
export const KNIFE = { cols: HANDLE.cols + 1, rows: HANDLE.rows + RISE };
const degrees = (angle: number) => (angle * Math.PI) / 180;
/** How far each tool leans back while its tiles leave or arrive. */
const LEAN = [0.3, 0.38, 0.44];

interface Tool {
  /** Pin, in cells from the handle's top left corner. */
  pin: number;
  /** Angle when open and when folded away: 90 degrees is straight up, 180 points left. */
  open: number;
  folded: number;
  /** Tone of the cell `u` along the tool and `v` across it, or -1 for none. */
  shape(u: number, v: number): number;
}

/** Straight line between points `[u, v]`, read at `u`. */
function along(points: readonly (readonly [number, number])[], u: number): number {
  for (let i = 1; i < points.length; i++) {
    const [a, from] = points[i - 1];
    const [b, to] = points[i];
    if (u <= b) return lerp(from, to, clamp01((u - a) / (b - a)));
  }
  return points[points.length - 1][1];
}

const BIG_BELLY = [
  [8, 2],
  [9.5, -4.6],
  [24, -4.6],
  [28, -3.9],
  [31, -2.8],
  [34, -1.2],
  [37, 1.2],
  [39, 3.4],
  [41, 6],
] as const;
const SMALL_BELLY = [
  [14, -2],
  [15.5, -4],
  [24, -4],
  [28, -3.3],
  [31, -2.2],
  [34, -0.4],
  [36, 1.6],
  [37, 3],
] as const;

/** The corkscrew's wire, as points `[u, v]`: a straight shank, then the turns of the screw. */
const WIRE = Array.from({ length: 600 }, (_, i): [number, number] => {
  const turned = Math.max(0, i * 0.05 - 6) * 0.86;
  return [7 + i * 0.05 - 1.4 * Math.sin(turned) * Math.cos(turned), 2.9 * Math.sin(turned)];
});
const onWire = (u: number, v: number) =>
  WIRE.some(([a, b]) => (a - u) ** 2 + (b - v) ** 2 <= 1.25 ** 2);

const TOOLS: readonly Tool[] = [
  {
    pin: 37.5,
    open: degrees(143),
    folded: degrees(181),
    shape(u, v) {
      if (u < 15) return u > 7 && Math.abs(v) < 1.2 ? DEEP : -1;
      const belly = along(SMALL_BELLY, u);
      return u <= 37 && v <= 3 && v >= belly ? (v < belly + 1.6 ? BLUE : DEEP) : -1;
    },
  },
  {
    pin: 39.5,
    open: degrees(113),
    folded: degrees(180),
    shape(u, v) {
      return onWire(u, v) ? SKY : -1;
    },
  },
  {
    pin: 41.5,
    open: degrees(90),
    folded: degrees(185),
    shape(u, v) {
      const belly = along(BIG_BELLY, u);
      return u >= 8 && u <= 41 && v <= 6 && v >= belly ? (v < belly + 1.8 ? DEEP : INK) : -1;
    },
  },
];

interface KnifeCell {
  /** Index in TOOLS, or -1 for the handle. */
  tool: number;
  u: number;
  v: number;
  tone: number;
}

function toolCells(tool: number): KnifeCell[] {
  const cells: KnifeCell[] = [];
  for (let u = 6.5; u < 42; u++) {
    for (let v = -8; v <= 8; v++) {
      const tone = TOOLS[tool].shape(u, v);
      if (tone >= 0) cells.push({ tool, u, v, tone });
    }
  }
  return cells;
}

/** The handle: a rounded bar with the slot and the pin of the logo left open. */
function handleCells(): KnifeCell[] {
  const cells: KnifeCell[] = [];
  const radius = HANDLE.rows / 2;
  for (let r = 0; r < HANDLE.rows; r++) {
    for (let c = 0; c < HANDLE.cols; c++) {
      const [x, y] = [c + 0.5, r + 0.5];
      const inside = Math.min(x, HANDLE.cols - x);
      if (inside < radius && Math.hypot(radius - inside, y - radius) > radius + 0.1) continue;
      if (r >= 6 && r <= 7 && (c < 30 || c === 41 || c === 42)) continue;
      cells.push({ tool: -1, u: x, v: y, tone: BLUE });
    }
  }
  return cells;
}

const TOOL_CELLS = TOOLS.flatMap((_, tool) => toolCells(tool));
/** Tools first: the handle lies on top of them. */
export const KNIFE_CELLS = withSpares([...TOOL_CELLS, ...handleCells()]);

/** Which slots leave first: each tool from its tip, then the handle from left to right. */
export const knifeKeys = Float32Array.from(KNIFE_CELLS, ({ tool, u, v }) =>
  tool < 0 ? 10 + u / 60 + v / 600 : tool + 1 - u / 42 + v / 600,
);

export class Knife implements Picture {
  readonly order: Int16Array;
  readonly covers: Picture["covers"];
  private readonly cell: number;
  private readonly left: number;
  private readonly top: number;
  private readonly cos = new Float32Array(TOOLS.length);
  private readonly sin = new Float32Array(TOOLS.length);
  private readonly angles = new Float32Array(TOOLS.length);

  private readonly role: "opens" | "returns";

  constructor(area: Area, role: "opens" | "returns") {
    this.role = role;
    this.cell = cellFor(area, KNIFE.cols, KNIFE.rows);
    this.left = area.x + (area.w - KNIFE.cols * this.cell) / 2;
    this.top = area.y + (area.h - KNIFE.rows * this.cell) / 2 + RISE * this.cell;
    const slots = Int16Array.from({ length: TILES }, (_, i) => i);
    this.order = slots.sort(
      (a, b) => Number(KNIFE_CELLS[a].tool < 0) - Number(KNIFE_CELLS[b].tool < 0),
    );
    const behind = KNIFE_CELLS.filter(({ tool }) => tool >= 0).length;
    const { x, y, w, h, r } = this.handle;
    const trace = (ctx: CanvasRenderingContext2D) => ctx.roundRect(x, y, w, h, r);
    this.covers = [{ at: behind, until: 0.45, trace }];
  }

  prepare(m: Moment): void {
    for (let i = 0; i < TOOLS.length; i++) {
      const angle = this.role === "opens" ? this.opening(i, m) : this.returning(i, m.s);
      this.angles[i] = angle;
      this.cos[i] = Math.cos(angle);
      this.sin[i] = Math.sin(angle);
    }
  }

  private opening(tool: number, m: Moment): number {
    const open = snap(m.intro, 0.1 + tool * 0.2, 0.5 + tool * 0.2);
    const sway = Math.sin(m.time * 1.3 + tool * 1.7) * 0.012 * m.life;
    const swing = ramp(swungAt(m.s), tool * 0.1, 0.7 + tool * 0.1) * LEAN[tool];
    return lerp(TOOLS[tool].folded, TOOLS[tool].open, open) + sway + swing;
  }

  private returning(tool: number, s: number): number {
    return TOOLS[tool].open + (1 - snap(setAt(s), tool * 0.2, 0.6 + tool * 0.2)) * LEAN[tool];
  }

  place(slot: number, out: Tile): void {
    const { tool, u, v, tone } = KNIFE_CELLS[slot];
    let [x, y] = [u, v];
    out.angle = 0;
    if (tool >= 0) {
      const [cos, sin] = [this.cos[tool], this.sin[tool]];
      x = TOOLS[tool].pin + u * cos + v * sin;
      y = HANDLE.rows / 2 - u * sin + v * cos;
      out.angle = Math.PI / 2 - this.angles[tool];
    }
    out.x = this.left + x * this.cell;
    out.y = this.top + y * this.cell;
    out.size = this.cell * COVER;
    out.tone = tone;
    out.flip = 1;
  }

  /** The solid handle the tools fold into, with the radius of its ends. */
  get handle(): Area & { r: number } {
    const { cell, left, top } = this;
    const h = HANDLE.rows * cell;
    return { x: left, y: top, w: HANDLE.cols * cell, h, r: h / 2 };
  }
}
