// clicky shapes: the model emits a small JSON shape list (coords in 0..1) and we turn it into SVG.
// The two halves are deliberately separate:
//   parseShapes(raw)  — trust nothing. `unknown` in, sanitised Shape[] out, capped, never throws.
//   toSvg(shapes,w,h)  — one DIRECT svg child per shape, so collectSteps (drawEngine) steps the
//                        pencil shape-by-shape instead of washing the whole drawing in at once.
// A <g> per shape would work too, but a group holding one drawable stays atomic in collectSteps;
// going flat keeps the "one shape = one step" contract obvious from the markup.

/**
 * The only inks the board draws with. `ink` is the model's word for the board's own ink — a
 * payload saying `color:"ink"` means "the default pen", not "unknown, go red".
 */
export type Ink = "red" | "blue" | "green" | "yellow" | "ink";

/**
 * Ink → the paint actually written into the markup. Warm-paper hexes so the shape survives
 * `themeWarm`'s recolour and the board's hand-drawn look; ink and green are the board's own tokens
 * (`app/learn/sketch.module.css` `.board`), yellow and blue the board's recoloured amber and blue
 * (`app/learn/scenes/index.ts` WARM_HEX). Hex rather than `var(--...)` because the board scopes its
 * tokens on `.board` and a clicky overlay must not depend on landing inside it.
 *
 * One source of truth for what each ink looks like: the overlay's colour swatches read this map
 * too, so the dot under a button is the exact paint the pen will lay down.
 */
export const PAINT: Record<Ink, string> = {
  ink: "#2B2620",    // --ink
  red: "#E53935",    // a true red, not the --accent terracotta: the clicky overlay draws on cream
                     // and #C15A2B read as brown ink rather than as red
  green: "#5C7A63",  // --sage
  blue: "#3E6E8E",   // WARM_HEX #79c0ff
  yellow: "#B4622B", // WARM_HEX #ffa657 — reads as a highlighter at the 0.35 the highlight uses
};

/** A point in normalised 0..1 space, scaled to pixels at render time. */
export type Pt = [number, number];

type Common = { color: Ink };

/**
 * A sanitised shape, as a union discriminated on `kind`: each kind carries exactly the fields its
 * renderer reads, so a new kind added here breaks every renderer that forgets it instead of
 * quietly drawing with undefined. Parsing defaults the fields a payload may legitimately omit
 * (`size`, a label's position) and drops the ones it may not (a line with no endpoints).
 */
export type PathShape = Common & { kind: "path"; points: Pt[]; width?: number; filled?: boolean };
export type HighlightShape = Common & { kind: "highlight"; points: Pt[] };
export type EllipseShape = Common & { kind: "ellipse"; x: number; y: number; w: number; h: number; width?: number; filled?: boolean };
export type RectShape = Common & { kind: "rect"; x: number; y: number; w: number; h: number };
export type LineShape = Common & { kind: "line"; from: Pt; to: Pt; width?: number; dashed?: boolean };
export type ArrowShape = Common & { kind: "arrow"; from: Pt; to: Pt; width?: number };
export type UnderlineShape = Common & { kind: "underline"; from: Pt; to: Pt; width?: number };
export type BracketShape = Common & { kind: "bracket"; from: Pt; to: Pt };
export type CrossShape = Common & { kind: "cross"; x: number; y: number; size: number };
export type TickShape = Common & { kind: "tick"; x: number; y: number; size: number; points?: Pt[] };
export type LabelShape = Common & { kind: "label"; x: number; y: number; text: string; size?: number };

export type Shape =
  | PathShape | HighlightShape | EllipseShape | RectShape | LineShape | ArrowShape
  | UnderlineShape | BracketShape | CrossShape | TickShape | LabelShape;

/** Every kind the parser will accept. A payload naming anything else is dropped, not guessed at. */
export const KINDS = [
  "path", "highlight", "ellipse", "rect", "line", "arrow",
  "underline", "bracket", "cross", "tick", "label",
] as const;
const KNOWN_KINDS: ReadonlySet<string> = new Set<string>(KINDS);
const INKS: ReadonlySet<string> = new Set<string>(Object.keys(PAINT));

/** A lesson may draw one slice per stroke. Past this, extra strokes are dropped. */
const MAX_SHAPES = 48;
/** A caption is a caption; a paragraph inside an svg is a leak. */
const MAX_LABEL = 40;
/** Full extent of a cross/tick when the model doesn't say, and the width of a box it didn't size. */
const DEFAULT_SIZE = 0.2;
/**
 * Pen weights, in pixels. A model asking for a `width` means "thicker"/"thinner", so the number is
 * bounded rather than free — without the bounds one `width: 5000` paints a black slab over the
 * board, which is a worse outcome than ignoring the field.
 */
const DEFAULT_STROKE = 3;
const MIN_STROKE = 1;
const MAX_STROKE = 12;

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** Coerce to a finite number; anything else (null, "3", NaN, objects) is `fallback`. */
function num(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function isPt(v: unknown): v is unknown[] {
  return Array.isArray(v) && v.length >= 2;
}

/** A model-sent point that is really a 2-array of numbers, clamped into the unit square. */
function safePt(v: unknown): Pt | null {
  if (!isPt(v)) return null;
  return [clamp01(num(v[0], 0)), clamp01(num(v[1], 0))];
}

/** Points with the malformed entries dropped; undefined when nothing usable is left. */
function safePts(v: unknown): Pt[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: Pt[] = [];
  for (const p of v) {
    const pt = safePt(p);
    if (pt) out.push(pt);
  }
  return out.length ? out : undefined;
}

function safeColor(v: unknown): Ink {
  return typeof v === "string" && INKS.has(v) ? (v as Ink) : "red";
}

/** A pen weight in pixels, defaulted and bounded; the one knob a model may turn on a free stroke. */
function safeWidth(v: unknown): number {
  return Math.max(MIN_STROKE, Math.min(MAX_STROKE, num(v, DEFAULT_STROKE)));
}

/** A box kind's anchor: `at` if sent, else `x`/`y`, else the middle of the canvas. */
function safeAt(r: Record<string, unknown>): Pt {
  const at = safePt(r.at);
  if (at) return at;
  return [clamp01(num(r.x, 0.5)), clamp01(num(r.y, 0.5))];
}

/**
 * A single-point kind's position as the scalars the renderers read: `x`/`y` if sent, else an
 * explicit `at`, else the middle of the canvas. Scalars, not a `Pt`, so a cross/tick/label is
 * positioned the same way a `rect` is — `shape.x`/`shape.y` and nothing else to remember.
 */
function safeXY(r: Record<string, unknown>): { x: number; y: number } {
  const at = safePt(r.at);
  return {
    x: clamp01(num(r.x, at ? at[0] : 0.5)),
    y: clamp01(num(r.y, at ? at[1] : 0.5)),
  };
}

/** A shape's box: `x`/`y` if sent, else its anchor; `w`/`h` default to a fifth of the canvas. */
function safeBox(r: Record<string, unknown>): { x: number; y: number; w: number; h: number } {
  const at = safeAt(r);
  return {
    x: clamp01(num(r.x, at[0])),
    y: clamp01(num(r.y, at[1])),
    w: clamp01(num(r.w, DEFAULT_SIZE)),
    h: clamp01(num(r.h, DEFAULT_SIZE)),
  };
}

/** The cross/tick extent. `size` is the spec field; `w` is the same number under a box's name. */
function safeSize(r: Record<string, unknown>): number {
  return clamp01(num(r.size, num(r.w, DEFAULT_SIZE)));
}

/**
 * Sanitise an untrusted payload into shapes. Bad items are dropped, never repaired into
 * something the model didn't ask for, and no single bad item fails the batch.
 */
export function parseShapes(raw: unknown): Shape[] {
  if (!Array.isArray(raw)) return [];
  const result: Shape[] = [];
  for (const item of raw) {
    if (result.length >= MAX_SHAPES) break;
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const r = item as Record<string, unknown>;
    const kind = r.kind;
    if (typeof kind !== "string" || !KNOWN_KINDS.has(kind)) continue;
    try {
      const shape = buildShape(kind as Shape["kind"], r, safeColor(r.color));
      if (shape) result.push(shape);
    } catch {
      continue; // one bad shape never costs us the rest of the drawing
    }
  }
  return result;
}

/**
 * Build one shape, or null when the payload named a kind but left out the one thing it cannot be
 * drawn without (a path with no points, a line with no endpoints). Defaults elsewhere: a size, a
 * position and a colour are things a model reasonably forgets to spell out.
 */
function buildShape(kind: Shape["kind"], r: Record<string, unknown>, color: Ink): Shape | null {
  switch (kind) {
    case "path": {
      const points = safePts(r.points);
      return points ? { kind, color, points, width: safeWidth(r.width), filled: r.filled === true } : null;
    }
    case "highlight": {
      const points = safePts(r.points);
      return points ? { kind, color, points } : null;
    }
    case "ellipse": {
      const b = safeBox(r);
      const width = r.width === undefined ? undefined : safeWidth(r.width);
      return { kind, color, x: b.x, y: b.y, w: b.w, h: b.h, width, filled: r.filled === true };
    }
    case "rect": {
      const b = safeBox(r);
      return { kind, color, x: b.x, y: b.y, w: b.w, h: b.h };
    }
    case "line":
    case "arrow":
    case "underline": {
      const from = safePt(r.from);
      const to = safePt(r.to);
      if (!from || !to) return null;
      const width = r.width === undefined ? undefined : safeWidth(r.width);
      if (kind === "line") return { kind, color, from, to, width, dashed: r.dashed === true };
      if (kind === "arrow") return { kind, color, from, to, width };
      return { kind, color, from, to, width };
    }
    case "bracket": {
      const from = safePt(r.from);
      const to = safePt(r.to);
      return from && to ? { kind, color, from, to } : null;
    }
    case "cross": {
      const { x, y } = safeXY(r);
      return { kind, color, x, y, size: safeSize(r) };
    }
    case "tick": {
      const { x, y } = safeXY(r);
      const points = safePts(r.points);
      return points
        ? { kind, color, x, y, size: safeSize(r), points }
        : { kind, color, x, y, size: safeSize(r) };
    }
    case "label": {
      const { x, y } = safeXY(r);
      const text = String(r.text ?? "").slice(0, MAX_LABEL);
      const size = num(r.size, 0);
      return size ? { kind, color, x, y, text, size: Math.max(12, Math.min(60, size)) } : { kind, color, x, y, text };
    }
  }
}

// ---- render ----

const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Two decimals is plenty for a normalised coordinate and keeps the markup readable. */
const px = (v: number): number => Math.round(v * 100) / 100;

const poly = (pts: Pt[], w: number, h: number): string =>
  pts.map(([x, y], i) => `${i ? "L" : "M"}${px(x * w)} ${px(y * h)}`).join(" ");

const ptsAttr = (pts: Pt[], w: number, h: number): string =>
  pts.map(([x, y]) => `${px(x * w)},${px(y * h)}`).join(" ");

const strokeAttrs = (color: Ink, width = DEFAULT_STROKE, dashed = false): string =>
  `fill="none" stroke="${PAINT[color]}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"` +
  (dashed ? ` stroke-dasharray="6 5"` : "");

/** The shape kinds the renderer's switch does not cover — a compile error if the union grows. */
function unrenderable(s: never): string {
  void s;
  return "";
}

function shapeToSvg(s: Shape, w: number, h: number): string {
  switch (s.kind) {
    case "path":
      return s.filled
        ? `<path d="${poly(s.points, w, h)}" fill="${PAINT[s.color]}" stroke="${PAINT[s.color]}" stroke-width="${s.width ?? 2}" stroke-linejoin="round" />`
        : `<path d="${poly(s.points, w, h)}" ${strokeAttrs(s.color, s.width ?? DEFAULT_STROKE)} />`;
    case "highlight":
      return `<polyline points="${ptsAttr(s.points, w, h)}" ${strokeAttrs(s.color, 24)} stroke-opacity="0.35" />`;
    case "ellipse": {
      const cx = px((s.x + s.w / 2) * w);
      const cy = px((s.y + s.h / 2) * h);
      const rx = px((s.w / 2) * w);
      const ry = px((s.h / 2) * h);
      if (s.filled) {
        return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${PAINT[s.color]}" stroke="${PAINT[s.color]}" stroke-width="${s.width ?? 1}" />`;
      }
      return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" ${strokeAttrs(s.color, s.width ?? DEFAULT_STROKE)} />`;
    }
    case "rect":
      return `<rect x="${px(s.x * w)}" y="${px(s.y * h)}" width="${px(s.w * w)}" height="${px(s.h * h)}" ${strokeAttrs(s.color)} />`;
    case "line":
      return `<line x1="${px(s.from[0] * w)}" y1="${px(s.from[1] * h)}" x2="${px(s.to[0] * w)}" y2="${px(s.to[1] * h)}" ${strokeAttrs(s.color, s.width ?? DEFAULT_STROKE, !!s.dashed)} />`;
    case "underline":
      return `<line x1="${px(s.from[0] * w)}" y1="${px(s.from[1] * h)}" x2="${px(s.to[0] * w)}" y2="${px(s.to[1] * h)}" ${strokeAttrs(s.color, s.width ?? DEFAULT_STROKE)} />`;
    case "arrow":
      return `<line x1="${px(s.from[0] * w)}" y1="${px(s.from[1] * h)}" x2="${px(s.to[0] * w)}" y2="${px(s.to[1] * h)}" ${strokeAttrs(s.color, s.width ?? DEFAULT_STROKE)} marker-end="url(#ah)" />`;
    case "bracket": {
      // A bracket is a spine between the two points with a short arm turning in at each end.
      const arm = 0.04;
      const vertical = Math.abs(s.to[0] - s.from[0]) < 1e-6;
      const start: Pt = vertical ? [s.from[0] + arm, s.from[1]] : [s.from[0], s.from[1] + arm];
      const end: Pt = vertical ? [s.to[0] + arm, s.to[1]] : [s.to[0], s.to[1] + arm];
      return `<polyline points="${ptsAttr([start, s.from, s.to, end], w, h)}" ${strokeAttrs(s.color)} />`;
    }
    case "cross": {
      const a = s.size / 2;
      const d =
        `M${px((s.x - a) * w)} ${px((s.y - a) * h)} L${px((s.x + a) * w)} ${px((s.y + a) * h)} ` +
        `M${px((s.x - a) * w)} ${px((s.y + a) * h)} L${px((s.x + a) * w)} ${px((s.y - a) * h)}`;
      return `<path d="${d}" ${strokeAttrs(s.color)} />`;
    }
    case "tick": {
      // No points sent means the model only said "somewhere here" — draw the tick around the
      // anchor, at the size it asked for (the offsets are the DEFAULT_SIZE tick, scaled).
      const k = s.size / DEFAULT_SIZE;
      const pts: Pt[] = s.points ?? [
        [s.x - 0.05 * k, s.y],
        [s.x - 0.01 * k, s.y + 0.04 * k],
        [s.x + 0.06 * k, s.y - 0.05 * k],
      ];
      return `<path d="${poly(pts, w, h)}" ${strokeAttrs(s.color)} />`;
    }
    case "label": {
      // Yellow highlight stroke behind the ink so textbook print doesn't eat the words.
      const size = s.size ?? 20;
      const halo = Math.max(5, Math.round(size * 0.5));
      return `<text x="${px(s.x * w)}" y="${px(s.y * h)}" fill="${PAINT[s.color]}" font-size="${size}" font-family="var(--hand, cursive)" paint-order="stroke fill" stroke="#FFE566" stroke-width="${halo}" stroke-linejoin="round" stroke-opacity="0.9">${esc(s.text)}</text>`;
    }
    default:
      return unrenderable(s);
  }
}

/** One marker for the whole drawing, emitted only when something actually needs an arrowhead. */
const MARKER_DEFS =
  `<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="context-stroke" /></marker></defs>`;

/**
 * Render shapes to an SVG string: one direct child per shape, so the board's reveal engine
 * (collectSteps) walks it one stroke at a time.
 */
export function toSvg(shapes: Shape[], w: number, h: number): string {
  const body = shapes.map((s) => shapeToSvg(s, w, h)).filter(Boolean);
  const defs = shapes.some((s) => s.kind === "arrow") ? MARKER_DEFS : "";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">` +
    defs + body.join("") +
    `</svg>`
  );
}
