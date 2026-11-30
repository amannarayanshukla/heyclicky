// The clicky board: mark the lesson, ask about the mark, get an answer that draws back onto the
// same surface. Rules live in ./state.ts (pure, tested); this file is only plumbing — pointer
// coords, the toolbar, the network call, and the reveal of the answer's drawing.

import { memo, useEffect, useMemo, useReducer, useRef, useState, type MutableRefObject, type RefObject } from "react";
import { Ink, Pt, Shape, parseShapes, toSvg } from "./shapes";
import { clickyReducer, initialClicky, ClickyAction, Tool } from "./state";
import React from "react";
import { prepare, revealAcross } from "./reveal";
import { browserSay, voiceUrl } from "../voice";
import { fetchAnalogy, type AnalogyPic } from "../analogy";
import { markBox, type Box } from "../explain";

type Level = "child" | "school" | "college" | "expert";

/** The drawing surface is authored in these units; the svg is scaled to the card by CSS. */
const VB_W = 1000;
const VB_H = 600;
/**
 * How the viewBox is fitted to the card — `none`, on BOTH layers, from this one constant: x scales
 * by w/1000 and y by h/600 independently, so a normalised point means the same pixel in the
 * learner's marks and in the answer drawn over them. The SVG default is `xMidYMid meet`, and a card
 * is never 5:3: on a 640x225 card the answer's svg would be uniformly scaled to 0.375 and shifted
 * 132.5px right, so the tutor's annotation landed off the learner's circle while the markup stayed
 * well-formed. layer-mapping.test.ts fails if the two layers ever fit the viewBox differently.
 */
const FIT = "xMidYMid meet";
const REVEAL_MS = 1400;
/** Roughly how fast the voice reads, used for the caption when the browser sends no word events. */
const CHARS_PER_SEC = 14;

/** A spoken line cut into caption pieces of a few words, each with the character it ends at. */
function captions(line: string): { text: string; end: number }[] {
  const out: { text: string; end: number }[] = [];
  let cur: string[] = [];
  let pos = 0;
  const flush = () => {
    const text = cur.join(" ");
    pos += text.length + 1;
    out.push({ text, end: pos });
    cur = [];
  };
  for (const w of line.split(/\s+/).filter(Boolean)) {
    cur.push(w);
    if (cur.length >= 9 || (cur.length >= 4 && /[,.;:?!]$/.test(w))) flush();
  }
  if (cur.length) flush();
  return out;
}

/** What the host page hands us: the question and the marks, resolved to a sentence and a drawing. */
export type ClickyStep = { text: string; draw: unknown[]; stage?: string; board?: unknown[] };
export type SolveFigure = { svg?: string; svgs?: string[]; beats?: number[]; captions?: string[]; recipe?: object; error?: string };
export type ClickyAsk = (question: string, marks: Shape[], level: Level) =>
  Promise<{
    say: string;
    draw: unknown;
    steps?: ClickyStep[];
    lesson?: string;
    analogy?: { lesson?: string; text?: string } | null;
    figure?: SolveFigure | null;
    working?: string[];
  }>;

export type ClickyApi = {
  askNow: (question: string, level?: Level) => void;
  markCount: () => number;
  status: () => string;
  setTool: (tool: Tool) => void;
  setColor: (color: Ink) => void;
  undo: () => void;
  clear: () => void;
  tool: () => Tool;
  color: () => Ink;
};

export interface ClickyOverlayProps {
  ask: ClickyAsk;
  frame?: { w: number; h: number };
  /** The page under the ink. */
  children?: React.ReactNode;
  apiRef?: MutableRefObject<ClickyApi | null>;
  onMarksChange?: (count: number) => void;
  onAskingChange?: (asking: boolean) => void;
  level?: Level;
  /**
   * Fired on the open TRANSITION, however it was opened (button, the `.` key, a host action).
   * The host pauses the lesson here — narration and the voice must not talk over a learner who is
   * pointing at something. Optional so the dev page can mount the board with no host around it.
   */
  onOpen?: () => void;
  /** The inverse: resume exactly what onOpen paused, once the board is closed. */
  onClose?: () => void;
}

/** Stable identity for "no answer yet" — a fresh `[]` each render would defeat the layer's memo. */
const NO_SHAPES: Shape[] = [];

/** How the page sits on screen: scale, the page's top-left offset inside the layer, and the layer's own size. */
type Fit = { k: number; ox: number; oy: number; w: number; h: number };

/** The pinned question sits below the corner chrome (brand, level pill) instead of under it. */
const STRIP_TOP = 48;

/** see/case = beats 0–1 (figure only); writing starts at first move (beat 2). */
const WORKING_WRITE_BEAT = 2;

const capBtn = (off: boolean): React.CSSProperties => ({
  border: "none", background: "transparent", color: "#F4FFFB", fontSize: 18, cursor: off ? "default" : "pointer",
  opacity: off ? 0.35 : 1, padding: "0 4px",
});

const btn = (active: boolean, kind: "ghost" | "accent" = "ghost"): React.CSSProperties => ({
  padding: "6px 11px", fontSize: 12, borderRadius: 8, cursor: "pointer", fontFamily: "var(--ui)",
  border: `1px solid ${active || kind === "accent" ? "transparent" : "var(--chrome-line)"}`,
  background: kind === "accent"
    ? (active ? "var(--accent)" : "var(--accent)")
    : (active ? "var(--chip-on)" : "var(--chip)"),
  color: kind === "accent" || active ? "var(--chip-on-ink)" : "var(--ink)",
  fontWeight: kind === "accent" || active ? 700 : 500,
});

/** toSvg emits fixed pixel width/height; the overlay is fluid, so let CSS size the layer. */
function layerSvg(shapes: Shape[], w: number, h: number): string {
  return toSvg(shapes, w, h)
    .replace("<svg ", `<svg preserveAspectRatio="${FIT}" style="width:100%;height:100%;display:block" `);
}

/**
 * The answer's drawing, isolated so a pointerMove re-render can NEVER touch its DOM. Same trap as
 * SketchBoard's Fig, and worse here: the learner draws WHILE the answer is revealing, so every
 * pointerMove re-renders the overlay. Under React 19 a fresh `{__html}` object each render makes
 * React re-apply dangerouslySetInnerHTML even for identical content, wiping the stroke-dashoffset
 * styles prepare() installed — the pencil restarts on every stroke of the learner's own mark. memo()
 * skips the re-render while `shapes` identity holds, and the memoized wrapper keeps React's hands
 * off the node even when a render gets through. A genuinely NEW answer arrives as a new `shapes`
 * array from the reducer, so it re-draws by design. `innerRef` is an ordinary prop, not a `ref` —
 * a memoized function component cannot be handed a `ref`, and this is the node the parent reveals.
 */

function parseWorkingLine(line: string): { label: string; body: string } {
  const m = line.match(/^\s*(Step\s*\d+)\s*:\s*(.*)$/i);
  if (!m) return { label: "Step", body: line.trim() };
  return { label: m[1].replace(/\s+/g, " ").trim(), body: (m[2] || "").trim() };
}

function finalWorkingLine(lines: string[]): string | null {
  if (!lines.length) return null;
  for (let i = lines.length - 1; i >= 0; i--) {
    const txt = lines[i].toLowerCase();
    if (txt.includes("answer") || txt.includes("nature") || txt.includes("virtual") || txt.includes("real") || txt.includes("cm")) {
      return lines[i];
    }
  }
  return lines[lines.length - 1];
}

function splitDelta(prev: string, curr: string): { stable: string; changed: string } {
  if (!prev) return { stable: "", changed: curr };
  let i = 0;
  const max = Math.min(prev.length, curr.length);
  while (i < max && prev[i] === curr[i]) i++;
  return { stable: curr.slice(0, i), changed: curr.slice(i) };
}

/**
 * The brick renderer draws on a large, mostly empty canvas with its own frame. Crop it to the drawing,
 * so the figure fills the board instead of sitting in it as a thumbnail.
 */
function fitFigure(host: HTMLElement | null): void {
  const outer = host?.querySelector("svg");
  const inner = outer?.querySelector("svg");
  if (!outer || !inner) return;
  // ponytail: knows the brick's markup (frame rects, a title as the first text); move the crop into the brick if that changes.
  inner.querySelector(":scope > text")?.remove();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const el of Array.from(inner.children)) {
    if (el.tagName === "defs" || el.tagName === "rect") continue;
    const b = (el as SVGGraphicsElement).getBBox?.();
    if (!b || (!b.width && !b.height)) continue;
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.width); y1 = Math.max(y1, b.y + b.height);
  }
  if (!(x1 > x0 && y1 > y0)) return;
  const pad = 8;
  const box = `${x0 - pad} ${y0 - pad} ${x1 - x0 + 2 * pad} ${y1 - y0 + 2 * pad}`;
  outer.querySelectorAll(":scope > rect").forEach((r) => r.remove());
  inner.querySelectorAll(":scope > rect").forEach((r) => r.remove());
  for (const el of [outer, inner]) {
    el.setAttribute("viewBox", box);
    el.removeAttribute("width");
    el.removeAttribute("height");
  }
  inner.setAttribute("x", String(x0 - pad));
  inner.setAttribute("y", String(y0 - pad));
  inner.setAttribute("width", String(x1 - x0 + 2 * pad));
  inner.setAttribute("height", String(y1 - y0 + 2 * pad));
  outer.style.width = "100%";
  outer.style.height = "100%";
}

const AnswerLayer = memo(function AnswerLayer({ shapes, innerRef, w, h, dim }:
  { shapes: Shape[]; innerRef?: RefObject<HTMLDivElement>; w: number; h: number; dim?: boolean }) {
  const html = useMemo(() => ({ __html: layerSvg(shapes, w, h) }), [shapes, w, h]);
  return (
    <div
      ref={innerRef}
      data-testid="clicky-answer-layer"
      style={{ position: "absolute", inset: 0, pointerEvents: "none", opacity: dim ? 0.55 : 1 }}
      dangerouslySetInnerHTML={html}
    />
  );
});

/**
 * Solve figure board: brick SVG + cumulative working lines. Drawn in SCREEN pixels, positioned from a
 * page-space box: text inside a page-scaled layer shrinks with the page, and on a phone 12px became 5.
 */
/** One brick figure with its caption. Its own component so each figure is fitted to its own box. */
function Fig({ svg, caption }: { svg: string; caption: string }) {
  const html = useMemo(() => ({ __html: svg }), [svg]);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { fitFigure(ref.current); }, [html]);
  return (
    <div style={{ flex: "1 1 0", minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column", gap: 4 }}>
      {caption ? <p data-testid="clicky-figure-caption" style={{ margin: 0, fontSize: "clamp(15px, 1.5vw, 22px)", fontWeight: 700, color: "#6A4D00", lineHeight: 1.25 }}>{caption}</p> : null}
      <div data-testid="clicky-figure-svg" ref={ref} style={{ flex: "1 1 0", minHeight: 0 }} dangerouslySetInnerHTML={html} />
    </div>
  );
}

/**
 * Which figures show on beat `at`: the ones assigned to the latest beat at or before it that has any,
 * so a figure stays up until the next one's step. Before the first figure's beat, the first group shows.
 */
export function figuresAt(beats: number[], at: number): number[] {
  if (!beats.length) return [];
  const upTo = beats.filter((b) => b <= at);
  const now = upTo.length ? Math.max(...upTo) : Math.min(...beats);
  return beats.map((b, i) => (b === now ? i : -1)).filter((i) => i >= 0);
}

const FigureBoard = memo(function FigureBoard({
  figs, working, done, notice, rect, row,
}: {
  /** Figure beside the working (wide screens) instead of above it. */
  row: boolean;
  /** The figures for this beat, each with what it shows in the situation's own words. */
  figs: { svg: string; caption: string }[];
  working: string[];
  /** Every working line is showing, so the last one can be boxed as the answer. */
  done: boolean;
  notice: string | null;
  rect: { left: number; top: number; width: number; height: number };
}) {
  const finalLine = done ? finalWorkingLine(working) : null;
  return (
    <div
      data-testid="clicky-figure-board"
      style={{
        position: "absolute", left: rect.left, top: rect.top, width: rect.width, height: rect.height, boxSizing: "border-box", overflow: "hidden",
        padding: "8px 10px", display: "flex", flexDirection: row ? "row" : "column", gap: 8,
        background: "rgba(255,252,245,0.97)", border: "2px solid #C9A227", borderRadius: 8,
        fontFamily: "var(--ui)", color: "#1e1a16", pointerEvents: "none",
      }}
    >
      {notice && !figs.length ? <p data-testid="clicky-figure-notice" style={{ margin: 0, fontSize: 12, opacity: 0.75 }}>{notice}</p> : null}
      {figs.length ? (
        <div style={{ display: "flex", gap: 10, ...(row ? { flex: "1 1 0", minWidth: 0, height: rect.height - 20 } : { flex: "1 1 0", minHeight: 0, maxHeight: Math.round(rect.width * 0.6) }) }}>
          {figs.map((f, i) => <Fig key={i + f.caption} svg={f.svg} caption={f.caption} />)}
        </div>
      ) : null}
      {working.length > 0 ? (
        <div data-testid="clicky-working" style={{ flex: row ? "1 1 0" : "0 0 auto", minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "center", gap: 4 }}>
          {working.map((line, i) => {
            const parsed = parseWorkingLine(line);
            const delta = splitDelta(i > 0 ? parseWorkingLine(working[i - 1]).body : "", parsed.body);
            return (
              <div key={`${i}-${line.slice(0, 24)}`} style={{ display: "grid", gridTemplateColumns: "52px 1fr", alignItems: "start", gap: 6, background: "rgba(255,255,255,0.68)", border: "1px solid rgba(138,110,40,0.28)", borderRadius: 6, padding: "4px 6px" }}>
                <strong style={{ fontSize: 12, color: "#6A4D00" }}>{parsed.label}</strong>
                <span style={{ fontSize: 13, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", lineHeight: 1.4, overflowWrap: "anywhere" }}>
                  {delta.stable ? <span style={{ opacity: 0.72 }}>{delta.stable}</span> : null}
                  <span style={{ fontWeight: 700, color: "#2F2416", background: "rgba(201,162,39,0.22)", borderRadius: 3, padding: "0 2px" }}>{delta.changed || parsed.body}</span>
                </span>
              </div>
            );
          })}
          {finalLine ? (
            <div data-testid="clicky-final-answer" style={{ marginTop: 2, borderRadius: 6, padding: "5px 7px", background: "rgba(199,159,38,0.2)", border: "1px solid rgba(138,110,40,0.42)", fontSize: 13, fontWeight: 700 }}>{finalLine}</div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});

export default function ClickyOverlay({ ask, onOpen, onClose, children, frame, apiRef, onMarksChange, onAskingChange, level: levelProp }: ClickyOverlayProps) {
  const vbW = frame?.w ?? VB_W;
  const vbH = frame?.h ?? VB_H;
  const [state, rawDispatch] = useReducer(clickyReducer, initialClicky);
  const dispatch = (a: ClickyAction) => rawDispatch(a);
  const marksRef = useRef<SVGSVGElement>(null);
  const freshRef = useRef<HTMLDivElement>(null);
  const analogyReq = useRef(0);
  const [beats, setBeats] = useState<{ text: string; draw: Shape[]; stage?: string; board?: Shape[] }[] | null>(null);
  const [at, setAt] = useState(0);
  const [level, setLevel] = useState<Level>(levelProp ?? "school");
  const [paused, setPaused] = useState(false);
  const [spoken, setSpoken] = useState(0);
  const [analogyPic, setAnalogyPic] = useState<AnalogyPic | null>(null);
  const [markFocus, setMarkFocus] = useState<Box | null>(null);
  const [figureSvg, setFigureSvg] = useState<string | null>(null);
  /** Every diagram the solution needs; the board shows one at a time, moving on with the steps. */
  const [figureAll, setFigureAll] = useState<string[]>([]);
  const [figureCaptions, setFigureCaptions] = useState<string[]>([]);
  const [figureBeats, setFigureBeats] = useState<number[]>([]);
  const [figureError, setFigureError] = useState<string | null>(null);
  const [workingLines, setWorkingLines] = useState<string[]>([]);
  const [checking, setChecking] = useState(false);
  const [replay, setReplay] = useState(0);
  const checkPassed = useRef(false);
  const sendRef = useRef<(q: string, lv?: Level) => void>(() => {});
  const cardRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<Fit | null>(null);
  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const k = Math.min(r.width / vbW, r.height / vbH);
      setFit({ k, ox: (r.width - vbW * k) / 2, oy: (r.height - vbH * k) / 2, w: r.width, h: r.height });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [vbW, vbH]);
  useEffect(() => {
    if (levelProp) setLevel(levelProp);
  }, [levelProp]);

  useEffect(() => {
    onMarksChange?.(state.marks.length);
  }, [state.marks.length, onMarksChange]);

  useEffect(() => {
    onAskingChange?.(state.status === "asking");
  }, [state.status, onAskingChange]);

  useEffect(() => {
    if (!state.open) dispatch({ type: "open" });
  }, [state.open]);

  // Pointer -> normalised coords, measured off the marks layer itself so the drawing lines up with
  // the card whatever size the card renders at.
  const toNorm = (e: React.PointerEvent): Pt | null => {
    const el = marksRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const aspect = vbW / vbH;
    const elAspect = r.width / r.height;
    let ox = 0, oy = 0, dw = r.width, dh = r.height;
    if (elAspect > aspect) { dw = r.height * aspect; ox = (r.width - dw) / 2; }
    else { dh = r.width / aspect; oy = (r.height - dh) / 2; }
    const x = (e.clientX - r.left - ox) / dw;
    const y = (e.clientY - r.top - oy) / dh;
    if (x < 0 || y < 0 || x > 1 || y > 1) return null;
    return [x, y];
  };

  // onOpen/onClose fire on the TRANSITION, not at the call site: a board opened by the `.` key and
  // one opened by the button must pause the host identically, and a re-render with the same
  // identity must not pause it twice. Reading `state.open` against the last-seen value is the whole
  // guard — the callbacks may be inline arrows from the host, so they are deps but not the key.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (state.open === wasOpen.current) return;
    wasOpen.current = state.open;
    if (state.open) onOpen?.();
    else onClose?.();
  }, [state.open, onOpen, onClose]);

  // The listener is registered whether or not the board is open — otherwise the `.` trigger, which
  // only exists while closed, could never fire. `.` is ignored while the learner is typing: a full
  // stop is the most common key they press, and in the classroom it is typed into the chat box.
  useEffect(() => {
    const isTyping = (t: EventTarget | null) =>
      t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    const onKey = (e: KeyboardEvent) => {
      if (state.open) { if (e.key === "Escape") dispatch({ type: "close" }); return; }
      if (e.key === "." && !isTyping(e.target)) dispatch({ type: "open" });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [state.open]);

  // The answer's drawing is stepped on by the board's own reveal engine — toSvg emits one direct
  // child per shape, so the pencil traces the answer stroke by stroke instead of washing it in.
  useEffect(() => {
    if (state.status !== "answered") {
      setBeats(null); setAt(0); setPaused(false); setAnalogyPic(null);
      setMarkFocus(null); setFigureSvg(null); setFigureAll([]); setFigureCaptions([]); setFigureBeats([]); setFigureError(null); setWorkingLines([]);
      setChecking(false); checkPassed.current = false;
    }
  }, [state.status]);

  const lines = useMemo(() => beats?.map((b) => b.text) ?? null, [beats]);
  // The "got that?" pause belongs to the story, not to a beat number: it comes between the pattern and
  // the everyday picture, and only when this answer has both.
  const pauseAfter = (i: number) => beats?.[i]?.stage === "pattern" && beats?.[i + 1]?.stage === "analogy";

  // Each line is spoken in Gemini's voice and the lesson moves on when it finishes; the caption
  // follows the playback. If that voice fails, the browser's own voice reads the line instead.
  // The guard timers move on anyway if no end is ever reported, and the floor keeps a silent
  // browser from racing through all eight lines at once.
  useEffect(() => {
    setSpoken(0);
    if (paused || checking || !lines) return;
    const line = lines[at];
    const words = line.split(/\s+/).length;
    const timers: number[] = [];
    let audio: HTMLAudioElement | null = null;
    let done = false;
    let fellBack = false;
    const next = () => {
      if (done) return;
      done = true;
      // After the pattern beat, pause like a teacher: check before the analogy.
      if (pauseAfter(at) && !checkPassed.current) {
        setChecking(true);
        return;
      }
      if (at < lines.length - 1) setAt(at + 1);
    };
    const fallback = () => {
      if (done || fellBack) return;
      fellBack = true;
      const started = performance.now();
      timers.push(window.setInterval(() => {
        setSpoken((n) => Math.max(n, Math.round(((performance.now() - started) / 1000) * CHARS_PER_SEC)));
      }, 200));
      timers.push(window.setTimeout(next, words * 600 + 3000));
      browserSay(line, () => {
        const floor = Math.max(0, words * 250 - (performance.now() - started));
        timers.push(window.setTimeout(next, floor + 700));
      }, (i) => setSpoken((n) => Math.max(n, i)));
    };
    voiceUrl(line)
      .then((url) => {
        if (done) return;
        audio = new Audio(url);
        audio.ontimeupdate = () => {
          if (audio?.duration) setSpoken(Math.round((line.length * audio.currentTime) / audio.duration));
        };
        audio.onended = () => timers.push(window.setTimeout(next, 600));
        audio.onerror = fallback;
        timers.push(window.setTimeout(next, words * 900 + 8000));
        return audio.play();
      })
      .catch(fallback);
    for (const ahead of lines.slice(at + 1, at + 3)) voiceUrl(ahead).catch(() => {});
    return () => {
      done = true;
      timers.forEach((t) => { window.clearTimeout(t); window.clearInterval(t); });
      audio?.pause();
      window.speechSynthesis?.cancel();
    };
  }, [lines, at, paused, checking, replay]);

  const fresh = beats?.[at]?.draw ?? NO_SHAPES;
  const older = useMemo(() => beats?.slice(0, at).flatMap((b) => b.draw) ?? NO_SHAPES, [beats, at]);
  // see/case before writing; start revealing working around first move.
  const visibleWorking = useMemo(() => {
    if (!workingLines.length) return [] as string[];
    const k = at < WORKING_WRITE_BEAT ? 0 : Math.min(workingLines.length, at - WORKING_WRITE_BEAT + 1);
    return workingLines.slice(0, k);
  }, [workingLines, at]);
  const boardFigs = useMemo(() => {
    const all = figureAll.length ? figureAll : figureSvg ? [figureSvg] : [];
    const beatOf = all.map((_, i) => (Number.isFinite(figureBeats[i]) ? figureBeats[i] : 3 + Math.min(4, i)));
    return figuresAt(beatOf, at).map((i) => ({ svg: all[i], caption: figureCaptions[i] || "" }));
  }, [figureAll, figureSvg, figureCaptions, figureBeats, at]);
  const showFigureBoard = !!(beats && (figureSvg || figureError || workingLines.length > 0));
  // Solve view only: the marked question is cropped and pinned to the top, and the board gets the rest
  // of the screen. An explanation is never cropped; it is taught on the page as the book prints it.
  // The page and every ink layer move together (one transform), so marks stay on their words.
  const focus = useMemo(() => {
    if (!showFigureBoard || !fit) return null;
    const m = markFocus ?? { x: 0, y: 0, w: 1, h: 1 };
    const x = Math.max(0, m.x - 0.02), y = Math.max(0, m.y - 0.025);
    const cw = (Math.min(1, m.x + m.w + 0.02) - x) * vbW * fit.k;
    const ch = (Math.min(1, m.y + m.h + 0.025) - y) * vbH * fit.k;
    const s = Math.min(fit.w / cw, (fit.h * 0.3) / ch);
    return {
      s,
      tx: (fit.w - cw * s) / 2 - (fit.ox + x * vbW * fit.k) * s,
      ty: -(fit.oy + y * vbH * fit.k) * s,
      stripH: Math.round(ch * s),
    };
  }, [showFigureBoard, fit, markFocus, vbW, vbH]);
  const analogyHtml = useMemo(
    () => (analogyPic ? { __html: layerSvg(parseShapes(analogyPic.board), 540, 300) } : null),
    [analogyPic],
  );
  const caption = useMemo(() => {
    if (!lines) return "";
    const parts = captions(lines[at]);
    return (parts.find((p) => p.end > spoken) ?? parts[parts.length - 1])?.text ?? "";
  }, [lines, at, spoken]);
  useEffect(() => {
    const root = freshRef.current;
    if (!root || !fresh.length) return;
    prepare(root);
    revealAcross(root, REVEAL_MS);
  }, [at, beats]);

  const send = async (question: string, lv: Level = level) => {
    const q = question.trim();
    if (!q) return;
    dispatch({ type: "setQuestion", question: q });
    window.speechSynthesis?.cancel();
    dispatch({ type: "ask" });
    try {
      const res = await ask(q, state.marks, lv);
      const steps = (res.steps?.length ? res.steps : [{ text: res.say, draw: Array.isArray(res.draw) ? res.draw : [], stage: "read", board: [] }])
        .map((s) => ({ text: s.text, draw: parseShapes(s.draw), stage: s.stage, board: parseShapes(s.board ?? []) }));
      setAt(0);
      setPaused(false);
      setAnalogyPic(null);
      setChecking(false);
      checkPassed.current = false;
      setMarkFocus(markBox(state.marks));
      const fig = res.figure ?? null;
      const svg = typeof fig?.svg === "string" && fig.svg.includes("<svg") ? fig.svg : null;
      setFigureSvg(svg);
      setFigureBeats(Array.isArray(fig?.beats) ? fig.beats.map(Number) : []);
      setFigureCaptions(Array.isArray(fig?.captions) ? fig.captions.map((t) => String(t || "")) : []);
      setFigureAll(Array.isArray(fig?.svgs) ? fig.svgs.filter((s) => typeof s === "string" && s.includes("<svg")) : []);
      setFigureError(!svg && fig?.error ? String(fig.error) : null);
      setWorkingLines(Array.isArray(res.working) ? res.working.filter(Boolean) : []);
      setBeats(steps);
      dispatch({ type: "answered", payload: { say: steps[0]?.text ?? res.say, draw: steps[0]?.draw ?? [] } });
      // Book marks play now. The everyday picture is optional and must never block the voice.
      const hint = res.analogy?.text || "";
      const req = ++analogyReq.current;
      // A solve already has its own board (figure + working); a second picture would land on top of it.
      const hasBoard = !!svg || (Array.isArray(res.working) && res.working.length > 0);
      if (hint.length >= 8 && !hasBoard) {
        fetchAnalogy(res.analogy?.lesson || res.lesson || "lesson", hint, lv).then((pic) => {
          if (req === analogyReq.current) setAnalogyPic(pic);
        });
      }
    } catch (e) {
      dispatch({ type: "failed", message: e instanceof Error ? e.message : String(e) });
    }
  };
  sendRef.current = (q, lv) => { void send(q, lv ?? level); };

  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = {
      askNow: (q, lv) => sendRef.current(q, lv),
      markCount: () => state.marks.length,
      status: () => state.status,
      setTool: (tool) => dispatch({ type: "setTool", tool }),
      setColor: (color) => dispatch({ type: "setColor", color }),
      undo: () => dispatch({ type: "undo" }),
      clear: () => dispatch({ type: "clear" }),
      tool: () => state.tool,
      color: () => state.color,
    };
    return () => { apiRef.current = null; };
  });

  return (
    <div
      data-testid="clicky-overlay"
      style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, zIndex: 4, display: "flex", flexDirection: "column", background: "transparent" }}
    >
      <style>{`@keyframes clickyFadeIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}[data-testid="clicky-figure-svg"] svg{max-width:100%;max-height:100%;width:auto;height:auto;display:block}`}</style>
      {/* The card being marked: the learner's own strokes, plus the answer's, drawn on top of it.
          Both layers fill the WHOLE card — the board root is `inset: 0` of the card, so a normalised
          point lands on the lesson under the finger (slice d mounts this over a lesson card).
          The two control bars are therefore placed OUTSIDE this box, not over it: a bar floating on
          top of the card hides the very thing the learner came to mark (the 2026-10-01 finding — the
          toolbar's two rows covered the title, the formula and the apex of the figure, and a circle
          drawn around the formula disappeared under it). */}
      <div style={{ display: "flex", flex: 1, minHeight: 0, order: 1, background: "transparent", padding: 0 }}>
      <div ref={cardRef} style={{ position: "relative", flex: 1, minWidth: 0, minHeight: 0, borderRadius: 0, overflow: "hidden", background: "var(--paper)" }}>
        <div data-testid="clicky-strip" style={{ position: "absolute", left: 0, top: focus ? STRIP_TOP : 0, right: 0, height: focus ? focus.stripH : "100%", overflow: "hidden", borderBottom: focus ? "2px solid #C9A227" : "none" }}>
        <div style={{ position: "absolute", left: 0, top: 0, width: fit ? fit.w : "100%", height: fit ? fit.h : "100%", transformOrigin: "0 0", transform: focus ? `translate(${focus.tx}px, ${focus.ty}px) scale(${focus.s})` : "none", transition: "transform .45s ease" }}>
        <div style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>{children}</div>
        <svg
          ref={marksRef}
          data-testid="clicky-marks"
          viewBox={`0 0 ${vbW} ${vbH}`}
          preserveAspectRatio={FIT}
          // Once the tutor is answering, the student's own mark steps back so the tutor's pen reads on top of it.
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", touchAction: "none", cursor: "crosshair", opacity: beats ? 0.3 : 1 }}
          onPointerDown={(e) => {
            const pt = toNorm(e);
            if (!pt) return;
            // Capture keeps the stroke alive when the finger leaves the layer — but a browser that
            // refuses the capture (no active pointer, e.g. a synthetic event) must not cost us the
            // stroke itself, so the failure is swallowed and the dispatch still happens.
            try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* non-fatal */ }
            dispatch({ type: "pointerDown", pt });
          }}
          onPointerMove={(e) => { const pt = toNorm(e); if (pt) dispatch({ type: "pointerMove", pt }); }}
          onPointerUp={(e) => { const pt = toNorm(e); if (pt) dispatch({ type: "pointerUp", pt }); }}
          dangerouslySetInnerHTML={{
            __html: layerSvg(state.draft ? [...state.marks, state.draft] : state.marks, vbW, vbH),
          }}
        />
        {beats && <AnswerLayer shapes={older} w={vbW} h={vbH} dim />}
        <AnswerLayer shapes={beats ? fresh : (state.answer?.draw ?? NO_SHAPES)} innerRef={freshRef} w={vbW} h={vbH} />
        </div>
        </div>
        {focus && fit && showFigureBoard && (
          <FigureBoard
            figs={boardFigs}
            working={visibleWorking}
            done={visibleWorking.length === workingLines.length}
            notice={figureError ? "Couldn't draw the figure — following with steps." : null}
            row={fit.w >= 900 && fit.w > (fit.h - focus.stripH) * 1.3 /* side by side only when the board is wider than tall */}
            rect={{ left: 8, top: STRIP_TOP + focus.stripH + 8, width: fit.w - 16, height: Math.max(120, fit.h - STRIP_TOP - focus.stripH - 8 - 120) }}
          />
        )}
        {/* The everyday picture: a board that comes up only for the beat that talks about it, at the end
            of the screen away from what the student marked, and leaves the page clear again afterwards. */}
        {fit && beats && !showFigureBoard && analogyHtml && beats[at]?.stage === "analogy" && (() => {
          const w = Math.min(fit.w - 16, 460);
          const markLow = markFocus ? markFocus.y + markFocus.h / 2 > 0.5 : false;
          return (
            <div data-testid="clicky-analogy" style={{ position: "absolute", left: (fit.w - w) / 2, ...(markLow ? { top: 52 } : { bottom: 124 }), width: w, boxSizing: "border-box", padding: "6px 10px 8px", background: "rgba(255,252,245,0.98)", border: "2px solid #C9A227", borderRadius: 8, boxShadow: "0 8px 28px rgba(0,0,0,0.25)", pointerEvents: "none", animation: "clickyFadeIn .4s ease" }}>
              <p style={{ margin: "0 0 2px", fontSize: 14, fontWeight: 700, color: "#8a5a00", fontFamily: "var(--ui)" }}>like: {analogyPic?.title}</p>
              <div style={{ height: (w - 20) / 1.8 }} dangerouslySetInnerHTML={analogyHtml} />
            </div>
          );
        })()}
        {beats && lines && (
          <div data-testid="clicky-caption-bar" style={{ position: "absolute", left: 0, right: 0, bottom: 56, display: "flex", justifyContent: "center", pointerEvents: "none" }}>
            {checking ? (
              <div data-testid="clicky-check" style={{ display: "flex", alignItems: "center", gap: 10, maxWidth: "92%", padding: "10px 14px", borderRadius: 12, background: "rgba(30,26,22,0.92)", color: "#FBF6EC", pointerEvents: "auto" }}>
                <p style={{ margin: 0, fontSize: 17, lineHeight: 1.3 }}>Got that pattern? Ready for the everyday picture?</p>
                <button
                  data-testid="clicky-got-it"
                  onClick={() => { checkPassed.current = true; setChecking(false); setAt((n) => n + 1); }}
                  style={{ ...btn(true), borderColor: "#FBF6EC" }}
                >Got it</button>
                <button
                  data-testid="clicky-say-again"
                  onClick={() => { setChecking(false); setReplay((n) => n + 1); }}
                  style={btn(false)}
                >Say again</button>
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "center", gap: 10, maxWidth: "92%", padding: "8px 12px", borderRadius: 12, background: "rgba(30,26,22,0.86)", color: "#FBF6EC", pointerEvents: "auto" }}>
                <button data-testid="clicky-back" disabled={at === 0} onClick={() => setAt((n) => Math.max(0, n - 1))} style={capBtn(at === 0)} aria-label="Previous">&#8249;</button>
                <button data-testid="clicky-pause" onClick={() => setPaused((p) => !p)} style={capBtn(false)} aria-label={paused ? "Play" : "Pause"}>{paused ? "\u25B6" : "\u275A\u275A"}</button>
                <p data-testid="clicky-caption" style={{ margin: 0, fontSize: 18, lineHeight: 1.3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{caption}</p>
                <span data-testid="clicky-beat" style={{ fontSize: 12, opacity: 0.7, whiteSpace: "nowrap" }}>{at + 1} / {lines.length}</span>
                <button data-testid="clicky-next" disabled={at >= lines.length - 1} onClick={() => { if (pauseAfter(at) && !checkPassed.current) setChecking(true); else setAt((n) => Math.min(lines.length - 1, n + 1)); }} style={capBtn(at >= lines.length - 1)} aria-label="Next">&#8250;</button>
              </div>
            )}
          </div>
        )}
      </div>
      </div>

      {state.error && <p data-testid="clicky-error" style={{ position: "absolute", left: 16, right: 16, top: 52, zIndex: 9, margin: 0, color: "var(--danger)", fontSize: 12, background: "rgba(20,24,28,0.85)", padding: "8px 10px", borderRadius: 8 }}>{state.error}</p>}
    </div>
  );
}
