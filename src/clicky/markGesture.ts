import type { Ink, Pt, Shape } from "./shapes";

const MIN_DRAG = 0.01;
const CLOSE_DIST = 0.06;
/** Below this many samples (or short ink), treat the drag as an oval selection. */
const SIMPLE_POINTS = 14;
const SIMPLE_LENGTH = 0.4;

function dist([ax, ay]: Pt, [bx, by]: Pt): number {
  return Math.sqrt((ax - bx) ** 2 + (ay - by) ** 2);
}

function pathLength(points: Pt[]): number {
  let n = 0;
  for (let i = 1; i < points.length; i++) n += dist(points[i - 1], points[i]);
  return n;
}

function bbox(points: Pt[]): { x: number; y: number; w: number; h: number } {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** True when the stroke is a quick selection (oval), not a free scribble. */
export function isSimpleMark(points: Pt[]): boolean {
  if (points.length < 2) return true;
  const len = pathLength(points);
  const short = points.length <= SIMPLE_POINTS && len <= SIMPLE_LENGTH;
  if (short) return true;
  // Near-closed only counts as oval when the stroke itself is still short.
  const closed = dist(points[0], points[points.length - 1]) < CLOSE_DIST;
  return closed && len <= SIMPLE_LENGTH * 1.5;
}

/**
 * One finger gesture → either a clean ellipse (short/closed drag) or the freehand path.
 * Returns null for a tap with no footprint.
 */
export function finishMarkGesture(points: Pt[], color: Ink): Shape | null {
  if (points.length < 2) return null;
  const box = bbox(points);
  if (box.w < MIN_DRAG && box.h < MIN_DRAG) return null;
  if (isSimpleMark(points)) {
    return { kind: "ellipse", color, x: box.x, y: box.y, w: Math.max(box.w, MIN_DRAG), h: Math.max(box.h, MIN_DRAG) };
  }
  return { kind: "path", color, points, width: 3 };
}
