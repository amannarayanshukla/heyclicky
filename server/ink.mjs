/** Pen marks come back on the crop, in Gemini's 0-1000 [y, x] convention; the page draws them in 0-1 page space. */

const NOTE_MAX = 16;
const MARK_MAX = 4;

function unit(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(1, n > 1 ? n / 1000 : n));
}

function point(p, rect) {
  if (!Array.isArray(p) || p.length < 2) return null;
  const y = unit(p[0]);
  const x = unit(p[1]);
  if (x === null || y === null) return null;
  return [rect.x + x * rect.w, rect.y + y * rect.h];
}

function box(b, rect) {
  if (!Array.isArray(b) || b.length < 4) return null;
  const v = b.map(unit);
  if (v.some((n) => n === null)) return null;
  const [y1, x1, y2, x2] = v;
  const top = Math.min(y1, y2);
  const left = Math.min(x1, x2);
  const h = Math.abs(y2 - y1);
  const w = Math.abs(x2 - x1);
  if (w < 0.008 || h < 0.008 || w * h > 0.55) return null;
  return { x: rect.x + left * rect.w, y: rect.y + top * rect.h, w: w * rect.w, h: h * rect.h };
}

/** A reading written by our code at the axis end of a dash, small and just inside the plot. */
const READING = 13;

function reading(text, from, to) {
  const t = String(text || "").replace(/\s+/g, " ").trim().slice(0, NOTE_MAX);
  if (!t) return null;
  const vertical = Math.abs(to[1] - from[1]) > Math.abs(to[0] - from[0]);
  // Vertical dash ends on the horizontal axis: write beside its foot. Horizontal: just above its axis end.
  const x = vertical ? to[0] + 0.006 : to[0] + 0.008;
  const y = vertical ? to[1] - 0.008 : to[1] - 0.005;
  return { kind: "label", color: "red", x, y, text: t, size: READING };
}

/**
 * Dashes run level or upright. A slanted one whose end becomes level/upright when its two numbers
 * are swapped is the model writing [x, y] for that one point; read it the way it was meant.
 */
function straight(from, to) {
  if (!Array.isArray(from) || !Array.isArray(to) || from.length < 2 || to.length < 2) return to;
  const a = from.map(unit);
  const off = (p) => Math.min(Math.abs(unit(p[0]) - a[0]), Math.abs(unit(p[1]) - a[1]));
  const swapped = [to[1], to[0]];
  return off(to) > 0.04 && off(swapped) <= 0.04 ? swapped : to;
}

export function inkToPage(ink, rect, beat = 7) {
  const out = [];
  for (const m of Array.isArray(ink) ? ink.slice(0, MARK_MAX) : []) {
    if (!m || typeof m !== "object") continue;
    if (m.kind === "circle") {
      const b = box(m.box, rect);
      if (!b) continue;
      // A whole paragraph gets a teacher's bar in the margin, not a fat oval drawn across its text.
      if (b.h > 0.06 && b.w > 0.3) {
        out.push({ kind: "line", color: "red", from: [b.x - 0.008, b.y], to: [b.x - 0.008, b.y + b.h], width: 3 });
        continue;
      }
      const pad = 0.002;
      out.push({ kind: "ellipse", color: "red", x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad, width: 2 });
    } else if (m.kind === "dot") {
      const at = point(m.at, rect);
      if (!at) continue;
      const s = 0.008;
      out.push({ kind: "ellipse", color: "red", x: at[0] - s / 2, y: at[1] - s / 2, w: s, h: s * 0.75, width: 2, filled: true });
    } else if (m.kind === "underline") {
      const b = box(m.box, rect);
      if (!b) continue;
      const y = b.y + b.h + 0.002;
      out.push({ kind: "underline", color: "red", from: [b.x, y], to: [b.x + b.w, y], width: 2 });
    } else if (m.kind === "dash") {
      const from = point(m.from, rect);
      const to = point(straight(m.from, m.to), rect);
      if (!from || !to) continue;
      // A construction line is straight: snap the small wobble out of a nearly level or upright dash.
      if (Math.abs(to[0] - from[0]) < Math.abs(to[1] - from[1]) * 0.12) to[0] = from[0];
      else if (Math.abs(to[1] - from[1]) < Math.abs(to[0] - from[0]) * 0.12) to[1] = from[1];
      out.push({ kind: "line", color: "red", from, to, width: 1.5, dashed: true });
      const label = reading(m.text, from, to);
      if (label) out.push(label);
    } else if (m.kind === "arrow") {
      const from = point(m.from, rect);
      const to = point(m.to, rect);
      if (from && to) out.push({ kind: "arrow", color: "red", from, to, width: 2 });
    } else if (m.kind === "note") {
      const at = point(m.at, rect);
      const text = String(m.text || "").replace(/\s+/g, " ").trim().slice(0, NOTE_MAX);
      if (beat < 6 && text.includes("=")) continue;
      if (at && text) out.push({ kind: "label", color: "red", x: at[0], y: at[1], text, size: 16 });
    }
  }
  return out;
}
