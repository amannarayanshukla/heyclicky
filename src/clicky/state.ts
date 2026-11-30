// State and pure reducer for the clicky mark-and-ask overlay (slice c of #120).
// No React, no DOM — the component owns the pointer plumbing, this owns the rules.

import { finishMarkGesture } from "./markGesture";
import { Ink, Pt, Shape, parseShapes } from "./shapes";

export type Tool = "mark" | "path" | "highlight" | "ellipse" | "rect" | "arrow" | "underline" | "eraser";
export type Status = "idle" | "asking" | "answered" | "error";

export interface ClickyState {
  open: boolean;
  tool: Tool;
  color: Ink;
  marks: Shape[];
  /** The shape under the learner's finger while the pointer is down. Only drawing tools make one. */
  draft: Shape | null;
  /**
   * The pointerDown point, kept until pointerUp. A box is anchored at its ORIGINAL corner: each
   * pointerMove recomputes `x/y` as the min of anchor and current, so without the anchor a drag
   * that heads up-left would re-anchor every frame and the box would collapse instead of growing.
   */
  dragAnchor: Pt | null;
  question: string;
  status: Status;
  answer: { say: string; draw: Shape[] } | null;
  error: string | null;
}

export type ClickyAction =
  | { type: "open" }
  | { type: "close" }
  | { type: "setTool"; tool: Tool }
  | { type: "setColor"; color: Ink }
  | { type: "setQuestion"; question: string }
  | { type: "pointerDown"; pt: Pt }
  | { type: "pointerMove"; pt: Pt }
  | { type: "pointerUp"; pt: Pt }
  | { type: "undo" }
  | { type: "clear" }
  | { type: "ask" }
  | { type: "answered"; payload: { say: string; draw: unknown } }
  | { type: "failed"; message: string };

/**
 * The user's own marks are capped well above shapes.ts's MAX_SHAPES (12). That cap is about a
 * *model* handing back a hallucinated drawing in one answer; thirty is a learner annotating a
 * diagram over several questions, and a full board is a better outcome than silently losing marks.
 * Oldest go first — the newest is the one being drawn right now.
 */
const MAX_MARKS = 30;
/** Freehand points closer than this to the last one are jitter, not a stroke — dropped so the
 *  path doesn't collect thousands of identical points per gesture. */
const MIN_DIST = 0.004;
/** A mark that left no footprint — under this on BOTH axes — is a tap, not a stroke. */
const MIN_DRAG = 0.01;
/** How far outside a mark still counts as touching it, so the eraser is forgiving of a fat finger. */
const ERASE_PAD = 0.02;

export const initialClicky: ClickyState = {
  open: true,
  tool: "mark",
  color: "red",
  marks: [],
  draft: null,
  dragAnchor: null,
  question: "",
  status: "idle",
  answer: null,
  error: null,
};

function dist([ax, ay]: Pt, [bx, by]: Pt): number {
  return Math.sqrt((ax - bx) ** 2 + (ay - by) ** 2);
}

/** Is the point inside this mark's footprint? A box test throughout — generous, never pixel-exact,
 *  because the eraser needs to be usable on a phone, not precise. */
function boundsContain(s: Shape, [px, py]: Pt): boolean {
  const pad = ERASE_PAD;
  switch (s.kind) {
    case "path":
    case "highlight": {
      const xs = s.points.map((p) => p[0]);
      const ys = s.points.map((p) => p[1]);
      return px >= Math.min(...xs) - pad && px <= Math.max(...xs) + pad
        && py >= Math.min(...ys) - pad && py <= Math.max(...ys) + pad;
    }
    case "ellipse":
    case "rect":
      return px >= s.x - pad && px <= s.x + s.w + pad
        && py >= s.y - pad && py <= s.y + s.h + pad;
    case "line":
    case "arrow":
    case "underline":
    case "bracket":
      return px >= Math.min(s.from[0], s.to[0]) - pad && px <= Math.max(s.from[0], s.to[0]) + pad
        && py >= Math.min(s.from[1], s.to[1]) - pad && py <= Math.max(s.from[1], s.to[1]) + pad;
    case "cross":
    case "tick": {
      const half = s.size / 2;
      return px >= s.x - half - pad && px <= s.x + half + pad
        && py >= s.y - half - pad && py <= s.y + half + pad;
    }
    case "label":
      return px >= s.x - pad && px <= s.x + 0.2 + pad
        && py >= s.y - 0.05 - pad && py <= s.y + pad;
  }
}

function addMark(marks: Shape[], mark: Shape): Shape[] {
  const next = [...marks, mark];
  return next.length > MAX_MARKS ? next.slice(next.length - MAX_MARKS) : next;
}

function startDraft(tool: Exclude<Tool, "eraser">, color: Ink, pt: Pt): Shape {
  switch (tool) {
    case "mark":
    case "path": return { kind: "path", color, points: [pt], width: 3 };
    case "highlight": return { kind: "highlight", color, points: [pt] };
    case "ellipse": return { kind: "ellipse", color, x: pt[0], y: pt[1], w: 0, h: 0 };
    case "rect": return { kind: "rect", color, x: pt[0], y: pt[1], w: 0, h: 0 };
    case "arrow": return { kind: "arrow", color, from: pt, to: pt };
    case "underline": return { kind: "underline", color, from: pt, to: pt };
  }
}

/** Advance the in-flight shape toward the finger. Returns the same object when nothing changed so
 *  the caller can skip a pointless re-render mid-gesture. */
function moveDraft(draft: Shape, pt: Pt, anchor: Pt): Shape {
  switch (draft.kind) {
    case "path":
    case "highlight": {
      const last = draft.points[draft.points.length - 1];
      if (dist(last, pt) < MIN_DIST) return draft;
      return { ...draft, points: [...draft.points, pt] };
    }
    case "ellipse":
    case "rect": {
      // Anchor + current, not current alone: dragging up-left must still grow the box up and left.
      const [ax, ay] = anchor;
      const [cx, cy] = pt;
      return {
        ...draft,
        x: Math.min(ax, cx), y: Math.min(ay, cy),
        w: Math.abs(cx - ax), h: Math.abs(cy - ay),
      };
    }
    case "arrow":
    case "underline":
      return { ...draft, to: pt };
    default:
      return draft;
  }
}

/** A finished mark's own footprint, in normalised units: the width and height of its bounding box. */
function extent(s: Shape): [number, number] {
  switch (s.kind) {
    case "path":
    case "highlight": {
      const xs = s.points.map((p) => p[0]);
      const ys = s.points.map((p) => p[1]);
      return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
    }
    case "ellipse":
    case "rect":
      return [s.w, s.h];
    case "line":
    case "arrow":
    case "underline":
    case "bracket":
      return [Math.abs(s.to[0] - s.from[0]), Math.abs(s.to[1] - s.from[1])];
    case "cross":
    case "tick":
      return [s.size, s.size];
    case "label":
      return [0.2, 0.05];
  }
}

/**
 * A tap is judged on the finished mark's EXTENT, not on how far apart the pointer went down and
 * came up. A pen circle comes back to within a hair of where it began, so an endpoint-only test
 * threw a whole circle away as a tap. Both axes must be tiny: a slash drawn straight down is a
 * stroke even though its width is zero.
 */
function isTap(mark: Shape): boolean {
  const [w, h] = extent(mark);
  return w < MIN_DRAG && h < MIN_DRAG;
}

export function clickyReducer(state: ClickyState, action: ClickyAction): ClickyState {
  switch (action.type) {
    case "open":
      return { ...state, open: true };
    case "close":
      // Full reset, not a soft close: a reopened board starts empty, and the previous answer's
      // drawing must not still be on screen.
      return { ...initialClicky };

    case "setTool":
      return { ...state, tool: action.tool, draft: null, dragAnchor: null };
    case "setColor":
      return { ...state, color: action.color };
    case "setQuestion":
      return { ...state, question: action.question };

    case "pointerDown": {
      const { pt } = action;
      if (state.tool === "eraser") {
        // Topmost first: marks are painted in order, so the one the learner can see and meant is
        // the last drawn, not the first.
        for (let i = state.marks.length - 1; i >= 0; i--) {
          if (boundsContain(state.marks[i], pt)) {
            return { ...state, marks: [...state.marks.slice(0, i), ...state.marks.slice(i + 1)] };
          }
        }
        return state;
      }
      return { ...state, draft: startDraft(state.tool, state.color, pt), dragAnchor: pt };
    }

    case "pointerMove": {
      if (!state.draft || !state.dragAnchor) return state;
      const moved = moveDraft(state.draft, action.pt, state.dragAnchor);
      return moved === state.draft ? state : { ...state, draft: moved };
    }

    case "pointerUp": {
      if (!state.draft || !state.dragAnchor) return state;
      // The last pointerMove may not have landed on the release coordinate; apply it.
      const finalDraft = moveDraft(state.draft, action.pt, state.dragAnchor);
      if (state.tool === "mark" && finalDraft.kind === "path") {
        const finished = finishMarkGesture(finalDraft.points, finalDraft.color);
        if (!finished) return { ...state, draft: null, dragAnchor: null };
        return { ...state, marks: addMark(state.marks, finished), draft: null, dragAnchor: null };
      }
      // A tap is a tap — committing it would leave a zero-size mark the eraser can only remove by
      // guessing at its bounds. Judged on the shape's own extent, not the down/up points.
      if (isTap(finalDraft)) return { ...state, draft: null, dragAnchor: null };
      return { ...state, marks: addMark(state.marks, finalDraft), draft: null, dragAnchor: null };
    }

    case "undo":
      return { ...state, marks: state.marks.slice(0, -1) };
    case "clear":
      return { ...state, marks: [], draft: null, dragAnchor: null };

    case "ask":
      return { ...state, status: "asking" };
    case "answered":
      // Marks and question survive: the answer refers to them, and the learner asks a follow-up
      // about the same drawing.
      return {
        ...state,
        status: "answered",
        answer: { say: action.payload.say, draw: parseShapes(action.payload.draw) },
        error: null,
      };
    case "failed":
      return { ...state, status: "error", error: action.message };

    default:
      return state;
  }
}
