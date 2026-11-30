// The pencil that traces an answer onto the page. Clicky's overlay calls prepare() then
// revealAcross(); this is only that, for the flat SVG toSvg() emits. One direct child is one stroke.

const SVGNS = "http://www.w3.org/2000/svg";
const GEOM = /^(path|line|polyline|polygon|rect|circle|ellipse)$/i;
const STROKE_S = 0.9;

type GeomEl = SVGGeometryElement & { __len?: number; __stroked?: boolean };
type TextEl = SVGTextElement & { __spans?: SVGTSpanElement[] };

function stepsOf(root: Element): Element[] {
  const steps: Element[] = [];
  root.querySelectorAll("svg").forEach((svg) => {
    for (const child of Array.from(svg.children)) {
      if (child.tagName.toLowerCase() === "defs") continue;
      steps.push(child);
    }
  });
  return steps;
}

function geomsOf(step: Element): GeomEl[] {
  const out: GeomEl[] = [];
  if (GEOM.test(step.tagName)) out.push(step as GeomEl);
  step.querySelectorAll("path,line,polyline,polygon,rect,circle,ellipse").forEach((n) => {
    out.push(n as GeomEl);
  });
  return out;
}

function textsOf(step: Element): TextEl[] {
  const out: TextEl[] = step.tagName.toLowerCase() === "text" ? [step as TextEl] : [];
  step.querySelectorAll("text").forEach((t) => out.push(t as TextEl));
  return out;
}

function splitText(t: TextEl): SVGTSpanElement[] {
  if (t.__spans) return t.__spans;
  const chars = [...(t.textContent || "")];
  t.textContent = "";
  t.__spans = chars.map((c) => {
    const s = document.createElementNS(SVGNS, "tspan");
    s.textContent = c;
    s.style.opacity = "0";
    t.appendChild(s);
    return s;
  });
  return t.__spans;
}

function hideText(t: TextEl): void {
  t.style.opacity = "1";
  splitText(t).forEach((s) => {
    s.style.transition = "none";
    s.style.opacity = "0";
  });
}

function writeText(t: TextEl, delayS: number): void {
  t.style.opacity = "1";
  const spans = splitText(t);
  const per = Math.min(0.045, 0.65 / Math.max(spans.length, 1));
  spans.forEach((s, i) => {
    s.style.transition = `opacity .1s ${(delayS + i * per).toFixed(3)}s linear`;
    s.style.opacity = "1";
  });
}

interface PenDraw {
  el: SVGGeometryElement;
  L: number;
  t0: number;
  durMs: number;
  svg: SVGSVGElement;
}

const penDraws: PenDraw[] = [];
const pens = new Set<SVGGElement>();

function ensurePen(svg: SVGSVGElement): SVGGElement {
  let pen = svg.querySelector(".__pen") as SVGGElement | null;
  if (!pen) {
    pen = document.createElementNS(SVGNS, "g");
    pen.setAttribute("class", "__pen");
    pen.style.opacity = "0";
    pen.style.pointerEvents = "none";
    pen.innerHTML = `<g transform="rotate(42)">
      <rect x="-5" y="-78" width="14" height="60" rx="4" fill="#2B2620"/>
      <rect x="-5" y="-22" width="14" height="10" fill="#b9822f"/>
      <path d="M -5 -12 L 9 -12 L 2 4 Z" fill="#2B2620"/>
      <circle r="2" fill="#2B2620"/></g>`;
    svg.appendChild(pen);
    pens.add(pen);
  }
  return pen;
}

function penTick(): void {
  const now = performance.now();
  const active = new Map<SVGSVGElement, PenDraw>();
  for (let i = penDraws.length - 1; i >= 0; i--) {
    const d = penDraws[i];
    const p = (now - d.t0) / d.durMs;
    if (p >= 1) {
      penDraws.splice(i, 1);
      continue;
    }
    if (p < 0) continue;
    const cur = active.get(d.svg);
    if (!cur || d.t0 > cur.t0) active.set(d.svg, d);
  }
  for (const pen of pens) pen.style.opacity = "0";
  for (const [svg, d] of active) {
    try {
      const pt = d.el.getPointAtLength(((now - d.t0) / d.durMs) * d.L);
      const pen = ensurePen(svg);
      pen.setAttribute("transform", `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`);
      pen.style.opacity = "1";
    } catch {
      /* a stroke that left the document mid-frame */
    }
  }
  if (penDraws.length) requestAnimationFrame(penTick);
}

function pushPen(el: SVGGeometryElement, L: number, svg: SVGSVGElement | null, delayS: number): void {
  if (!svg) return;
  ensurePen(svg);
  const kick = penDraws.length === 0;
  penDraws.push({ el, L, t0: performance.now() + delayS * 1000, durMs: STROKE_S * 1000, svg });
  if (kick) requestAnimationFrame(penTick);
}

function hideStep(el: Element): void {
  geomsOf(el).forEach((n) => {
    n.style.transition = "none";
    const cs = getComputedStyle(n);
    // A dashed line fades in: tracing it would overwrite its dash pattern and leave it solid.
    n.__stroked = cs.stroke !== "none" && parseFloat(cs.strokeWidth || "0") > 0 && !n.hasAttribute("stroke-dasharray");
    if (n.__stroked) {
      let len = 0;
      try { len = n.getTotalLength(); } catch { /* measured again at reveal */ }
      if (len > 0.5) {
        n.__len = len;
        n.style.strokeDasharray = String(len);
        n.style.strokeDashoffset = String(len);
      } else n.__len = 0;
    }
    n.style.opacity = "0";
    n.style.fillOpacity = "0";
  });
  textsOf(el).forEach(hideText);
}

function revealStep(el: Element): void {
  const svg = (el as SVGElement).ownerSVGElement;
  geomsOf(el).forEach((n, i) => {
    const d = Math.min(i * 0.09, 0.7);
    if (n.__stroked && !n.__len) {
      let len = 0;
      try { len = n.getTotalLength(); } catch { /* still unmeasurable */ }
      if (len > 0.5) {
        n.__len = len;
        n.style.transition = "none";
        n.style.strokeDasharray = String(len);
        n.style.strokeDashoffset = String(len);
        void n.getBoundingClientRect();
      } else n.__stroked = false;
    }
    if (n.__stroked && n.__len) {
      n.style.opacity = "1";
      n.style.transition = `stroke-dashoffset ${STROKE_S}s ${d}s ease, fill-opacity .45s ${(d + STROKE_S).toFixed(2)}s ease`;
      n.style.strokeDashoffset = "0";
      n.style.fillOpacity = "1";
      pushPen(n, n.__len, svg, d);
    } else {
      n.style.transition = `opacity .5s ${d}s ease`;
      n.style.opacity = "1";
      n.style.fillOpacity = "1";
    }
  });
  textsOf(el).forEach((t, i) => writeText(t, Math.min(i * 0.05, 0.35)));
}

export function prepare(root: Element): void {
  stepsOf(root).forEach(hideStep);
}

// The stagger is on a timer, not a paint frame. A frame only runs while the tab is
// painting, so a lesson that started its reveal on one would stay blank — every
// stroke left hidden by prepare() — whenever the page was not the foreground.
let pending: number[] = [];

export function revealAcross(root: Element, durMs: number): void {
  pending.forEach((id) => window.clearTimeout(id));
  pending = [];
  const steps = stepsOf(root);
  if (!steps.length) return;
  revealStep(steps[0]);
  if (steps.length === 1) return;
  const span = durMs * 0.82;
  const iv = span / (steps.length - 1);
  for (let k = 1; k < steps.length; k++) {
    pending.push(window.setTimeout(() => revealStep(steps[k]), k * iv));
  }
}
